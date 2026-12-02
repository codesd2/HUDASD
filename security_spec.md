# Vastrotam Firestore Security Specification

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every undefined collection or subcollection path is denied for all reads and writes.
2. **Admin-Only Configuration & Catalog Writes**: Only verified admins (`itssanjaydutta@gmail.com` with `email_verified == true`, or UIDs registered in `/admins/{uid}` by an admin) may create, update, or delete `/customization_settings/global`, `/frontpage_settings/frontpage`, `/products/{productId}`, `/city_rates/{rateId}`, `/orders/{orderId}`, `/whatsapp_logs/{logId}`, and `/admins/{uid}`.
3. **PII Isolation**: `/orders` and `/whatsapp_logs` contain customer names, phone numbers, and shipping addresses; both `get` and `list` are strictly restricted to verified admins (`isAdmin()`). Unauthenticated users and regular signed-in non-admin users receive `PERMISSION_DENIED`.
4. **Public Non-PII Storefront Catalog**: Storefront visitors can `get` `/customization_settings/global` and `/frontpage_settings/frontpage`, and can `get`/`list` `/products` and `/city_rates` ONLY where `active == true` (admin can read inactive items too).
5. **Path Variable Hardening & Resource Bounds**: All document IDs (`docId`, `productId`, `rateId`, `orderId`, `logId`, `uid`) must match `^[a-zA-Z0-9_-]+$` and be `<= 128` chars. Every string field and array field enforces strict `.size()` bounds.
6. **Temporal & Immutable Integrity**: `updatedAt` and `createdAt` server-timestamp fields must equal `request.time` on writes; `createdAt` on products is immutable across updates.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Config Overwrite**: `setDoc('/customization_settings/global', {...})` with `request.auth == null`.
2. **Non-Admin Product Creation**: Signed-in non-admin user attempts `setDoc('/products/prod-evil', {...})`.
3. **Unverified Admin Email Spoof**: Signed-in user with `email: 'itssanjaydutta@gmail.com'` and `email_verified: false` attempts write to `/customization_settings/global`.
4. **Shadow Field Injection on Customization Settings**: Admin sends `updateDoc('/customization_settings/global', { isAdminOverride: true, ... })` with an unlisted key.
5. **Public PII Scrape on Orders**: Unauthenticated or non-admin user runs `getDocs(collection(db, 'orders'))`.
6. **Public PII Scrape on WhatsApp Logs**: Unauthenticated or non-admin user runs `getDocs(collection(db, 'whatsapp_logs'))`.
7. **Self-Assigned Admin Escalation**: Non-admin user writes `{ uid: auth.uid, email: 'attacker@example.com', role: 'admin' }` to `/admins/${auth.uid}`.
8. **ID Poisoning / Oversized Document ID**: Writing `/products/${'a'.repeat(300)}` or `/products/bad$id`.
9. **Denial-of-Wallet Unbounded Array**: Writing `placements` or `images` array exceeding max size limit (e.g. 500 elements) to `/customization_settings/global` or `/products/prod-1`.
10. **Client-Forged Timestamp**: Writing `updatedAt: new Date(0)` instead of `serverTimestamp()` (`request.time`) on `/products/prod-1`.
11. **Negative Price / Stock Poisoning**: Writing `price: -500` or `stock: -10` on `/products/prod-1`.
12. **Blanket Inactive Product Listing by Guest**: Guest user runs `getDocs(collection(db, 'products'))` without `where('active', '==', true)` filter.
