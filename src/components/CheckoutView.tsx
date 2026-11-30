import { ArrowLeft, Check, Copy, MapPin, Plus, QrCode, ShieldCheck } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { api, formatINR } from '../lib/api';
import { getImageFocalStyle } from '../lib/imageFocal';
import { CartItem, CityRate, OrderRecord, PaymentMethod, SavedAddress, UserProfile } from '../types';
import { AddressFormWithGPS } from './AddressFormWithGPS';

interface CheckoutViewProps {
  cart: CartItem[];
  cityRates: CityRate[];
  addresses: SavedAddress[];
  user: UserProfile | null;
  onRefreshAddresses: () => Promise<void>;
  onOrderCreated: (order: OrderRecord) => void;
  onBackToStore: () => void;
}

export function CheckoutView({
  cart,
  cityRates,
  addresses,
  user,
  onRefreshAddresses,
  onOrderCreated,
  onBackToStore,
}: CheckoutViewProps) {
  const [customerName, setCustomerName] = useState(user?.name || '');
  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [customerPhone, setCustomerPhone] = useState(user?.phone || '');
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    addresses.find((a) => a.is_default)?.id || addresses[0]?.id || ''
  );
  const [showAddAddress, setShowAddAddress] = useState(addresses.length === 0);

  // Manual quick-city override if user has not saved an address yet
  const [selectedCityManual, setSelectedCityManual] = useState(cityRates[0]?.city || 'Mumbai');

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi_full');
  const [upiRef, setUpiRef] = useState('');
  const [qrData, setQrData] = useState<{
    qrDataUrl: string;
    upiUri: string;
    merchantVpa: string;
    amount: number;
  } | null>(null);
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user) {
      if (!customerName) setCustomerName(user.name);
      if (!customerEmail) setCustomerEmail(user.email);
      if (!customerPhone) setCustomerPhone(user.phone);
    }
  }, [user]);

  useEffect(() => {
    if (addresses.length > 0 && !addresses.some((a) => a.id === selectedAddressId)) {
      const def = addresses.find((a) => a.is_default) || addresses[0];
      setSelectedAddressId(def.id);
      setShowAddAddress(false);
    }
  }, [addresses, selectedAddressId]);

  const activeAddress = addresses.find((a) => a.id === selectedAddressId) || null;
  const activeCityName = activeAddress?.city || selectedCityManual;

  const subtotal = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const surcharge = item.customization?.surcharge || 0;
        return sum + (item.product.price + surcharge) * item.quantity;
      }, 0),
    [cart]
  );

  const matchedRate = useMemo(() => {
    const clean = activeCityName.trim().toLowerCase();
    return (
      cityRates.find((r) => r.city.toLowerCase() === clean) ||
      cityRates.find((r) => r.city.toLowerCase().includes('standard')) || {
        id: 'city-standard',
        city: 'Standard Nationwide',
        state: 'All India',
        delivery_fee: 99,
        free_above: 7999,
        eta_days: '5–7 days',
        active: true,
      }
    );
  }, [activeCityName, cityRates]);

  const deliveryFee = subtotal >= matchedRate.free_above ? 0 : matchedRate.delivery_fee;
  const totalAmount = subtotal + deliveryFee;
  const dueNow = paymentMethod === 'upi_full' ? totalAmount : Math.round(totalAmount * 0.25);
  const codBalance = totalAmount - dueNow;

  useEffect(() => {
    if (dueNow <= 0) return;
    let cancelled = false;
    api
      .generateUpiQr(
        dueNow,
        paymentMethod === 'upi_full' ? 'Vastrotam Full Payment' : 'Vastrotam 25% Advance'
      )
      .then((res) => {
        if (!cancelled) setQrData(res);
      })
      .catch(() => {
        // Ignore transient QR errors
      });
    return () => {
      cancelled = true;
    };
  }, [dueNow, paymentMethod]);

  const handleCopyVpa = () => {
    if (!qrData?.merchantVpa) return;
    navigator.clipboard?.writeText(qrData.merchantVpa);
    setCopiedVpa(true);
    window.setTimeout(() => setCopiedVpa(false), 1800);
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!activeAddress) {
      setError('Please add or select a delivery address first.');
      return;
    }
    if (!customerName.trim() || !customerEmail.trim() || !customerPhone.trim()) {
      setError('Please enter your name, email (for automated updates), and phone number.');
      return;
    }
    if (upiRef.trim().length < 4) {
      setError('Please enter the UPI Reference / UTR ID after scanning the QR code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createOrder({
        customer_name: customerName.trim(),
        customer_email: customerEmail.trim(),
        customer_phone: customerPhone.trim(),
        shipping_address: activeAddress,
        items: cart.map((item) => ({
          product_id: item.product.id,
          quantity: item.quantity,
          size: item.size,
          color: item.color,
          customization: item.customization,
        })),
        payment_method: paymentMethod,
        upi_ref: upiRef.trim(),
      });
      onOrderCreated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14 text-center">
        <div className="bg-white rounded-2xl border border-[#D2E4E8] p-10">
          <h2 className="text-2xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
            Your shopping bag is empty
          </h2>
          <p className="mt-2 text-sm text-[#466369]">
            Add items from our Sarees, Customization, or Jewellery collections to proceed.
          </p>
          <button
            type="button"
            onClick={onBackToStore}
            className="mt-6 px-5 py-3 rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] cursor-pointer"
          >
            Browse Catalog
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <button
        type="button"
        onClick={onBackToStore}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#006D77] hover:underline mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Continue Shopping</span>
      </button>

      <h1 className="text-2xl sm:text-3xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
        Checkout &amp; UPI / COD Payment
      </h1>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 7 Columns: Contact, Saved Addresses with GPS, Payment Mode */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Customer Contact for Automated Email & Push Updates */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F292E]">1. Contact for Automated Order Emails</h2>
              <p className="text-xs text-[#466369]">
                Status updates and tracking alerts are automatically sent to this email address.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F292E] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your name"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F292E] mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F292E] mb-1">Mobile Phone</label>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>
            </div>
          </section>

          {/* 2. Delivery Address & City-Based Delivery Rate */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#0F292E]">2. Delivery Address &amp; City Rate</h2>
                <p className="text-xs text-[#466369]">
                  Select a saved address or pin your current GPS location to compute city delivery rates.
                </p>
              </div>
              {addresses.length > 0 && !showAddAddress && (
                <button
                  type="button"
                  onClick={() => setShowAddAddress(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#EDF6F9] text-[#006D77] text-xs font-semibold hover:bg-[#dfeff4] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Address / GPS</span>
                </button>
              )}
            </div>

            {addresses.length > 0 && !showAddAddress && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {addresses.map((addr) => {
                  const selected = addr.id === selectedAddressId;
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => setSelectedAddressId(addr.id)}
                      className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#EDF6F9] border-[#006D77]'
                          : 'bg-white border-[#D2E4E8] hover:bg-[#EDF6F9]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#006D77]">{addr.label}</span>
                        {selected && <Check className="w-4 h-4 text-[#006D77]" aria-hidden="true" />}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-[#0F292E]">{addr.full_name}</p>
                      <p className="mt-0.5 text-xs text-[#466369] leading-relaxed">
                        {addr.street}, {addr.city}, {addr.state} — {addr.postal_code}
                      </p>
                      <p className="mt-1 text-xs text-[#466369] font-mono tabular-nums">{addr.phone}</p>
                      {addr.lat !== null && addr.lng !== null && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#006D77]">
                          <MapPin className="w-3 h-3" aria-hidden="true" />
                          <span>GPS Verified</span>
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {showAddAddress && (
              <div className="pt-2">
                <AddressFormWithGPS
                  cityRates={cityRates}
                  defaultName={customerName}
                  defaultPhone={customerPhone}
                  onSave={async (newAddr) => {
                    const res = await api.addAddress(newAddr);
                    await onRefreshAddresses();
                    setSelectedAddressId(res.id);
                    setSelectedCityManual(newAddr.city);
                    if (!customerName) setCustomerName(newAddr.full_name);
                    if (!customerPhone) setCustomerPhone(newAddr.phone);
                    setShowAddAddress(false);
                  }}
                  onCancel={addresses.length > 0 ? () => setShowAddAddress(false) : undefined}
                  submitLabel="Save & Deliver Here"
                />
              </div>
            )}
          </section>

          {/* 3. Payment Method: UPI QR Full vs Advance Payment + Cash on Delivery */}
          <form onSubmit={handlePlaceOrder} className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#0F292E]">3. UPI QR &amp; Cash on Delivery Options</h2>
              <p className="text-xs text-[#466369]">
                Pay 100% now via UPI QR or pay 25% advance via UPI QR and the remaining 75% via Cash on Delivery.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('upi_full')}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  paymentMethod === 'upi_full'
                    ? 'bg-[#EDF6F9] border-[#006D77]'
                    : 'bg-white border-[#D2E4E8] hover:bg-[#EDF6F9]/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#0F292E]">UPI QR Full Payment</span>
                  <QrCode className="w-4 h-4 text-[#006D77]" aria-hidden="true" />
                </div>
                <p className="mt-1 text-xs text-[#466369]">
                  Scan and settle {formatINR(totalAmount)} via GPay, PhonePe, Paytm, or BHIM.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('advance_cod')}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  paymentMethod === 'advance_cod'
                    ? 'bg-[#FFDDD2]/45 border-[#E29578]'
                    : 'bg-white border-[#D2E4E8] hover:bg-[#EDF6F9]/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#0F292E]">25% Advance + Cash on Delivery</span>
                  <ShieldCheck className="w-4 h-4 text-[#006D77]" aria-hidden="true" />
                </div>
                <p className="mt-1 text-xs text-[#466369]">
                  Pay {formatINR(Math.round(totalAmount * 0.25))} advance via UPI QR now ·{' '}
                  {formatINR(totalAmount - Math.round(totalAmount * 0.25))} COD on delivery.
                </p>
              </button>
            </div>

            {/* Scannable UPI QR Box */}
            <div className="p-4 sm:p-5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex flex-col sm:flex-row items-center gap-5">
              <div className="bg-white p-2.5 rounded-xl border border-[#D2E4E8] shrink-0">
                {qrData?.qrDataUrl ? (
                  <img
                    src={qrData.qrDataUrl}
                    alt={`UPI QR code for ${formatINR(dueNow)}`}
                    className="w-44 h-44 object-contain"
                  />
                ) : (
                  <div className="w-44 h-44 flex items-center justify-center text-xs text-[#466369]">
                    Generating QR...
                  </div>
                )}
              </div>

              <div className="flex-1 w-full space-y-3">
                <div>
                  <p className="text-xs font-medium text-[#466369]">
                    {paymentMethod === 'upi_full' ? 'Total Due via UPI' : '25% Advance Due Now via UPI'}
                  </p>
                  <p className="text-2xl font-semibold text-[#006D77] font-mono tabular-nums">
                    {formatINR(dueNow)}
                  </p>
                  {codBalance > 0 && (
                    <p className="text-xs text-[#0F292E] mt-0.5">
                      Remaining <strong>{formatINR(codBalance)}</strong> payable by Cash on Delivery
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono bg-white px-2.5 py-1.5 rounded-lg border border-[#D2E4E8] text-[#0F292E]">
                    {qrData?.merchantVpa || 'vastrotam@upi'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyVpa}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs font-medium text-[#006D77] hover:bg-[#FFDDD2]/40 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{copiedVpa ? 'Copied' : 'Copy UPI ID'}</span>
                  </button>
                  {qrData?.upiUri && (
                    <a
                      href={qrData.upiUri}
                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-medium hover:bg-[#00575F]"
                    >
                      Open UPI App
                    </a>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F292E] mb-1">
                    UPI Transaction Reference / UTR Number
                  </label>
                  <input
                    type="text"
                    required
                    value={upiRef}
                    onChange={(e) => setUpiRef(e.target.value)}
                    placeholder="Enter 12-digit UTR or demo ref e.g. UPI40291822"
                    className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 px-6 min-h-[48px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting
                ? 'Confirming Order...'
                : paymentMethod === 'upi_full'
                  ? `Confirm Order · Paid ${formatINR(dueNow)} via UPI`
                  : `Confirm Order · Paid ${formatINR(dueNow)} Advance (${formatINR(codBalance)} COD)`}
            </button>
          </form>
        </div>

        {/* Right 5 Columns: Order Summary & City Delivery Breakdown */}
        <aside className="lg:col-span-5 bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4 lg:sticky lg:top-24">
          <h2 className="text-lg font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
            Order Summary
          </h2>

          <div className="divide-y divide-[#EDF6F9] max-h-80 overflow-y-auto pr-1">
            {cart.map((item) => {
              const unitPrice = item.product.price + (item.customization?.surcharge || 0);
              return (
                <div key={item.cartItemId} className="py-3 flex gap-3">
                  <div className="w-14 h-14 rounded-lg overflow-hidden border border-[#D2E4E8] shrink-0">
                    <img
                      src={item.product.image_url}
                      alt={item.product.name}
                      referrerPolicy="no-referrer"
                      style={getImageFocalStyle(item.product.image_focal_point)}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[#0F292E] truncate">{item.product.name}</p>
                    <p className="text-xs text-[#466369]">
                      {[`Qty ${item.quantity}`, item.size, item.color].filter(Boolean).join(' · ')}
                    </p>
                    {item.customization && (
                      <p className="text-[11px] text-[#006D77] truncate">
                        {item.customization.technique} · {item.customization.placement}
                      </p>
                    )}
                  </div>
                  <p className="text-sm font-mono tabular-nums font-semibold text-[#0F292E]">
                    {formatINR(unitPrice * item.quantity)}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-[#D2E4E8] space-y-2.5 text-sm">
            <div className="flex items-center justify-between text-[#466369]">
              <span>Items Subtotal</span>
              <span className="font-mono tabular-nums text-[#0F292E]">{formatINR(subtotal)}</span>
            </div>

            <div className="flex items-center justify-between text-[#466369]">
              <span>
                Delivery ({matchedRate.city} · {matchedRate.eta_days})
              </span>
              <span className="font-mono tabular-nums text-[#0F292E]">
                {deliveryFee === 0 ? 'Free' : formatINR(deliveryFee)}
              </span>
            </div>

            {deliveryFee > 0 && (
              <p className="text-xs text-[#006D77] bg-[#EDF6F9] px-3 py-2 rounded-lg">
                Add {formatINR(matchedRate.free_above - subtotal)} more for free shipping to {matchedRate.city}.
              </p>
            )}

            <div className="pt-3 border-t border-[#D2E4E8] flex items-center justify-between">
              <span className="text-base font-semibold text-[#0F292E]">Order Total</span>
              <span className="text-xl font-semibold text-[#006D77] font-mono tabular-nums">
                {formatINR(totalAmount)}
              </span>
            </div>

            <div className="pt-2 space-y-1 text-xs text-[#466369]">
              <div className="flex justify-between">
                <span>Pay Now via UPI QR</span>
                <span className="font-mono tabular-nums font-semibold text-[#0F292E]">{formatINR(dueNow)}</span>
              </div>
              <div className="flex justify-between">
                <span>Pay on Delivery (COD)</span>
                <span className="font-mono tabular-nums font-semibold text-[#0F292E]">{formatINR(codBalance)}</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
