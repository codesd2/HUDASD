import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const PRIMARY_ADMIN_EMAIL = 'itssanjaydutta@gmail.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const firebaseConfig: FirebaseAppletConfig | null = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<FirebaseAppletConfig>;
      if (parsed.projectId && parsed.firestoreDatabaseId) {
        return {
          projectId: parsed.projectId,
          firestoreDatabaseId: parsed.firestoreDatabaseId,
        };
      }
    }
  } catch {
    // Fallback gracefully to local SQLite
  }
  return null;
})();

function fromFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(fromFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return null;
}

function decodeFirestoreFields(fields?: Record<string, unknown>): Record<string, unknown> | null {
  if (!fields || typeof fields !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [k, fv] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(fv);
  }
  return out;
}

async function fetchFirestoreDocument(
  docPath: string,
  bearerToken?: string
): Promise<Record<string, unknown> | null> {
  if (!firebaseConfig) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/${docPath}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    return decodeFirestoreFields(json.fields);
  } catch {
    return null;
  }
}

async function fetchFirestoreActiveCityRates(): Promise<Array<Record<string, unknown>> | null> {
  if (!firebaseConfig) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'city_rates' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'active' },
              op: 'EQUAL',
              value: { booleanValue: true },
            },
          },
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, unknown> } }>;
    const decoded = rows
      .map((r) => decodeFirestoreFields(r.document?.fields))
      .filter((d): d is Record<string, unknown> => Boolean(d));
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedFirebaseCerts && Date.now() < cachedFirebaseCerts.expiresAt) {
    return cachedFirebaseCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  const certs = (await res.json()) as Record<string, string>;
  cachedFirebaseCerts = {
    certs,
    expiresAt: Date.now() + Math.max(60_000, maxAgeMs),
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf-8')) as T;
}

async function verifyFirebaseAdminToken(token: string): Promise<{ uid: string; email: string } | null> {
  if (!firebaseConfig) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [headerSeg, payloadSeg, sigSeg] = parts;
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg);
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = decodeBase64UrlJson<{
      aud?: string;
      iss?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
    }>(payloadSeg);

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== firebaseConfig.projectId ||
      payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}` ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300 ||
      !payload.sub ||
      payload.email_verified !== true ||
      !payload.email
    ) {
      return null;
    }

    let certs = await getFirebasePublicCerts(false);
    let cert = certs[header.kid];
    if (!cert) {
      certs = await getFirebasePublicCerts(true);
      cert = certs[header.kid];
    }
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerSeg}.${payloadSeg}`);
    verifier.end();
    const sigBuf = Buffer.from(sigSeg.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (!verifier.verify(cert, sigBuf)) return null;

    if (payload.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()) {
      return { uid: payload.sub, email: payload.email };
    }

    // Also allow admins explicitly listed in /admins/{uid}
    const adminDoc = await fetchFirestoreDocument(`admins/${encodeURIComponent(payload.sub)}`, token);
    if (adminDoc && adminDoc.role === 'admin') {
      return { uid: payload.sub, email: payload.email };
    }
    return null;
  } catch {
    return null;
  }
}

// Ensure data directory exists for SQLite
const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(path.join(dataDir, 'store.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');

function checkpointDb() {
  try {
    db.pragma('wal_checkpoint(PASSIVE)');
  } catch {
    // Ignore transient busy checkpoint
  }
}

// Initialize SQLite Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT,
    role TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS addresses (
    id TEXT PRIMARY KEY,
    owner_key TEXT NOT NULL,
    label TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    street TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    lat REAL,
    lng REAL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL,
    subcategory TEXT NOT NULL,
    description TEXT NOT NULL,
    price INTEGER NOT NULL,
    compare_at_price INTEGER,
    stock INTEGER NOT NULL,
    image_url TEXT NOT NULL,
    is_customizable INTEGER NOT NULL DEFAULT 0,
    customization_type TEXT NOT NULL DEFAULT 'none',
    available_sizes TEXT NOT NULL,
    available_colors TEXT NOT NULL,
    fabric_or_material TEXT NOT NULL,
    is_featured INTEGER NOT NULL DEFAULT 0,
    featured_order INTEGER NOT NULL DEFAULT 999,
    promo_badge TEXT NOT NULL DEFAULT '',
    promo_tone TEXT NOT NULL DEFAULT 'coral',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS city_rates (
    id TEXT PRIMARY KEY,
    city TEXT UNIQUE NOT NULL,
    state TEXT NOT NULL,
    delivery_fee INTEGER NOT NULL,
    free_above INTEGER NOT NULL,
    eta_days TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    owner_key TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    shipping_address_json TEXT NOT NULL,
    city TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    total_amount INTEGER NOT NULL,
    payment_method TEXT NOT NULL,
    advance_paid INTEGER NOT NULL,
    cod_balance INTEGER NOT NULL,
    upi_ref TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    status_history_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_notifications (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    recipient_email TEXT NOT NULL DEFAULT '',
    recipient_phone TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    body_preview TEXT NOT NULL,
    status_trigger TEXT NOT NULL,
    delivery_state TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS customization_config (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );
`);

function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

// Safe SQLite migrations for phone-based users and WhatsApp notification logs
const userTableInfo = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string; notnull: number }>;
const hasPhoneNormalizedCol = userTableInfo.some((c) => c.name === 'phone_normalized');
const emailIsNotNull = userTableInfo.some((c) => c.name === 'email' && c.notnull === 1);
if (!hasPhoneNormalizedCol || emailIsNotNull) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS users_migrated (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        phone_normalized TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'customer',
        created_at TEXT NOT NULL
      );
    `);
    const oldUsers = db.prepare('SELECT id, name, email, phone, password_hash, role, created_at FROM users').all() as Array<{
      id: string;
      name: string;
      email: string;
      phone: string;
      password_hash: string;
      role: string;
      created_at: string;
    }>;
    const seenPhones = new Set<string>();
    const insertMigrated = db.prepare(
      'INSERT INTO users_migrated (id, name, email, phone, phone_normalized, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const u of oldUsers) {
      const norm = normalizePhone(u.phone);
      const uniqueNorm = norm.length >= 7 && !seenPhones.has(norm) ? norm : null;
      if (uniqueNorm) seenPhones.add(uniqueNorm);
      insertMigrated.run(u.id, u.name, '', u.phone || '', uniqueNorm, u.password_hash, u.role, u.created_at);
    }
    db.exec('DROP TABLE users; ALTER TABLE users_migrated RENAME TO users;');
  })();
}

const notifCols = (db.prepare('PRAGMA table_info(email_notifications)').all() as Array<{ name: string }>).map(
  (c) => c.name
);
if (!notifCols.includes('recipient_phone')) {
  db.exec("ALTER TABLE email_notifications ADD COLUMN recipient_phone TEXT NOT NULL DEFAULT ''");
  db.exec(`
    UPDATE email_notifications
    SET recipient_phone = COALESCE(
      (SELECT customer_phone FROM orders WHERE orders.id = email_notifications.order_id),
      ''
    )
    WHERE recipient_phone = ''
  `);
}

const SUPPORTED_PLACEMENTS = [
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
];

const DEFAULT_CUSTOMIZATION_CONFIG = {
  techniques: [
    { id: 'tech-dtg', name: 'DTG', surcharge: 250, description: 'Direct-to-garment high-resolution print', active: true },
    { id: 'tech-puff', name: 'Puff Print', surcharge: 350, description: '3D raised tactile puff-ink print', active: true },
    { id: 'tech-embroidery', name: 'Embroidery', surcharge: 500, description: 'Precision stitched embroidery finish', active: true },
    { id: 'tech-glitter', name: 'Glitter Print', surcharge: 390, description: 'Sparkle-flake heat-cured print', active: true },
    { id: 'tech-metallic', name: 'Metallic Print', surcharge: 420, description: 'Mirror-sheen metallic foil finish', active: true },
  ],
  placements: SUPPORTED_PLACEMENTS,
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
  fabrics: [
    '260 GSM Combed Organic Cotton',
    '100% Pre-Washed Flax Linen',
    '240 GSM Supima Cotton Pique',
    'Slub Cotton-Silk Blend',
    'Handspun Chanderi Silk',
  ],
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

function getCustomizationConfig() {
  const row = db.prepare("SELECT value_json FROM customization_config WHERE key = 'global'").get() as
    | { value_json: string }
    | undefined;
  if (!row) {
    db.prepare("INSERT INTO customization_config (key, value_json) VALUES ('global', ?)").run(
      JSON.stringify(DEFAULT_CUSTOMIZATION_CONFIG)
    );
    return DEFAULT_CUSTOMIZATION_CONFIG;
  }
  const parsed = JSON.parse(row.value_json) as Partial<typeof DEFAULT_CUSTOMIZATION_CONFIG>;
  let changed = false;

  const placements =
    Array.isArray(parsed.placements) &&
    parsed.placements.length <= 5 &&
    parsed.placements.includes('Collar & Placket')
      ? ((changed = true), SUPPORTED_PLACEMENTS)
      : Array.isArray(parsed.placements)
        ? parsed.placements
        : DEFAULT_CUSTOMIZATION_CONFIG.placements;

  const categories =
    Array.isArray(parsed.categories) && parsed.categories.length > 0
      ? parsed.categories
      : ((changed = true), DEFAULT_CUSTOMIZATION_CONFIG.categories);

  const subcategories = Array.isArray(parsed.subcategories)
    ? parsed.subcategories
    : DEFAULT_CUSTOMIZATION_CONFIG.subcategories;

  const sizes = Array.isArray(parsed.sizes)
    ? parsed.sizes
    : DEFAULT_CUSTOMIZATION_CONFIG.sizes;

  const merged = {
    ...DEFAULT_CUSTOMIZATION_CONFIG,
    ...parsed,
    placements,
    categories,
    subcategories,
    sizes,
  };

  if (changed) {
    db.prepare("UPDATE customization_config SET value_json = ? WHERE key = 'global'").run(
      JSON.stringify(merged)
    );
  }
  return merged;
}

const DEFAULT_CATEGORY_TABS = [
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
];

function isValidImageUrl(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.trim().length > 0 &&
    val.length <= 3_000_000 &&
    (val.trim().startsWith('/') ||
      val.trim().startsWith('https://') ||
      val.trim().startsWith('http://') ||
      val.trim().startsWith('data:image/'))
  );
}

const DEFAULT_HERO_IMAGE_URL = '/assets/aistudio/Vastrotam__Saree__Style_and_Gold_6875f4e4.png';

const DEFAULT_FRONTPAGE_CONFIG = {
  heroImageUrl: DEFAULT_HERO_IMAGE_URL,
  heroEyebrow: 'Handloom Sarees · Customization · Jewellery',
  heroTitle: 'Heirloom textiles and custom craft, tailored to every occasion.',
  heroSubtitle:
    'Explore pure Varanasi silks, customizable apparel with DTG, puff, embroidery, glitter, and metallic finishes, and handcrafted Kundan jewellery — with instant UPI QR or 25% advance COD checkout.',
  heroBadgeText: '',
  sectionTitle: 'Featured Collections',
  sectionSubtitle: 'Browse our curated sarees, customizable apparel, and heirloom jewellery.',
  allTabMode: 'featured_first' as 'featured_first' | 'featured_only',
  categoryTabs: DEFAULT_CATEGORY_TABS,
};

function sanitizeCategoryTabs(rawTabs: unknown) {
  const incoming = Array.isArray(rawTabs) ? rawTabs : [];
  const customCfg = getCustomizationConfig();
  const baseTabs = [
    DEFAULT_CATEGORY_TABS[0],
    ...customCfg.categories.map((cat) => ({
      id: cat.slug,
      label: cat.label,
      image_url: isValidImageUrl(cat.image_url)
        ? cat.image_url
        : DEFAULT_CATEGORY_TABS.find((d) => d.id === cat.slug)?.image_url ||
          '/src/assets/images/hero_kora_zari_1795444899389.jpg',
    })),
  ];

  return baseTabs.map((def) => {
    const match = incoming.find((t: { id?: string } | null) => t && t.id === def.id);
    return {
      id: def.id,
      label: typeof match?.label === 'string' && match.label.trim() ? match.label.trim().slice(0, 32) : def.label,
      image_url: isValidImageUrl(match?.image_url) ? match.image_url.trim() : def.image_url,
    };
  });
}

function getFrontpageConfig() {
  const row = db.prepare("SELECT value_json FROM customization_config WHERE key = 'frontpage'").get() as
    | { value_json: string }
    | undefined;
  if (!row) {
    db.prepare("INSERT INTO customization_config (key, value_json) VALUES ('frontpage', ?)").run(
      JSON.stringify(DEFAULT_FRONTPAGE_CONFIG)
    );
    return DEFAULT_FRONTPAGE_CONFIG;
  }
  const parsed = JSON.parse(row.value_json);
  const merged = {
    ...DEFAULT_FRONTPAGE_CONFIG,
    ...parsed,
    heroImageUrl: isValidImageUrl(parsed.heroImageUrl) ? parsed.heroImageUrl.trim() : DEFAULT_HERO_IMAGE_URL,
    heroBadgeText: typeof parsed.heroBadgeText === 'string' ? parsed.heroBadgeText : '',
    categoryTabs: sanitizeCategoryTabs(parsed.categoryTabs),
  } as typeof DEFAULT_FRONTPAGE_CONFIG;

  if (parsed.heroImageUrl === undefined) {
    db.prepare("UPDATE customization_config SET value_json = ? WHERE key = 'frontpage'").run(
      JSON.stringify(merged)
    );
  }
  return merged;
}

// Security helpers
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

function timingSafeStringMatch(input: string, secret: string): boolean {
  const a = Buffer.from(input);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(userId: string | null, role: 'customer' | 'admin'): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, role, expires_at) VALUES (?, ?, ?, ?)').run(
    tokenHash,
    userId,
    role,
    expiresAt
  );
  return rawToken;
}

function getSessionFromRequest(req: Request): { userId: string | null; role: string } | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const row = db
    .prepare('SELECT user_id, role, expires_at FROM sessions WHERE token_hash = ?')
    .get(hashToken(token)) as { user_id: string | null; role: string; expires_at: number } | undefined;
  if (!row || row.expires_at < Date.now()) {
    if (row) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    }
    return null;
  }
  return { userId: row.user_id, role: row.role };
}

async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const session = getSessionFromRequest(req);
  if (session && session.role === 'admin') {
    next();
    return;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      const fbAdmin = await verifyFirebaseAdminToken(token);
      if (fbAdmin) {
        next();
        return;
      }
    }
  }
  res.status(401).json({ error: 'Admin authentication required.' });
}

function getOwnerKey(req: Request): string {
  const session = getSessionFromRequest(req);
  if (session?.userId) return `user:${session.userId}`;
  const guestId = String(req.headers['x-guest-id'] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return guestId ? `guest:${guestId}` : 'guest:anonymous';
}

// Seed initial catalog, city delivery rates, and sample orders if empty
function seedInitialData() {
  const productCount = (db.prepare('SELECT COUNT(*) as cnt FROM products').get() as { cnt: number }).cnt;
  const now = new Date().toISOString();

  if (productCount === 0) {
    const insertProduct = db.prepare(`
      INSERT INTO products (
        id, name, slug, category, subcategory, description, price, stock, image_url,
        is_customizable, customization_type, available_sizes, available_colors, fabric_or_material, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const seedProducts = [
      {
        id: 'prod-saree-1',
        name: 'Peacock Teal Banarasi Katan Silk Saree',
        slug: 'peacock-teal-banarasi-katan-silk-saree',
        category: 'sarees',
        subcategory: 'Banarasi Silk',
        description: 'Pure mulberry katan silk handwoven in Varanasi with coral-gold zari floral jaal and matching unstitched blouse piece.',
        price: 14800,
        stock: 14,
        image_url: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
        is_customizable: 0,
        customization_type: 'none',
        available_sizes: JSON.stringify(['Free Size (5.5m + 0.9m Blouse)']),
        available_colors: JSON.stringify(['Deep Teal & Coral Gold', 'Seafoam & Antique Zari']),
        fabric_or_material: '100% Pure Katan Mulberry Silk',
      },
      {
        id: 'prod-saree-2',
        name: 'Blush Peach Chanderi Tissue Saree',
        slug: 'blush-peach-chanderi-tissue-saree',
        category: 'sarees',
        subcategory: 'Chanderi Handloom',
        description: 'Featherweight Chanderi silk-cotton tissue weave bordered with scalloped antique gold zari motifs for daytime festivities.',
        price: 8950,
        stock: 22,
        image_url: '/src/assets/images/hero_kora_zari_1795444899389.jpg',
        is_customizable: 0,
        customization_type: 'none',
        available_sizes: JSON.stringify(['Free Size (5.5m + 0.9m Blouse)']),
        available_colors: JSON.stringify(['Blush Peach', 'Ice Mist Ivory']),
        fabric_or_material: 'Chanderi Silk Cotton Tissue',
      },
      {
        id: 'prod-saree-3',
        name: 'Seafoam Organza Handwoven Zari Saree',
        slug: 'seafoam-organza-handwoven-zari-saree',
        category: 'sarees',
        subcategory: 'Kora Organza',
        description: 'Sheer crisp kora organza finished with delicate hand-loomed terracotta floral butis and a broad pallu border.',
        price: 11200,
        stock: 9,
        image_url: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
        is_customizable: 0,
        customization_type: 'none',
        available_sizes: JSON.stringify(['Free Size (5.5m + 0.9m Blouse)']),
        available_colors: JSON.stringify(['Seafoam Mint', 'Deep Teal']),
        fabric_or_material: 'Handwoven Silk Organza',
      },
      {
        id: 'prod-men-1',
        name: 'Heavyweight Organic Crew Tee',
        slug: 'heavyweight-organic-crew-tee',
        category: 'customization',
        subcategory: 'Custom Tees',
        description: '260 GSM combed organic cotton jersey tailored for DTG, Puff Print, Embroidery, Glitter Print, and Metallic Print.',
        price: 1450,
        stock: 48,
        image_url: '/src/assets/images/product_mens_printable_1795444900163.jpg',
        is_customizable: 1,
        customization_type: 'print',
        available_sizes: JSON.stringify(['S', 'M', 'L', 'XL', 'XXL']),
        available_colors: JSON.stringify(['Black', 'Cream', 'White', 'Heather Grey', 'Lite Blue', 'Brown', 'Navy', 'Lilac', 'Sage', 'Maroon']),
        fabric_or_material: '260 GSM Combed Organic Cotton',
      },
      {
        id: 'prod-men-2',
        name: 'Tailored Linen Resort Overshirt',
        slug: 'tailored-linen-resort-overshirt',
        category: 'customization',
        subcategory: 'Custom Shirts',
        description: 'Breathable European flax linen button-down ready for custom placement prints or stitched finishes.',
        price: 2890,
        stock: 30,
        image_url: '/src/assets/images/product_mens_printable_1795444900163.jpg',
        is_customizable: 1,
        customization_type: 'print',
        available_sizes: JSON.stringify(['S', 'M', 'L', 'XL', 'XXL']),
        available_colors: JSON.stringify(['Cream', 'White', 'Lite Blue', 'Sage', 'Navy', 'Deep Teal']),
        fabric_or_material: '100% Pre-Washed Flax Linen',
      },
      {
        id: 'prod-men-3',
        name: 'Structured Pique Polo',
        slug: 'structured-pique-polo',
        category: 'customization',
        subcategory: 'Custom Polos',
        description: 'Matte-knit Supima cotton polo built for clean chest, sleeve, or back customization.',
        price: 2150,
        stock: 36,
        image_url: '/src/assets/images/product_mens_printable_1795444900163.jpg',
        is_customizable: 1,
        customization_type: 'print',
        available_sizes: JSON.stringify(['S', 'M', 'L', 'XL', 'XXL']),
        available_colors: JSON.stringify(['Black', 'White', 'Lite Blue', 'Navy', 'Sage', 'Maroon']),
        fabric_or_material: '240 GSM Supima Cotton Pique',
      },
      {
        id: 'prod-emb-1',
        name: 'Ivory Bandhgala Kurta',
        slug: 'ivory-bandhgala-kurta',
        category: 'customization',
        subcategory: 'Custom Kurtas',
        description: 'Hand-finished cotton-silk kurta tailored for precision embroidery or metallic finishes along the collar, chest, or cuff.',
        price: 4600,
        stock: 19,
        image_url: '/src/assets/images/product_custom_embroidery_1795444899545.jpg',
        is_customizable: 1,
        customization_type: 'embroidery',
        available_sizes: JSON.stringify(['S', 'M', 'L', 'XL', 'XXL']),
        available_colors: JSON.stringify(['Cream', 'White', 'Deep Teal', 'Sage', 'Navy']),
        fabric_or_material: 'Slub Cotton-Silk Blend',
      },
      {
        id: 'prod-emb-2',
        name: 'Chanderi Kurta & Dupatta Set',
        slug: 'chanderi-kurta-dupatta-set',
        category: 'customization',
        subcategory: 'Custom Ethnic',
        description: 'Graceful straight-cut Chanderi silhouette paired with a sheer dupatta, customizable across multiple finishes and placements.',
        price: 5400,
        stock: 16,
        image_url: '/src/assets/images/product_custom_embroidery_1795444899545.jpg',
        is_customizable: 1,
        customization_type: 'embroidery',
        available_sizes: JSON.stringify(['XS', 'S', 'M', 'L', 'XL']),
        available_colors: JSON.stringify(['Cream', 'Lilac', 'Lite Blue', 'Terracotta', 'Deep Teal']),
        fabric_or_material: 'Handspun Chanderi Silk',
      },
      {
        id: 'prod-emb-3',
        name: 'Heritage Linen Overshirt Jacket',
        slug: 'heritage-linen-overshirt-jacket',
        category: 'customization',
        subcategory: 'Custom Outerwear',
        description: 'Structured artisanal overshirt jacket crafted for chest, sleeve, or full-back custom finishes.',
        price: 6200,
        stock: 12,
        image_url: '/src/assets/images/product_custom_embroidery_1795444899545.jpg',
        is_customizable: 1,
        customization_type: 'embroidery',
        available_sizes: JSON.stringify(['XS', 'S', 'M', 'L', 'XL', 'XXL']),
        available_colors: JSON.stringify(['Black', 'Brown', 'Sage', 'Navy', 'Deep Teal']),
        fabric_or_material: 'Heavy Artisanal Linen Canvas',
      },
      {
        id: 'prod-jewel-1',
        name: 'Royal Kundan & Pearl Bridal Choker Set',
        slug: 'royal-kundan-pearl-bridal-choker-set',
        category: 'jewellery',
        subcategory: 'Kundan Necklaces',
        description: 'Hand-set uncut kundan stones framed in 22k gold-toned brass with freshwater pearl drops and matching chandbali studs.',
        price: 7800,
        stock: 11,
        image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
        is_customizable: 0,
        customization_type: 'none',
        available_sizes: JSON.stringify(['Adjustable Dori Fit']),
        available_colors: JSON.stringify(['Antique Gold & Pearl', 'Emerald & Coral Accent']),
        fabric_or_material: '22k Gold-Plated Brass, Kundan & Pearl',
      },
      {
        id: 'prod-jewel-2',
        name: 'Temple Filigree Pearl-Drop Jhumkas',
        slug: 'temple-filigree-pearl-drop-jhumkas',
        category: 'jewellery',
        subcategory: 'Earrings',
        description: 'Lightweight sculpted dome jhumkas featuring fine rawa granulation and hand-strung pearl fringes.',
        price: 2650,
        stock: 28,
        image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
        is_customizable: 0,
        customization_type: 'none',
        available_sizes: JSON.stringify(['4.5 cm Drop']),
        available_colors: JSON.stringify(['Antique Gold', 'Rose Gold Finish']),
        fabric_or_material: '22k Micron Gold-Plated Sterling Base',
      },
      {
        id: 'prod-jewel-3',
        name: 'Meenakari Teal & Coral Kundan Bangles (Pair)',
        slug: 'meenakari-teal-coral-kundan-bangles',
        category: 'jewellery',
        subcategory: 'Bangles & Cuffs',
        description: 'Hand-enameled Jaipur meenakari kadas accented with polki stones in signature teal and terracotta enamels.',
        price: 3900,
        stock: 18,
        image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
        is_customizable: 0,
        customization_type: 'none',
        available_sizes: JSON.stringify(['2.4', '2.6', '2.8']),
        available_colors: JSON.stringify(['Teal & Terracotta Meenakari']),
        fabric_or_material: 'Gold-Plated Brass & Hand Enamel',
      },
    ];

    for (const p of seedProducts) {
      insertProduct.run(
        p.id, p.name, p.slug, p.category, p.subcategory, p.description,
        p.price, p.stock, p.image_url, p.is_customizable, p.customization_type,
        p.available_sizes, p.available_colors, p.fabric_or_material, now
      );
    }
  }

  const rateCount = (db.prepare('SELECT COUNT(*) as cnt FROM city_rates').get() as { cnt: number }).cnt;
  if (rateCount === 0) {
    const insertRate = db.prepare(`
      INSERT INTO city_rates (id, city, state, delivery_fee, free_above, eta_days, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);
    const cities = [
      { id: 'city-jaipur', city: 'Jaipur', state: 'Rajasthan', delivery_fee: 39, free_above: 4999, eta_days: '2–3 days' },
      { id: 'city-mumbai', city: 'Mumbai', state: 'Maharashtra', delivery_fee: 49, free_above: 5999, eta_days: '2–4 days' },
      { id: 'city-delhi', city: 'Delhi', state: 'Delhi NCR', delivery_fee: 59, free_above: 5999, eta_days: '2–4 days' },
      { id: 'city-bengaluru', city: 'Bengaluru', state: 'Karnataka', delivery_fee: 59, free_above: 5999, eta_days: '3–4 days' },
      { id: 'city-pune', city: 'Pune', state: 'Maharashtra', delivery_fee: 49, free_above: 5999, eta_days: '3–4 days' },
      { id: 'city-hyderabad', city: 'Hyderabad', state: 'Telangana', delivery_fee: 59, free_above: 5999, eta_days: '3–5 days' },
      { id: 'city-kolkata', city: 'Kolkata', state: 'West Bengal', delivery_fee: 69, free_above: 6999, eta_days: '3–5 days' },
      { id: 'city-chennai', city: 'Chennai', state: 'Tamil Nadu', delivery_fee: 69, free_above: 6999, eta_days: '4–5 days' },
      { id: 'city-standard', city: 'Standard Nationwide', state: 'All India', delivery_fee: 99, free_above: 7999, eta_days: '5–7 days' },
    ];
    for (const c of cities) {
      insertRate.run(c.id, c.city, c.state, c.delivery_fee, c.free_above, c.eta_days);
    }
  }

  const orderCount = (db.prepare('SELECT COUNT(*) as cnt FROM orders').get() as { cnt: number }).cnt;
  if (orderCount === 0) {
    const insertOrder = db.prepare(`
      INSERT INTO orders (
        id, user_id, owner_key, customer_name, customer_email, customer_phone,
        shipping_address_json, city, items_json, subtotal, delivery_fee, total_amount,
        payment_method, advance_paid, cod_balance, upi_ref, status, status_history_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const t1 = new Date(Date.now() - 4 * 86400000).toISOString();
    const t2 = new Date(Date.now() - 2 * 86400000).toISOString();
    const t3 = new Date(Date.now() - 18 * 3600000).toISOString();
    const t4 = new Date(Date.now() - 3 * 3600000).toISOString();

    const sampleOrders = [
      {
        id: 'KZ-1041',
        customer_name: 'Ananya Sharma',
        customer_email: 'ananya.sharma@example.com',
        customer_phone: '+91 98201 44120',
        city: 'Mumbai',
        address: {
          label: 'Home',
          full_name: 'Ananya Sharma',
          phone: '+91 98201 44120',
          street: '14 Pali Hill Crescent, Bandra West',
          city: 'Mumbai',
          state: 'Maharashtra',
          postal_code: '400050',
        },
        items: [
          {
            product_id: 'prod-saree-1',
            name: 'Peacock Teal Banarasi Katan Silk Saree',
            category: 'sarees',
            image_url: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
            quantity: 1,
            size: 'Free Size (5.5m + 0.9m Blouse)',
            color: 'Deep Teal & Coral Gold',
            unit_price: 14800,
          },
        ],
        subtotal: 14800,
        delivery_fee: 0,
        total_amount: 14800,
        payment_method: 'upi_full',
        advance_paid: 14800,
        cod_balance: 0,
        upi_ref: 'UPI4098127731',
        status: 'Delivered',
        history: [
          { status: 'Order Placed', timestamp: t1, note: 'UPI full payment verified.' },
          { status: 'Crafting & Quality Check', timestamp: t2, note: 'Silk weave inspected and steam finished.' },
          { status: 'Packed & Dispatched', timestamp: t3, note: 'Dispatched via BlueDart Express.' },
          { status: 'Out for Delivery', timestamp: t4, note: 'Rider arrived in Bandra West.' },
          { status: 'Delivered', timestamp: now, note: 'Delivered and signed at doorstep.' },
        ],
        created_at: t1,
      },
      {
        id: 'KZ-1042',
        customer_name: 'Rohan Malhotra',
        customer_email: 'rohan.malhotra@example.com',
        customer_phone: '+91 98112 77390',
        city: 'Delhi',
        address: {
          label: 'Studio',
          full_name: 'Rohan Malhotra',
          phone: '+91 98112 77390',
          street: 'B-28 Defence Colony',
          city: 'Delhi',
          state: 'Delhi NCR',
          postal_code: '110024',
        },
        items: [
          {
            product_id: 'prod-emb-1',
            name: 'Ivory Bandhgala Kurta',
            category: 'customization',
            image_url: '/src/assets/images/product_custom_embroidery_1795444899545.jpg',
            quantity: 1,
            size: 'L',
            color: 'Cream',
            unit_price: 5100,
            customization: {
              technique: 'Embroidery',
              placement: 'Collar & Placket',
              finishColor: '#006D77',
              finishColorName: 'Deep Teal',
              surcharge: 500,
            },
          },
          {
            product_id: 'prod-men-1',
            name: 'Heavyweight Organic Crew Tee',
            category: 'customization',
            image_url: '/src/assets/images/product_mens_printable_1795444900163.jpg',
            quantity: 2,
            size: 'L',
            color: 'Sage',
            unit_price: 1700,
            customization: {
              technique: 'DTG',
              placement: 'Left Chest',
              finishColor: '#006D77',
              finishColorName: 'Deep Teal',
              surcharge: 250,
            },
          },
        ],
        subtotal: 8650,
        delivery_fee: 0,
        total_amount: 8650,
        payment_method: 'advance_cod',
        advance_paid: 2163,
        cod_balance: 6487,
        upi_ref: 'UPI9923104421',
        status: 'Out for Delivery',
        history: [
          { status: 'Order Placed', timestamp: t2, note: '25% UPI advance verified; balance COD.' },
          { status: 'Crafting & Quality Check', timestamp: t3, note: 'Custom embroidery & screen print completed.' },
          { status: 'Packed & Dispatched', timestamp: t4, note: 'Left Jaipur workshop for Delhi hub.' },
          { status: 'Out for Delivery', timestamp: now, note: 'Courier out for delivery in South Delhi.' },
        ],
        created_at: t2,
      },
      {
        id: 'KZ-1043',
        customer_name: 'Meera Krishnan',
        customer_email: 'meera.k@example.com',
        customer_phone: '+91 98450 22198',
        city: 'Bengaluru',
        address: {
          label: 'Home',
          full_name: 'Meera Krishnan',
          phone: '+91 98450 22198',
          street: '42 12th Main, Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          postal_code: '560038',
        },
        items: [
          {
            product_id: 'prod-jewel-1',
            name: 'Royal Kundan & Pearl Bridal Choker Set',
            category: 'jewellery',
            image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
            quantity: 1,
            size: 'Adjustable Dori Fit',
            color: 'Antique Gold & Pearl',
            unit_price: 7800,
          },
        ],
        subtotal: 7800,
        delivery_fee: 0,
        total_amount: 7800,
        payment_method: 'upi_full',
        advance_paid: 7800,
        cod_balance: 0,
        upi_ref: 'UPI7823419012',
        status: 'Crafting & Quality Check',
        history: [
          { status: 'Order Placed', timestamp: t3, note: 'Full UPI payment confirmed.' },
          { status: 'Crafting & Quality Check', timestamp: now, note: 'Jewellery clasp and pearl setting verified.' },
        ],
        created_at: t3,
      },
      {
        id: 'KZ-1044',
        customer_name: 'Ananya Sharma',
        customer_email: 'ananya.sharma@example.com',
        customer_phone: '+91 98201 44120',
        city: 'Jaipur',
        address: {
          label: 'Parents Home',
          full_name: 'Ananya Sharma',
          phone: '+91 98201 44120',
          street: '92 C-Scheme Ashok Marg',
          city: 'Jaipur',
          state: 'Rajasthan',
          postal_code: '302001',
        },
        items: [
          {
            product_id: 'prod-jewel-2',
            name: 'Temple Filigree Pearl-Drop Jhumkas',
            category: 'jewellery',
            image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
            quantity: 1,
            size: '4.5 cm Drop',
            color: 'Antique Gold',
            unit_price: 2650,
          },
        ],
        subtotal: 2650,
        delivery_fee: 39,
        total_amount: 2689,
        payment_method: 'advance_cod',
        advance_paid: 672,
        cod_balance: 2017,
        upi_ref: 'UPI5501928374',
        status: 'Order Placed',
        history: [
          { status: 'Order Placed', timestamp: t4, note: '25% UPI advance paid; ₹2,017 COD on arrival.' },
        ],
        created_at: t4,
      },
    ];

    for (const o of sampleOrders) {
      insertOrder.run(
        o.id,
        null,
        'seed',
        o.customer_name,
        '',
        o.customer_phone,
        JSON.stringify(o.address),
        o.city,
        JSON.stringify(o.items),
        o.subtotal,
        o.delivery_fee,
        o.total_amount,
        o.payment_method,
        o.advance_paid,
        o.cod_balance,
        o.upi_ref,
        o.status,
        JSON.stringify(o.history),
        o.created_at,
        now
      );
    }

    db.prepare(`
      INSERT INTO email_notifications (id, order_id, recipient_email, recipient_phone, subject, body_preview, status_trigger, delivery_state, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'mail-seed-1',
      'KZ-1042',
      '',
      '+91 98112 77390',
      'Vastrotam — Order KZ-1042 is Out for Delivery',
      'Hi Rohan Malhotra, your bespoke order KZ-1042 is now Out for Delivery in Delhi. Remaining COD balance: ₹6,487.',
      'Out for Delivery',
      'logged_whatsapp',
      now
    );
  }
}

seedInitialData();

function hasMigration(name: string): boolean {
  return Boolean(db.prepare('SELECT value FROM admin_config WHERE key = ?').get(`migration:${name}`));
}

function markMigration(name: string): void {
  db.prepare('INSERT OR IGNORE INTO admin_config (key, value) VALUES (?, ?)').run(
    `migration:${name}`,
    new Date().toISOString()
  );
}

// One-time migration: unify legacy 'mens-printable' and 'embroidery' categories into 'customization'
if (!hasMigration('legacy_catalog_v1')) {
  const legacyCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM products WHERE category IN ('mens-printable', 'embroidery')")
      .get() as { cnt: number }
  ).cnt;
  if (legacyCount > 0) {
    db.prepare("UPDATE products SET category = 'customization' WHERE category IN ('mens-printable', 'embroidery')").run();
    db.prepare("UPDATE products SET name = 'Heavyweight Organic Crew Tee', subcategory = 'Custom Tees' WHERE id = 'prod-men-1' AND (name LIKE '%Printable%' OR subcategory LIKE '%Printable%')").run();
    db.prepare("UPDATE products SET name = 'Tailored Linen Resort Overshirt', subcategory = 'Custom Shirts' WHERE id = 'prod-men-2' AND (name LIKE '%Printable%' OR subcategory LIKE '%Printable%')").run();
    db.prepare("UPDATE products SET name = 'Structured Pique Polo', subcategory = 'Custom Polos' WHERE id = 'prod-men-3' AND (name LIKE '%Printable%' OR subcategory LIKE '%Printable%')").run();
    db.prepare("UPDATE products SET name = 'Ivory Bandhgala Kurta', subcategory = 'Custom Kurtas' WHERE id = 'prod-emb-1' AND (name LIKE '%Embroidery%' OR subcategory LIKE '%Embroidery%')").run();
    db.prepare("UPDATE products SET name = 'Chanderi Kurta & Dupatta Set', subcategory = 'Custom Ethnic' WHERE id = 'prod-emb-2' AND (name LIKE '%Embroidery%' OR subcategory LIKE '%Embroidery%')").run();
    db.prepare("UPDATE products SET name = 'Heritage Linen Overshirt Jacket', subcategory = 'Custom Outerwear' WHERE id = 'prod-emb-3' AND (name LIKE '%Embroidery%' OR subcategory LIKE '%Embroidery%')").run();
    db.prepare("UPDATE products SET available_colors = ? WHERE category = 'customization' AND id IN ('prod-men-1','prod-men-2','prod-men-3')").run(
      JSON.stringify(['Black', 'Cream', 'White', 'Heather Grey', 'Lite Blue', 'Brown', 'Navy', 'Lilac', 'Sage', 'Maroon'])
    );
  }
  markMigration('legacy_catalog_v1');
}

// Safe column migrations for featured frontpage ordering & promo bubbles
const existingProductCols = (db.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>).map((c) => c.name);
if (!existingProductCols.includes('compare_at_price')) {
  db.exec('ALTER TABLE products ADD COLUMN compare_at_price INTEGER');
}
if (!existingProductCols.includes('is_featured')) {
  db.exec('ALTER TABLE products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0');
}
if (!existingProductCols.includes('featured_order')) {
  db.exec('ALTER TABLE products ADD COLUMN featured_order INTEGER NOT NULL DEFAULT 999');
}
if (!existingProductCols.includes('promo_badge')) {
  db.exec("ALTER TABLE products ADD COLUMN promo_badge TEXT NOT NULL DEFAULT ''");
}
if (!existingProductCols.includes('promo_tone')) {
  db.exec("ALTER TABLE products ADD COLUMN promo_tone TEXT NOT NULL DEFAULT 'coral'");
}
if (!existingProductCols.includes('categories_json')) {
  db.exec("ALTER TABLE products ADD COLUMN categories_json TEXT NOT NULL DEFAULT '[]'");
}
if (!existingProductCols.includes('placement_coords_json')) {
  db.exec("ALTER TABLE products ADD COLUMN placement_coords_json TEXT NOT NULL DEFAULT '{}'");
}
if (!existingProductCols.includes('images_json')) {
  db.exec("ALTER TABLE products ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'");
}
if (!existingProductCols.includes('show_color')) {
  db.exec('ALTER TABLE products ADD COLUMN show_color INTEGER NOT NULL DEFAULT 1');
}
if (!existingProductCols.includes('show_size')) {
  db.exec('ALTER TABLE products ADD COLUMN show_size INTEGER NOT NULL DEFAULT 1');
}
if (!existingProductCols.includes('image_focal_points_json')) {
  db.exec("ALTER TABLE products ADD COLUMN image_focal_points_json TEXT NOT NULL DEFAULT '[]'");
}

// One-time seed of default frontpage featured selection & promo bubbles (never re-applied if Admin clears featured items)
if (!hasMigration('initial_featured_v1')) {
  const featuredCount = (db.prepare('SELECT COUNT(*) as cnt FROM products WHERE is_featured = 1').get() as { cnt: number }).cnt;
  if (featuredCount === 0) {
    db.prepare(
      "UPDATE products SET is_featured = 1, featured_order = 1, promo_badge = '15% Off', promo_tone = 'coral', compare_at_price = 17400 WHERE id = 'prod-saree-1'"
    ).run();
    db.prepare(
      "UPDATE products SET is_featured = 1, featured_order = 2, promo_badge = 'Sale', promo_tone = 'teal', compare_at_price = 1800 WHERE id = 'prod-men-1'"
    ).run();
    db.prepare(
      "UPDATE products SET is_featured = 1, featured_order = 3, promo_badge = '10% Off', promo_tone = 'coral', compare_at_price = 5100 WHERE id = 'prod-emb-1'"
    ).run();
    db.prepare(
      "UPDATE products SET is_featured = 1, featured_order = 4, promo_badge = 'Discounted', promo_tone = 'peach', compare_at_price = 8900 WHERE id = 'prod-jewel-1'"
    ).run();
    db.prepare(
      "UPDATE products SET is_featured = 1, featured_order = 5, promo_badge = '20% Off', promo_tone = 'coral', compare_at_price = 11200 WHERE id = 'prod-saree-2'"
    ).run();
  }
  markMigration('initial_featured_v1');
}

getCustomizationConfig();
getFrontpageConfig();
checkpointDb();

// Automated WhatsApp / Status Notification Service
async function sendOrderStatusNotification(params: {
  orderId: string;
  recipientPhone: string;
  customerName: string;
  status: string;
  city: string;
  totalAmount: number;
  codBalance: number;
  note?: string;
}) {
  const { orderId, recipientPhone, customerName, status, city, codBalance, note } = params;
  const subject = `Vastrotam — Order ${orderId} Update: ${status}`;
  const codClause = codBalance > 0 ? ` Cash on Delivery balance due at doorstep: ₹${codBalance.toLocaleString('en-IN')}.` : ' Payment settled in full via UPI.';
  const bodyPreview = `Hi ${customerName}, order ${orderId} (${city}) is now "${status}".${note ? ` Note: ${note}.` : ''}${codClause}`;

  const deliveryState = 'logged_whatsapp';
  const logId = `wa-${crypto.randomBytes(6).toString('hex')}`;
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO email_notifications (id, order_id, recipient_email, recipient_phone, subject, body_preview, status_trigger, delivery_state, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(logId, orderId, '', recipientPhone, subject, bodyPreview, status, deliveryState, createdAt);

  return {
    id: logId,
    order_id: orderId,
    recipient_phone: recipientPhone,
    subject,
    body_preview: bodyPreview,
    status_trigger: status,
    delivery_state: deliveryState,
    created_at: createdAt,
  };
}

// Express App & HTTP + WebSocket Server
const app = express();
app.use(express.json({ limit: '8mb' }));

const httpServer = http.createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

interface WSClientMeta {
  ws: WebSocket;
  orderIds: Set<string>;
  role: 'customer' | 'admin';
}

const wsClients = new Set<WSClientMeta>();

wss.on('connection', (ws) => {
  const meta: WSClientMeta = { ws, orderIds: new Set(), role: 'customer' };
  wsClients.add(meta);

  ws.send(JSON.stringify({ type: 'ws:connected', timestamp: new Date().toISOString() }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'subscribe') {
        if (Array.isArray(msg.orderIds)) {
          for (const id of msg.orderIds) {
            if (typeof id === 'string' && id.length <= 32) {
              meta.orderIds.add(id.toUpperCase());
            }
          }
        }
        if (msg.role === 'admin') {
          meta.role = 'admin';
        }
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  ws.on('close', () => {
    wsClients.delete(meta);
  });
});

function broadcastOrderEvent(eventType: 'order:created' | 'order:updated', order: ReturnType<typeof formatOrderRow>, emailLog?: unknown) {
  const payload = JSON.stringify({
    type: eventType,
    order,
    emailLog: emailLog ?? null,
    timestamp: new Date().toISOString(),
  });
  for (const client of wsClients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function formatProductRow(row: Record<string, unknown>) {
  const primaryCat = String(row.category);
  let parsedCats: string[] = [];
  try {
    const rawCats = JSON.parse(String(row.categories_json || '[]'));
    if (Array.isArray(rawCats) && rawCats.length > 0) {
      parsedCats = rawCats.map((c) => String(c).trim()).filter(Boolean);
    }
  } catch {
    parsedCats = [];
  }
  if (parsedCats.length === 0 && primaryCat) {
    parsedCats = [primaryCat];
  }

  let parsedPlacementCoords: Record<string, { xPct: number; yPct: number; wPct?: number; hPct?: number }> = {};
  try {
    const rawCoords = JSON.parse(String(row.placement_coords_json || '{}'));
    if (rawCoords && typeof rawCoords === 'object' && !Array.isArray(rawCoords)) {
      parsedPlacementCoords = rawCoords;
    }
  } catch {
    parsedPlacementCoords = {};
  }

  let parsedImages: string[] = [];
  try {
    const rawImgs = JSON.parse(String(row.images_json || '[]'));
    if (Array.isArray(rawImgs)) {
      parsedImages = rawImgs.filter((u): u is string => isValidImageUrl(u)).map((u) => u.trim());
    }
  } catch {
    parsedImages = [];
  }
  const primaryImage = parsedImages[0] || String(row.image_url);
  if (parsedImages.length === 0 && primaryImage) {
    parsedImages = [primaryImage];
  }

  let rawFocalList: unknown[] = [];
  try {
    const parsed = JSON.parse(String(row.image_focal_points_json || '[]'));
    if (Array.isArray(parsed)) rawFocalList = parsed;
  } catch {
    rawFocalList = [];
  }
  const parsedFocalPoints = parsedImages.map((_, idx) => sanitizeFocalPoint(rawFocalList[idx]));
  const primaryFocalPoint = parsedFocalPoints[0] || { x: 50, y: 50, zoom: 1 };

  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    category: primaryCat,
    categories: parsedCats,
    subcategory: String(row.subcategory),
    description: String(row.description),
    price: Number(row.price),
    compare_at_price: row.compare_at_price !== null && row.compare_at_price !== undefined ? Number(row.compare_at_price) : null,
    stock: Number(row.stock),
    image_url: primaryImage,
    images: parsedImages,
    image_focal_point: primaryFocalPoint,
    image_focal_points: parsedFocalPoints,
    is_customizable: Boolean(row.is_customizable),
    customization_type: String(row.customization_type),
    available_sizes: JSON.parse(String(row.available_sizes || '[]')),
    available_colors: JSON.parse(String(row.available_colors || '[]')),
    show_color: row.show_color === undefined || row.show_color === null ? true : Boolean(row.show_color),
    show_size: row.show_size === undefined || row.show_size === null ? true : Boolean(row.show_size),
    fabric_or_material: String(row.fabric_or_material),
    placement_coords: parsedPlacementCoords,
    is_featured: Boolean(row.is_featured),
    featured_order: Number(row.featured_order ?? 999),
    promo_badge: String(row.promo_badge || ''),
    promo_tone: (String(row.promo_tone || 'coral') as 'coral' | 'teal' | 'peach'),
    active: Boolean(row.active),
    created_at: String(row.created_at),
  };
}

function sanitizeFocalPoint(raw: unknown): { x: number; y: number; zoom: number } {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const x = typeof obj.x === 'number' && Number.isFinite(obj.x) ? Math.max(0, Math.min(100, Math.round(obj.x))) : 50;
  const y = typeof obj.y === 'number' && Number.isFinite(obj.y) ? Math.max(0, Math.min(100, Math.round(obj.y))) : 50;
  const rawZoom = typeof obj.zoom === 'number' && Number.isFinite(obj.zoom) ? obj.zoom : 1;
  const zoom = Math.max(1, Math.min(2.4, Math.round(rawZoom * 100) / 100));
  return { x, y, zoom };
}

function formatOrderRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    user_id: row.user_id ? String(row.user_id) : null,
    customer_name: String(row.customer_name),
    customer_phone: String(row.customer_phone),
    shipping_address: JSON.parse(String(row.shipping_address_json)),
    city: String(row.city),
    items: JSON.parse(String(row.items_json)),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    total_amount: Number(row.total_amount),
    payment_method: String(row.payment_method),
    advance_paid: Number(row.advance_paid),
    cod_balance: Number(row.cod_balance),
    upi_ref: String(row.upi_ref || ''),
    status: String(row.status),
    status_history: JSON.parse(String(row.status_history_json)),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function lookupCityRate(cityName: string) {
  const clean = cityName.trim();
  if (clean) {
    const exact = db
      .prepare('SELECT * FROM city_rates WHERE LOWER(city) = LOWER(?) AND active = 1')
      .get(clean) as Record<string, unknown> | undefined;
    if (exact) return exact;
  }
  const fallback = db
    .prepare("SELECT * FROM city_rates WHERE LOWER(city) LIKE '%standard%' AND active = 1 LIMIT 1")
    .get() as Record<string, unknown> | undefined;
  return (
    fallback || {
      id: 'city-standard',
      city: 'Standard Nationwide',
      state: 'All India',
      delivery_fee: 99,
      free_above: 7999,
      eta_days: '5–7 days',
      active: 1,
    }
  );
}

// ---------- Customer Auth Routes (Phone / WhatsApp Number) ----------
app.post('/api/auth/register', (req, res) => {
  const { name, phone, password } = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Please provide your full name.' });
    return;
  }
  const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 24) : '';
  const phoneNormalized = normalizePhone(cleanPhone);
  if (phoneNormalized.length < 7 || phoneNormalized.length > 15) {
    res.status(400).json({ error: 'Please provide a valid WhatsApp / mobile phone number.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE phone_normalized = ?').get(phoneNormalized);
  if (existing) {
    res.status(409).json({ error: 'An account with this WhatsApp / phone number already exists.' });
    return;
  }

  const userId = `usr-${crypto.randomBytes(6).toString('hex')}`;
  const cleanName = name.trim().slice(0, 80);
  const createdAt = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, name, email, phone, phone_normalized, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, cleanName, '', cleanPhone, phoneNormalized, hashPassword(password), 'customer', createdAt);

  // Migrate any guest addresses & orders to this user
  const guestId = String(req.headers['x-guest-id'] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (guestId) {
    db.prepare('UPDATE addresses SET owner_key = ? WHERE owner_key = ?').run(`user:${userId}`, `guest:${guestId}`);
    db.prepare('UPDATE orders SET user_id = ?, owner_key = ? WHERE owner_key = ?').run(userId, `user:${userId}`, `guest:${guestId}`);
  }

  const token = createSession(userId, 'customer');
  res.status(201).json({
    token,
    user: { id: userId, name: cleanName, phone: cleanPhone, role: 'customer' },
  });
});

app.post('/api/auth/login', (req, res) => {
  const { phone, password } = req.body || {};
  if (typeof phone !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'WhatsApp / phone number and password are required.' });
    return;
  }
  const phoneNormalized = normalizePhone(phone);
  if (phoneNormalized.length < 7) {
    res.status(400).json({ error: 'Please enter a valid WhatsApp / phone number.' });
    return;
  }

  const user = db
    .prepare('SELECT id, name, phone, password_hash, role FROM users WHERE phone_normalized = ?')
    .get(phoneNormalized) as
    | { id: string; name: string; phone: string; password_hash: string; role: string }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid phone number or password.' });
    return;
  }

  const token = createSession(user.id, 'customer');
  res.json({
    token,
    user: { id: user.id, name: user.name, phone: user.phone, role: user.role },
  });
});

app.get('/api/auth/me', (req, res) => {
  const session = getSessionFromRequest(req);
  if (!session?.userId) {
    res.status(401).json({ error: 'Not signed in.' });
    return;
  }
  const user = db
    .prepare('SELECT id, name, phone, role FROM users WHERE id = ?')
    .get(session.userId) as Record<string, unknown> | undefined;
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  res.json({ user });
});

// ---------- Admin Auth Routes ----------
app.get('/api/admin/auth-status', (_req, res) => {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  const stored = db.prepare("SELECT value FROM admin_config WHERE key = 'admin_password_hash'").get() as
    | { value: string }
    | undefined;
  res.json({
    envConfigured: envPass.length > 0,
    configured: envPass.length > 0 || Boolean(stored?.value),
  });
});

app.post('/api/admin/bootstrap', (req, res) => {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass.length > 0) {
    res.status(403).json({ error: 'Admin passcode is configured via environment variables.' });
    return;
  }
  const existing = db.prepare("SELECT value FROM admin_config WHERE key = 'admin_password_hash'").get();
  if (existing) {
    res.status(409).json({ error: 'Admin access has already been claimed. Please sign in.' });
    return;
  }
  const { passcode } = req.body || {};
  if (typeof passcode !== 'string' || passcode.length < 6) {
    res.status(400).json({ error: 'Admin passcode must be at least 6 characters.' });
    return;
  }
  const hashed = hashPassword(passcode);
  const insertResult = db
    .prepare("INSERT OR IGNORE INTO admin_config (key, value) VALUES ('admin_password_hash', ?)")
    .run(hashed);
  if (insertResult.changes === 0) {
    res.status(409).json({ error: 'Admin access was already claimed.' });
    return;
  }
  const token = createSession(null, 'admin');
  checkpointDb();
  res.status(201).json({ token });
});

app.post('/api/admin/login', (req, res) => {
  const { passcode } = req.body || {};
  if (typeof passcode !== 'string' || !passcode) {
    res.status(400).json({ error: 'Admin passcode is required.' });
    return;
  }
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass.length > 0) {
    if (!timingSafeStringMatch(passcode, envPass)) {
      res.status(401).json({ error: 'Incorrect admin passcode.' });
      return;
    }
    const token = createSession(null, 'admin');
    res.json({ token });
    return;
  }

  const stored = db.prepare("SELECT value FROM admin_config WHERE key = 'admin_password_hash'").get() as
    | { value: string }
    | undefined;
  if (!stored || !verifyPassword(passcode, stored.value)) {
    res.status(401).json({ error: 'Incorrect admin passcode.' });
    return;
  }
  const token = createSession(null, 'admin');
  res.json({ token });
});

// ---------- Public Storefront Routes ----------
app.get('/api/products', (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const includeInactive = req.query.all === 'true' && getSessionFromRequest(req)?.role === 'admin';

  let rows = (includeInactive
    ? db.prepare('SELECT * FROM products ORDER BY is_featured DESC, featured_order ASC, created_at DESC').all()
    : db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY is_featured DESC, featured_order ASC, created_at DESC').all()) as Record<
    string,
    unknown
  >[];

  if (category && category !== 'all') {
    rows = rows.filter((r) => {
      if (String(r.category) === category) return true;
      try {
        const cats = JSON.parse(String(r.categories_json || '[]'));
        return Array.isArray(cats) && cats.includes(category);
      } catch {
        return false;
      }
    });
  }
  if (search) {
    rows = rows.filter(
      (r) =>
        String(r.name).toLowerCase().includes(search) ||
        String(r.subcategory).toLowerCase().includes(search) ||
        String(r.description).toLowerCase().includes(search)
    );
  }

  res.json({ products: rows.map(formatProductRow) });
});

app.get('/api/city-rates', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM city_rates WHERE active = 1 ORDER BY delivery_fee ASC, city ASC')
    .all() as Record<string, unknown>[];
  res.json({
    rates: rows.map((r) => ({
      id: String(r.id),
      city: String(r.city),
      state: String(r.state),
      delivery_fee: Number(r.delivery_fee),
      free_above: Number(r.free_above),
      eta_days: String(r.eta_days),
      active: Boolean(r.active),
    })),
  });
});

// ---------- Address Book & GPS Reverse Geocode ----------
app.get('/api/addresses', (req, res) => {
  const ownerKey = getOwnerKey(req);
  const rows = db
    .prepare('SELECT * FROM addresses WHERE owner_key = ? ORDER BY is_default DESC, created_at DESC')
    .all(ownerKey) as Record<string, unknown>[];
  res.json({
    addresses: rows.map((r) => ({
      id: String(r.id),
      label: String(r.label),
      full_name: String(r.full_name),
      phone: String(r.phone),
      street: String(r.street),
      city: String(r.city),
      state: String(r.state),
      postal_code: String(r.postal_code),
      lat: r.lat !== null ? Number(r.lat) : null,
      lng: r.lng !== null ? Number(r.lng) : null,
      is_default: Boolean(r.is_default),
      created_at: String(r.created_at),
    })),
  });
});

app.post('/api/addresses', (req, res) => {
  const ownerKey = getOwnerKey(req);
  const { label, full_name, phone, street, city, state, postal_code, lat, lng, is_default } = req.body || {};
  if (!full_name || !phone || !street || !city || !state || !postal_code) {
    res.status(400).json({ error: 'All address fields are required.' });
    return;
  }

  const id = `addr-${crypto.randomBytes(6).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const makeDefault = Boolean(is_default);

  const tx = db.transaction(() => {
    if (makeDefault) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE owner_key = ?').run(ownerKey);
    }
    const existingCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM addresses WHERE owner_key = ?').get(ownerKey) as { cnt: number }
    ).cnt;
    const defaultFlag = makeDefault || existingCount === 0 ? 1 : 0;

    db.prepare(`
      INSERT INTO addresses (id, owner_key, label, full_name, phone, street, city, state, postal_code, lat, lng, is_default, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      ownerKey,
      String(label || 'Home').trim().slice(0, 40),
      String(full_name).trim().slice(0, 80),
      String(phone).trim().slice(0, 24),
      String(street).trim().slice(0, 200),
      String(city).trim().slice(0, 60),
      String(state).trim().slice(0, 60),
      String(postal_code).trim().slice(0, 16),
      typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
      typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
      defaultFlag,
      createdAt
    );
  });
  tx();

  res.status(201).json({ id });
});

app.patch('/api/addresses/:id/default', (req, res) => {
  const ownerKey = getOwnerKey(req);
  const { id } = req.params;
  const existing = db.prepare('SELECT id FROM addresses WHERE id = ? AND owner_key = ?').get(id, ownerKey);
  if (!existing) {
    res.status(404).json({ error: 'Address not found.' });
    return;
  }
  const tx = db.transaction(() => {
    db.prepare('UPDATE addresses SET is_default = 0 WHERE owner_key = ?').run(ownerKey);
    db.prepare('UPDATE addresses SET is_default = 1 WHERE id = ? AND owner_key = ?').run(id, ownerKey);
  });
  tx();
  res.json({ ok: true });
});

app.delete('/api/addresses/:id', (req, res) => {
  const ownerKey = getOwnerKey(req);
  const result = db.prepare('DELETE FROM addresses WHERE id = ? AND owner_key = ?').run(req.params.id, ownerKey);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Address not found.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/geocode/reverse', async (req, res) => {
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({ error: 'Valid GPS coordinates are required.' });
    return;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(lng.toFixed(6))}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'KoraAndZariStorefront/1.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.ok) {
      const data = (await response.json()) as {
        display_name?: string;
        address?: Record<string, string>;
      };
      const addr = data.address || {};
      const streetParts = [addr.house_number, addr.road, addr.suburb, addr.neighbourhood].filter(Boolean);
      const city = addr.city || addr.town || addr.village || addr.state_district || '';
      const state = addr.state || '';
      const postalCode = addr.postcode || '';
      res.json({
        street: streetParts.join(', ') || data.display_name?.split(',').slice(0, 2).join(', ') || '',
        city,
        state,
        postalCode,
        lat,
        lng,
      });
      return;
    }
  } catch {
    // Graceful fallback below
  }

  res.json({
    street: `GPS Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    city: '',
    state: '',
    postalCode: '',
    lat,
    lng,
  });
});

// ---------- Checkout UPI QR & Orders ----------
app.post('/api/checkout/upi-qr', async (req, res) => {
  const amount = Number(req.body?.amount);
  const note = String(req.body?.note || 'Vastrotam Order').replace(/[^a-zA-Z0-9 -]/g, '').slice(0, 50);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    res.status(400).json({ error: 'Invalid payment amount.' });
    return;
  }

  const merchantVpa = process.env.UPI_MERCHANT_VPA || 'vastrotam@upi';
  const upiUri = `upi://pay?pa=${encodeURIComponent(merchantVpa)}&pn=${encodeURIComponent('Vastrotam')}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;

  try {
    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 260,
      margin: 2,
      color: {
        dark: '#006D77',
        light: '#FFFFFF',
      },
    });
    res.json({ qrDataUrl, upiUri, merchantVpa, amount });
  } catch {
    res.status(500).json({ error: 'Unable to generate UPI QR code.' });
  }
});

app.post('/api/orders', async (req, res) => {
  const session = getSessionFromRequest(req);
  const ownerKey = getOwnerKey(req);
  const { customer_name, customer_phone, shipping_address, items, payment_method, upi_ref } =
    req.body || {};

  const cleanPhone = typeof customer_phone === 'string' ? customer_phone.trim().slice(0, 24) : '';
  if (
    typeof customer_name !== 'string' ||
    customer_name.trim().length < 2 ||
    normalizePhone(cleanPhone).length < 7
  ) {
    res.status(400).json({ error: 'Valid customer name and WhatsApp / mobile phone number are required.' });
    return;
  }

  if (
    !shipping_address ||
    !shipping_address.street ||
    !shipping_address.city ||
    !shipping_address.state ||
    !shipping_address.postal_code
  ) {
    res.status(400).json({ error: 'Complete shipping address including city is required.' });
    return;
  }

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Cart cannot be empty.' });
    return;
  }

  if (payment_method !== 'upi_full' && payment_method !== 'advance_cod') {
    res.status(400).json({ error: 'Invalid payment method.' });
    return;
  }

  const cleanUpiRef = typeof upi_ref === 'string' ? upi_ref.trim().slice(0, 64) : '';
  if (cleanUpiRef.length < 4) {
    res.status(400).json({ error: 'Please enter your UPI transaction reference ID after scanning the QR code.' });
    return;
  }

  try {
    // Read canonical catalog, customization surcharges & city rates from Firestore first (falls back to SQLite)
    const uniqueProdIds = Array.from(
      new Set(
        items
          .map((it: { product_id?: unknown }) => String(it?.product_id || '').trim())
          .filter((id: string) => /^[a-zA-Z0-9_-]+$/.test(id))
      )
    );
    const hasCustomItem = items.some((it: { customization?: unknown }) => Boolean(it?.customization));
    const [fsProductsList, fsCustomCfg, fsCityRates] = await Promise.all([
      Promise.all(
        uniqueProdIds.map(async (pid) => [pid, await fetchFirestoreDocument(`products/${encodeURIComponent(pid)}`)] as const)
      ),
      hasCustomItem ? fetchFirestoreDocument('customization_settings/global') : Promise.resolve(null),
      fetchFirestoreActiveCityRates(),
    ]);
    const fsProductMap = new Map<string, Record<string, unknown>>();
    for (const [pid, docData] of fsProductsList) {
      if (docData && docData.active !== false) {
        fsProductMap.set(pid, docData);
      }
    }

    const orderResult = db.transaction(() => {
      let subtotal = 0;
      const verifiedItems: Array<Record<string, unknown>> = [];

      for (const item of items) {
        const productId = String(item.product_id || '');
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty) || qty <= 0 || qty > 50) {
          throw new Error('Invalid item quantity.');
        }

        const fsProd = fsProductMap.get(productId);
        const sqliteProd = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(productId) as
          | Record<string, unknown>
          | undefined;
        const prod = fsProd || sqliteProd;
        if (!prod) {
          throw new Error(`Product ${productId} is no longer available.`);
        }
        if (Number(prod.stock) < qty) {
          throw new Error(`Insufficient stock for ${String(prod.name)} (${Number(prod.stock)} remaining).`);
        }

        let surcharge = 0;
        if (item.customization && Boolean(prod.is_customizable)) {
          const cfgTechniques = Array.isArray(fsCustomCfg?.techniques)
            ? (fsCustomCfg.techniques as Array<{ name?: string; surcharge?: number; active?: boolean }>)
            : getCustomizationConfig().techniques;
          const techName = String(item.customization.technique || '');
          const matchedTech = cfgTechniques.find(
            (t) => t.active !== false && String(t.name || '').toLowerCase() === techName.toLowerCase()
          );
          if (matchedTech) {
            surcharge = Number(matchedTech.surcharge || 0);
          } else if (item.customization.kind === 'embroidery') {
            surcharge = 500;
          } else {
            surcharge = 250;
          }
        }

        const unitPrice = Number(prod.price) + surcharge;
        subtotal += unitPrice * qty;

        db.prepare('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?').run(qty, productId);

        verifiedItems.push({
          product_id: String(prod.id || productId),
          name: String(prod.name),
          category: String(prod.category),
          image_url: String(prod.image_url),
          quantity: qty,
          size: String(item.size ?? '').slice(0, 60),
          color: String(item.color ?? '').slice(0, 60),
          unit_price: unitPrice,
          customization: item.customization || undefined,
        });
      }

      const cityName = String(shipping_address.city).trim();
      const matchedRate = (() => {
        if (fsCityRates && fsCityRates.length > 0) {
          const exactFs = fsCityRates.find(
            (r) => String(r.city || '').trim().toLowerCase() === cityName.toLowerCase()
          );
          if (exactFs) return exactFs;
          const fallbackFs = fsCityRates.find((r) =>
            String(r.city || '').toLowerCase().includes('standard')
          );
          if (fallbackFs) return fallbackFs;
        }
        return lookupCityRate(cityName);
      })();
      const deliveryFee =
        subtotal >= Number(matchedRate.free_above) ? 0 : Number(matchedRate.delivery_fee);
      const totalAmount = subtotal + deliveryFee;

      const advancePaid =
        payment_method === 'upi_full' ? totalAmount : Math.round(totalAmount * 0.25);
      const codBalance = totalAmount - advancePaid;

      const orderNum = 1045 + Math.floor(Math.random() * 8900);
      const orderId = `KZ-${orderNum}`;
      const now = new Date().toISOString();
      const status = 'Order Placed';
      const initialNote =
        payment_method === 'upi_full'
          ? `Full UPI payment (₹${advancePaid.toLocaleString('en-IN')}) received · Ref ${cleanUpiRef}`
          : `25% UPI advance (₹${advancePaid.toLocaleString('en-IN')}) received · Balance ₹${codBalance.toLocaleString('en-IN')} COD`;

      const history = [{ status, timestamp: now, note: initialNote }];

      db.prepare(`
        INSERT INTO orders (
          id, user_id, owner_key, customer_name, customer_email, customer_phone,
          shipping_address_json, city, items_json, subtotal, delivery_fee, total_amount,
          payment_method, advance_paid, cod_balance, upi_ref, status, status_history_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderId,
        session?.userId || null,
        ownerKey,
        customer_name.trim().slice(0, 80),
        '',
        cleanPhone,
        JSON.stringify(shipping_address),
        cityName,
        JSON.stringify(verifiedItems),
        subtotal,
        deliveryFee,
        totalAmount,
        payment_method,
        advancePaid,
        codBalance,
        cleanUpiRef,
        status,
        JSON.stringify(history),
        now,
        now
      );

      const savedRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>;
      return formatOrderRow(savedRow);
    })();

    const emailLog = await sendOrderStatusNotification({
      orderId: orderResult.id,
      recipientPhone: orderResult.customer_phone,
      customerName: orderResult.customer_name,
      status: orderResult.status,
      city: orderResult.city,
      totalAmount: orderResult.total_amount,
      codBalance: orderResult.cod_balance,
      note: orderResult.status_history[0]?.note,
    });

    broadcastOrderEvent('order:created', orderResult, emailLog);
    checkpointDb();
    res.status(201).json({ order: orderResult, emailLog });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to place order.' });
  }
});

app.get('/api/orders/my', (req, res) => {
  const session = getSessionFromRequest(req);
  const ownerKey = getOwnerKey(req);

  let rows: Record<string, unknown>[];
  if (session?.userId) {
    const user = db.prepare('SELECT phone FROM users WHERE id = ?').get(session.userId) as
      | { phone: string }
      | undefined;
    const userPhoneNorm = normalizePhone(user?.phone || '');
    const allRows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Record<string, unknown>[];
    rows = allRows.filter(
      (r) =>
        r.user_id === session.userId ||
        r.owner_key === ownerKey ||
        (userPhoneNorm.length >= 7 && normalizePhone(String(r.customer_phone || '')) === userPhoneNorm)
    );
  } else {
    rows = db
      .prepare('SELECT * FROM orders WHERE owner_key = ? ORDER BY created_at DESC')
      .all(ownerKey) as Record<string, unknown>[];
  }

  res.json({ orders: rows.map(formatOrderRow) });
});

app.get('/api/orders/track/:orderId', (req, res) => {
  const rawQuery = req.params.orderId.trim();
  const cleanId = rawQuery.toUpperCase();
  const exactRow = db.prepare('SELECT * FROM orders WHERE UPPER(id) = ?').get(cleanId) as
    | Record<string, unknown>
    | undefined;

  let matchedOrders: ReturnType<typeof formatOrderRow>[] = [];
  if (exactRow) {
    matchedOrders = [formatOrderRow(exactRow)];
  } else {
    const targetPhone = normalizePhone(rawQuery);
    if (targetPhone.length >= 7) {
      const allRows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Record<string, unknown>[];
      matchedOrders = allRows
        .filter((r) => normalizePhone(String(r.customer_phone || '')) === targetPhone)
        .map(formatOrderRow);
    }
  }

  if (matchedOrders.length === 0) {
    res.status(404).json({
      error: `No order found for Order ID or WhatsApp number "${rawQuery}".`,
    });
    return;
  }

  const primaryOrder = matchedOrders[0];
  const notifications = db
    .prepare('SELECT * FROM email_notifications WHERE UPPER(order_id) = ? ORDER BY created_at DESC')
    .all(primaryOrder.id.toUpperCase()) as Record<string, unknown>[];

  res.json({
    order: primaryOrder,
    matchedOrders,
    emailNotifications: notifications.map((e) => ({
      id: String(e.id),
      order_id: String(e.order_id),
      recipient_phone: String(e.recipient_phone || primaryOrder.customer_phone),
      subject: String(e.subject),
      body_preview: String(e.body_preview),
      status_trigger: String(e.status_trigger),
      delivery_state: String(e.delivery_state),
      created_at: String(e.created_at),
    })),
  });
});

// ---------- Admin Protected Routes ----------
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const orders = (db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(
    formatOrderRow
  );
  const products = (db.prepare('SELECT * FROM products').all() as Record<string, unknown>[]).map(formatProductRow);

  const nonCancelled = orders.filter((o) => o.status !== 'Cancelled');
  const totalRevenue = nonCancelled.reduce((sum, o) => sum + o.total_amount, 0);
  const advanceCollected = nonCancelled.reduce((sum, o) => sum + o.advance_paid, 0);
  const pendingCodBalance = nonCancelled
    .filter((o) => o.status !== 'Delivered')
    .reduce((sum, o) => sum + o.cod_balance, 0);

  const customCfg = getCustomizationConfig();
  const categoryMap: Record<string, { category: string; label: string; revenue: number; units: number }> = {};
  for (const cat of customCfg.categories) {
    categoryMap[cat.slug] = { category: cat.slug, label: cat.label, revenue: 0, units: 0 };
  }

  const cityMap = new Map<string, { city: string; orders: number; revenue: number }>();
  const statusMap = new Map<string, number>();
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

    const phoneKey = normalizePhone(order.customer_phone) || order.customer_name.toLowerCase();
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

  res.json({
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
  });
});

app.get('/api/admin/orders', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Record<string, unknown>[];
  res.json({ orders: rows.map(formatOrderRow) });
});

app.post('/api/admin/restore-orders', requireAdmin, (req, res) => {
  const incoming = Array.isArray(req.body?.orders) ? req.body.orders : [];
  let restored = 0;
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO orders (
      id, user_id, owner_key, customer_name, customer_email, customer_phone,
      shipping_address_json, city, items_json, subtotal, delivery_fee, total_amount,
      payment_method, advance_paid, cod_balance, upi_ref, status, status_history_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const o of incoming) {
      if (!o || typeof o.id !== 'string') continue;
      const result = insertStmt.run(
        o.id,
        o.user_id || null,
        'restored',
        String(o.customer_name || ''),
        '',
        String(o.customer_phone || ''),
        JSON.stringify(o.shipping_address || {}),
        String(o.city || ''),
        JSON.stringify(Array.isArray(o.items) ? o.items : []),
        Number(o.subtotal || 0),
        Number(o.delivery_fee || 0),
        Number(o.total_amount || 0),
        o.payment_method === 'upi_full' ? 'upi_full' : 'advance_cod',
        Number(o.advance_paid || 0),
        Number(o.cod_balance || 0),
        String(o.upi_ref || ''),
        String(o.status || 'Order Placed'),
        JSON.stringify(Array.isArray(o.status_history) ? o.status_history : []),
        String(o.created_at || new Date().toISOString()),
        String(o.updated_at || new Date().toISOString())
      );
      if (result.changes > 0) restored += 1;
    }
  });
  tx();
  if (restored > 0) checkpointDb();
  res.json({ restored });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
  const orderId = req.params.id;
  const { status, note } = req.body || {};
  const allowedStatuses = [
    'Order Placed',
    'Crafting & Quality Check',
    'Packed & Dispatched',
    'Out for Delivery',
    'Delivered',
    'Cancelled',
  ];
  if (!allowedStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid order status.' });
    return;
  }

  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const history = JSON.parse(String(row.status_history_json)) as Array<{
    status: string;
    timestamp: string;
    note: string;
  }>;
  const now = new Date().toISOString();
  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : `Order moved to ${status}.`;
  history.push({ status, timestamp: now, note: cleanNote });

  db.prepare('UPDATE orders SET status = ?, status_history_json = ?, updated_at = ? WHERE id = ?').run(
    status,
    JSON.stringify(history),
    now,
    orderId
  );

  const updatedRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>;
  const formatted = formatOrderRow(updatedRow);

  const emailLog = await sendOrderStatusNotification({
    orderId: formatted.id,
    recipientPhone: formatted.customer_phone,
    customerName: formatted.customer_name,
    status: formatted.status,
    city: formatted.city,
    totalAmount: formatted.total_amount,
    codBalance: formatted.cod_balance,
    note: cleanNote,
  });

  broadcastOrderEvent('order:updated', formatted, emailLog);
  checkpointDb();
  res.json({ order: formatted, emailLog });
});

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const {
    name,
    category,
    categories,
    subcategory,
    description,
    price,
    compare_at_price,
    stock,
    image_url,
    images,
    image_focal_point,
    image_focal_points,
    is_customizable,
    customization_type,
    available_sizes,
    available_colors,
    show_color,
    show_size,
    fabric_or_material,
    placement_coords,
    is_featured,
    featured_order,
    promo_badge,
    promo_tone,
  } = req.body || {};

  const parsedCategories = Array.isArray(categories)
    ? categories.map((c: unknown) => String(c).trim()).filter(Boolean)
    : [];
  const primaryCategory = String(category || parsedCategories[0] || '').trim();
  const finalCategories = parsedCategories.length > 0 ? parsedCategories : primaryCategory ? [primaryCategory] : [];

  if (!name || !primaryCategory || !Number.isFinite(Number(price)) || Number(price) <= 0) {
    res.status(400).json({ error: 'Product name, category, and positive price are required.' });
    return;
  }

  const defaultImages: Record<string, string> = {
    sarees: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
    customization: '/src/assets/images/product_mens_printable_1795444900163.jpg',
    jewellery: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
  };

  const id = `prod-${crypto.randomBytes(5).toString('hex')}`;
  const slug = `${String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')}-${id.slice(-4)}`;
  const now = new Date().toISOString();
  const parsedCompareAt =
    compare_at_price !== undefined && compare_at_price !== null && Number(compare_at_price) > 0
      ? Math.round(Number(compare_at_price))
      : null;
  const cleanTone = promo_tone === 'teal' || promo_tone === 'peach' ? promo_tone : 'coral';

  const validImages = Array.isArray(images)
    ? images.filter((u: unknown): u is string => isValidImageUrl(u)).map((u: string) => u.trim())
    : [];
  const fallbackImage = isValidImageUrl(image_url)
    ? image_url.trim()
    : defaultImages[primaryCategory] || defaultImages.sarees;
  const finalImages = validImages.length > 0 ? validImages : [fallbackImage];
  const resolvedImage = finalImages[0];

  const finalFocalPoints = finalImages.map((_, idx) =>
    Array.isArray(image_focal_points)
      ? sanitizeFocalPoint(image_focal_points[idx])
      : idx === 0 && image_focal_point
        ? sanitizeFocalPoint(image_focal_point)
        : { x: 50, y: 50, zoom: 1 }
  );

  const coordsJson =
    placement_coords && typeof placement_coords === 'object' && !Array.isArray(placement_coords)
      ? JSON.stringify(placement_coords)
      : '{}';

  const showColorInt = show_color === false ? 0 : 1;
  const showSizeInt = show_size === false ? 0 : 1;

  db.prepare(`
    INSERT INTO products (
      id, name, slug, category, categories_json, subcategory, description, price, compare_at_price, stock, image_url, images_json, image_focal_points_json,
      is_customizable, customization_type, available_sizes, available_colors, show_color, show_size, fabric_or_material, placement_coords_json,
      is_featured, featured_order, promo_badge, promo_tone, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    String(name).trim().slice(0, 120),
    slug,
    primaryCategory,
    JSON.stringify(finalCategories),
    String(subcategory || 'Curated').trim().slice(0, 120),
    String(description || '').trim().slice(0, 600),
    Math.round(Number(price)),
    parsedCompareAt,
    Math.max(0, Math.round(Number(stock || 0))),
    resolvedImage,
    JSON.stringify(finalImages),
    JSON.stringify(finalFocalPoints),
    is_customizable ? 1 : 0,
    String(customization_type || 'none'),
    JSON.stringify(Array.isArray(available_sizes) && available_sizes.length ? available_sizes : ['Standard']),
    JSON.stringify(Array.isArray(available_colors) && available_colors.length ? available_colors : ['Black', 'Cream', 'White']),
    showColorInt,
    showSizeInt,
    String(fabric_or_material || 'Artisanal Craft').trim().slice(0, 180),
    coordsJson,
    is_featured ? 1 : 0,
    Number.isFinite(Number(featured_order)) ? Math.round(Number(featured_order)) : 999,
    typeof promo_badge === 'string' ? promo_badge.trim().slice(0, 28) : '',
    cleanTone,
    now
  );

  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
  checkpointDb();
  res.status(201).json({ product: formatProductRow(row) });
});

app.patch('/api/admin/products/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const price = req.body?.price !== undefined ? Math.max(1, Math.round(Number(req.body.price))) : Number(existing.price);
  const compareAtPrice =
    req.body?.compare_at_price === null || req.body?.compare_at_price === ''
      ? null
      : req.body?.compare_at_price !== undefined
        ? Math.max(1, Math.round(Number(req.body.compare_at_price)))
        : (existing.compare_at_price !== null && existing.compare_at_price !== undefined ? Number(existing.compare_at_price) : null);
  const stock = req.body?.stock !== undefined ? Math.max(0, Math.round(Number(req.body.stock))) : Number(existing.stock);
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(existing.active);
  const name = req.body?.name ? String(req.body.name).trim().slice(0, 120) : String(existing.name);
  const description = req.body?.description !== undefined
    ? String(req.body.description).trim().slice(0, 600)
    : String(existing.description);

  const incomingCategories = Array.isArray(req.body?.categories)
    ? req.body.categories.map((c: unknown) => String(c).trim()).filter(Boolean)
    : null;
  const primaryCategory =
    req.body?.category && String(req.body.category).trim()
      ? String(req.body.category).trim()
      : incomingCategories && incomingCategories.length > 0
        ? incomingCategories[0]
        : String(existing.category);
  const categoriesJson =
    incomingCategories && incomingCategories.length > 0
      ? JSON.stringify(incomingCategories)
      : req.body?.category
        ? JSON.stringify([primaryCategory])
        : String(existing.categories_json || JSON.stringify([primaryCategory]));

  const subcategory = req.body?.subcategory !== undefined
    ? String(req.body.subcategory).trim().slice(0, 120) || 'Curated'
    : String(existing.subcategory);

  const incomingImages = Array.isArray(req.body?.images)
    ? req.body.images.filter((u: unknown): u is string => isValidImageUrl(u)).map((u: string) => u.trim())
    : null;

  let imageUrl = req.body?.image_url !== undefined && isValidImageUrl(req.body.image_url)
    ? String(req.body.image_url).trim()
    : String(existing.image_url);
  let imagesJson = String(existing.images_json || '[]');
  if (incomingImages && incomingImages.length > 0) {
    imageUrl = incomingImages[0];
    imagesJson = JSON.stringify(incomingImages);
  } else if (req.body?.image_url !== undefined && isValidImageUrl(req.body.image_url)) {
    let existingImgs: string[] = [];
    try {
      const parsed = JSON.parse(imagesJson);
      if (Array.isArray(parsed)) existingImgs = parsed.filter((u): u is string => isValidImageUrl(u));
    } catch {
      existingImgs = [];
    }
    if (existingImgs.length === 0) {
      imagesJson = JSON.stringify([imageUrl]);
    } else {
      existingImgs[0] = imageUrl;
      imagesJson = JSON.stringify(existingImgs);
    }
  }

  const incomingFocalPoints = Array.isArray(req.body?.image_focal_points)
    ? req.body.image_focal_points
    : null;
  let existingFocalList: unknown[] = [];
  try {
    const parsed = JSON.parse(String(existing.image_focal_points_json || '[]'));
    if (Array.isArray(parsed)) existingFocalList = parsed;
  } catch {
    existingFocalList = [];
  }
  const finalImageCount = (() => {
    try {
      const parsed = JSON.parse(imagesJson);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed.length : 1;
    } catch {
      return 1;
    }
  })();
  const finalFocalPoints = Array.from({ length: finalImageCount }, (_, idx) => {
    if (incomingFocalPoints) return sanitizeFocalPoint(incomingFocalPoints[idx]);
    if (idx === 0 && req.body?.image_focal_point) return sanitizeFocalPoint(req.body.image_focal_point);
    return sanitizeFocalPoint(existingFocalList[idx]);
  });
  const imageFocalPointsJson = JSON.stringify(finalFocalPoints);

  const fabric = req.body?.fabric_or_material !== undefined
    ? String(req.body.fabric_or_material).trim().slice(0, 180)
    : String(existing.fabric_or_material);
  const sizesJson = Array.isArray(req.body?.available_sizes) && req.body.available_sizes.length > 0
    ? JSON.stringify(req.body.available_sizes.map((s: unknown) => String(s).trim()).filter(Boolean))
    : String(existing.available_sizes);
  const colorsJson = Array.isArray(req.body?.available_colors) && req.body.available_colors.length > 0
    ? JSON.stringify(req.body.available_colors.map((c: unknown) => String(c).trim()).filter(Boolean))
    : String(existing.available_colors);
  const showColor =
    req.body?.show_color !== undefined
      ? req.body.show_color
        ? 1
        : 0
      : existing.show_color !== undefined && existing.show_color !== null
        ? Number(existing.show_color)
        : 1;
  const showSize =
    req.body?.show_size !== undefined
      ? req.body.show_size
        ? 1
        : 0
      : existing.show_size !== undefined && existing.show_size !== null
        ? Number(existing.show_size)
        : 1;
  const placementCoordsJson =
    req.body?.placement_coords && typeof req.body.placement_coords === 'object' && !Array.isArray(req.body.placement_coords)
      ? JSON.stringify(req.body.placement_coords)
      : String(existing.placement_coords_json || '{}');
  const isCustomizable = req.body?.is_customizable !== undefined
    ? (req.body.is_customizable ? 1 : 0)
    : Number(existing.is_customizable);
  const isFeatured = req.body?.is_featured !== undefined
    ? (req.body.is_featured ? 1 : 0)
    : Number(existing.is_featured ?? 0);
  const featuredOrder = req.body?.featured_order !== undefined
    ? Math.max(1, Math.round(Number(req.body.featured_order)))
    : Number(existing.featured_order ?? 999);
  const promoBadge = req.body?.promo_badge !== undefined
    ? String(req.body.promo_badge).trim().slice(0, 28)
    : String(existing.promo_badge || '');
  const promoTone =
    req.body?.promo_tone === 'coral' || req.body?.promo_tone === 'teal' || req.body?.promo_tone === 'peach'
      ? req.body.promo_tone
      : String(existing.promo_tone || 'coral');

  db.prepare(`
    UPDATE products
    SET name = ?, category = ?, categories_json = ?, subcategory = ?, description = ?, price = ?, compare_at_price = ?, stock = ?, image_url = ?, images_json = ?, image_focal_points_json = ?, active = ?, fabric_or_material = ?, available_sizes = ?, available_colors = ?, show_color = ?, show_size = ?, placement_coords_json = ?, is_customizable = ?, is_featured = ?, featured_order = ?, promo_badge = ?, promo_tone = ?
    WHERE id = ?
  `).run(
    name,
    primaryCategory,
    categoriesJson,
    subcategory,
    description,
    price,
    compareAtPrice,
    stock,
    imageUrl,
    imagesJson,
    imageFocalPointsJson,
    active,
    fabric,
    sizesJson,
    colorsJson,
    showColor,
    showSize,
    placementCoordsJson,
    isCustomizable,
    isFeatured,
    featuredOrder,
    promoBadge,
    promoTone,
    id
  );

  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
  checkpointDb();
  res.json({ product: formatProductRow(updated) });
});

app.get('/api/frontpage-config', (_req, res) => {
  res.json({ config: getFrontpageConfig() });
});

app.put('/api/admin/frontpage-config', requireAdmin, (req, res) => {
  const {
    heroImageUrl,
    heroEyebrow,
    heroTitle,
    heroSubtitle,
    heroBadgeText,
    sectionTitle,
    sectionSubtitle,
    allTabMode,
    categoryTabs,
  } = req.body || {};
  const existing = getFrontpageConfig();
  const sanitized = {
    heroImageUrl: isValidImageUrl(heroImageUrl)
      ? heroImageUrl.trim()
      : existing.heroImageUrl || DEFAULT_HERO_IMAGE_URL,
    heroEyebrow:
      typeof heroEyebrow === 'string' && heroEyebrow.trim()
        ? heroEyebrow.trim().slice(0, 120)
        : DEFAULT_FRONTPAGE_CONFIG.heroEyebrow,
    heroTitle:
      typeof heroTitle === 'string' && heroTitle.trim()
        ? heroTitle.trim().slice(0, 160)
        : DEFAULT_FRONTPAGE_CONFIG.heroTitle,
    heroSubtitle:
      typeof heroSubtitle === 'string' && heroSubtitle.trim()
        ? heroSubtitle.trim().slice(0, 320)
        : DEFAULT_FRONTPAGE_CONFIG.heroSubtitle,
    heroBadgeText:
      typeof heroBadgeText === 'string' ? heroBadgeText.trim().slice(0, 140) : existing.heroBadgeText || '',
    sectionTitle:
      typeof sectionTitle === 'string' && sectionTitle.trim()
        ? sectionTitle.trim().slice(0, 80)
        : DEFAULT_FRONTPAGE_CONFIG.sectionTitle,
    sectionSubtitle:
      typeof sectionSubtitle === 'string' && sectionSubtitle.trim()
        ? sectionSubtitle.trim().slice(0, 180)
        : DEFAULT_FRONTPAGE_CONFIG.sectionSubtitle,
    allTabMode: allTabMode === 'featured_only' ? 'featured_only' : 'featured_first',
    categoryTabs: sanitizeCategoryTabs(categoryTabs ?? existing.categoryTabs),
  };

  db.prepare(
    "INSERT INTO customization_config (key, value_json) VALUES ('frontpage', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json"
  ).run(JSON.stringify(sanitized));

  checkpointDb();
  res.json({ config: sanitized });
});

app.put('/api/admin/frontpage-products', requireAdmin, (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items)) {
    res.status(400).json({ error: 'Items array is required.' });
    return;
  }

  const updateStmt = db.prepare(`
    UPDATE products
    SET is_featured = ?, featured_order = ?, promo_badge = ?, promo_tone = ?, compare_at_price = ?
    WHERE id = ?
  `);

  const tx = db.transaction(() => {
    for (const item of items) {
      if (!item || typeof item.id !== 'string') continue;
      const tone = item.promo_tone === 'teal' || item.promo_tone === 'peach' ? item.promo_tone : 'coral';
      const compareAt =
        item.compare_at_price !== undefined && item.compare_at_price !== null && Number(item.compare_at_price) > 0
          ? Math.round(Number(item.compare_at_price))
          : null;
      updateStmt.run(
        item.is_featured ? 1 : 0,
        Number.isFinite(Number(item.featured_order)) ? Math.max(1, Math.round(Number(item.featured_order))) : 999,
        typeof item.promo_badge === 'string' ? item.promo_badge.trim().slice(0, 28) : '',
        tone,
        compareAt,
        item.id
      );
    }
  });
  tx();

  const rows = db.prepare('SELECT * FROM products ORDER BY is_featured DESC, featured_order ASC, created_at DESC').all() as Record<
    string,
    unknown
  >[];
  checkpointDb();
  res.json({ products: rows.map(formatProductRow) });
});

app.get('/api/customization-config', (_req, res) => {
  res.json({ config: getCustomizationConfig() });
});

app.put('/api/admin/customization-config', requireAdmin, (req, res) => {
  const { techniques, placements, colors, fabrics, categories, subcategories, sizes } = req.body || {};
  if (!Array.isArray(techniques) || !Array.isArray(placements) || !Array.isArray(colors) || !Array.isArray(fabrics)) {
    res.status(400).json({ error: 'Invalid customization configuration payload.' });
    return;
  }

  const existing = getCustomizationConfig();

  const sanitizedCategories = Array.isArray(categories)
    ? categories
        .filter((cat) => cat && typeof cat.label === 'string' && cat.label.trim().length > 0)
        .map((cat) => {
          const cleanLabel = String(cat.label).trim().slice(0, 40);
          const rawSlug = typeof cat.slug === 'string' && cat.slug.trim() ? cat.slug.trim() : cleanLabel;
          const cleanSlug = rawSlug
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/(^-|-$)/g, '') || `cat-${Date.now()}`;
          return {
            slug: cleanSlug,
            label: cleanLabel,
            image_url: isValidImageUrl(cat.image_url)
              ? String(cat.image_url).trim()
              : '/src/assets/images/hero_kora_zari_1795444899389.jpg',
          };
        })
    : existing.categories;

  const sanitized = {
    techniques: techniques
      .filter((t) => t && typeof t.name === 'string' && t.name.trim())
      .map((t, idx) => ({
        id: String(t.id || `tech-${idx}-${Date.now()}`),
        name: String(t.name).trim().slice(0, 40),
        surcharge: Math.max(0, Math.round(Number(t.surcharge || 0))),
        description: String(t.description || '').trim().slice(0, 140),
        active: Boolean(t.active !== false),
      })),
    placements: placements.map((p) => String(p).trim().slice(0, 80)).filter(Boolean),
    colors: colors
      .filter((c) => c && typeof c.name === 'string' && c.name.trim().length > 0 && typeof c.hex === 'string')
      .map((c) => ({
        name: String(c.name).trim().slice(0, 40),
        hex: /^#[0-9a-fA-F]{6}$/.test(String(c.hex).trim()) ? String(c.hex).trim() : '#006D77',
      })),
    fabrics: fabrics.map((f) => String(f).trim().slice(0, 80)).filter(Boolean),
    categories: sanitizedCategories.length > 0 ? sanitizedCategories : existing.categories,
    subcategories: Array.isArray(subcategories)
      ? Array.from(new Set(subcategories.map((s) => String(s).trim().slice(0, 60)).filter(Boolean)))
      : existing.subcategories,
    sizes: Array.isArray(sizes)
      ? Array.from(new Set(sizes.map((s) => String(s).trim().slice(0, 40)).filter(Boolean)))
      : existing.sizes,
  };

  db.prepare(
    "INSERT INTO customization_config (key, value_json) VALUES ('global', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json"
  ).run(JSON.stringify(sanitized));

  // Keep frontpage categoryTabs in sync with new/renamed categories
  const fp = getFrontpageConfig();
  const syncedFp = { ...fp, categoryTabs: sanitizeCategoryTabs(fp.categoryTabs) };
  db.prepare(
    "INSERT INTO customization_config (key, value_json) VALUES ('frontpage', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json"
  ).run(JSON.stringify(syncedFp));

  checkpointDb();
  res.json({ config: sanitized });
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  checkpointDb();
  res.json({ ok: true });
});

app.post('/api/admin/city-rates', requireAdmin, (req, res) => {
  const { city, state, delivery_fee, free_above, eta_days } = req.body || {};
  if (!city || !state || !Number.isFinite(Number(delivery_fee))) {
    res.status(400).json({ error: 'City, state, and delivery fee are required.' });
    return;
  }
  const cleanCity = String(city).trim().slice(0, 60);
  const existing = db.prepare('SELECT id FROM city_rates WHERE LOWER(city) = LOWER(?)').get(cleanCity) as
    | { id: string }
    | undefined;

  if (existing) {
    db.prepare(
      'UPDATE city_rates SET state = ?, delivery_fee = ?, free_above = ?, eta_days = ?, active = 1 WHERE id = ?'
    ).run(
      String(state).trim().slice(0, 60),
      Math.max(0, Math.round(Number(delivery_fee))),
      Math.max(0, Math.round(Number(free_above || 5999))),
      String(eta_days || '3–5 days').trim().slice(0, 32),
      existing.id
    );
    checkpointDb();
    res.json({ id: existing.id });
    return;
  }

  const id = `city-${crypto.randomBytes(5).toString('hex')}`;
  db.prepare(
    'INSERT INTO city_rates (id, city, state, delivery_fee, free_above, eta_days, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  ).run(
    id,
    cleanCity,
    String(state).trim().slice(0, 60),
    Math.max(0, Math.round(Number(delivery_fee))),
    Math.max(0, Math.round(Number(free_above || 5999))),
    String(eta_days || '3–5 days').trim().slice(0, 32)
  );
  checkpointDb();
  res.status(201).json({ id });
});

app.patch('/api/admin/city-rates/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM city_rates WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'City rate not found.' });
    return;
  }
  const deliveryFee =
    req.body?.delivery_fee !== undefined ? Math.max(0, Math.round(Number(req.body.delivery_fee))) : Number(existing.delivery_fee);
  const freeAbove =
    req.body?.free_above !== undefined ? Math.max(0, Math.round(Number(req.body.free_above))) : Number(existing.free_above);
  const etaDays = req.body?.eta_days ? String(req.body.eta_days).trim().slice(0, 32) : String(existing.eta_days);

  db.prepare('UPDATE city_rates SET delivery_fee = ?, free_above = ?, eta_days = ? WHERE id = ?').run(
    deliveryFee,
    freeAbove,
    etaDays,
    id
  );
  checkpointDb();
  res.json({ ok: true });
});

app.delete('/api/admin/city-rates/:id', requireAdmin, (req, res) => {
  if (req.params.id === 'city-standard') {
    res.status(400).json({ error: 'Default nationwide fallback rate cannot be deleted.' });
    return;
  }
  db.prepare('DELETE FROM city_rates WHERE id = ?').run(req.params.id);
  checkpointDb();
  res.json({ ok: true });
});

app.get('/api/admin/emails', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        n.id,
        n.order_id,
        COALESCE(NULLIF(n.recipient_phone, ''), o.customer_phone, '') AS recipient_phone,
        n.subject,
        n.body_preview,
        n.status_trigger,
        n.delivery_state,
        n.created_at
      FROM email_notifications n
      LEFT JOIN orders o ON o.id = n.order_id
      ORDER BY n.created_at DESC
      LIMIT 100
    `)
    .all();
  res.json({ emails: rows });
});

// Flush SQLite WAL cleanly on process exit
function shutdownGracefully() {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();
  } catch {
    // Ignore close errors
  }
  process.exit(0);
}
process.on('SIGINT', shutdownGracefully);
process.on('SIGTERM', shutdownGracefully);

// Vite dev middleware or production static serving
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Vastrotam server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
