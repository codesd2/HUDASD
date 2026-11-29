import { LogOut, MapPin, Plus, Star, Trash2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, formatINR, setCustomerToken } from '../lib/api';
import { CityRate, OrderRecord, SavedAddress, UserProfile } from '../types';
import { AddressFormWithGPS } from './AddressFormWithGPS';

interface ProfileViewProps {
  user: UserProfile | null;
  onUserChange: (user: UserProfile | null) => void;
  addresses: SavedAddress[];
  onRefreshAddresses: () => Promise<void>;
  orders: OrderRecord[];
  onRefreshOrders: () => Promise<void>;
  cityRates: CityRate[];
  onTrackOrder: (orderId: string) => void;
}

export function ProfileView({
  user,
  onUserChange,
  addresses,
  onRefreshAddresses,
  orders,
  onRefreshOrders,
  cityRates,
  onTrackOrder,
}: ProfileViewProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res =
        authMode === 'register'
          ? await api.register({ name, email, phone, password })
          : await api.login({ email, password });
      setCustomerToken(res.token);
      onUserChange(res.user);
      await Promise.all([onRefreshAddresses(), onRefreshOrders()]);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = () => {
    setCustomerToken(null);
    onUserChange(null);
    onRefreshAddresses();
    onRefreshOrders();
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#006D77]">Customer Profile · Saved Addresses &amp; Orders</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
            {user ? `Welcome, ${user.name}` : 'Your Profile & Address Book'}
          </h1>
        </div>
        {user && (
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border border-[#D2E4E8] bg-white text-xs font-semibold text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer self-start"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      {/* Customer Account Section */}
      {!user ? (
        <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div className="max-w-md space-y-2">
              <h2 className="text-lg font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
                Sign in or create a customer profile
              </h2>
              <p className="text-sm text-[#466369] leading-relaxed">
                Save multiple delivery addresses with one-tap GPS coordinates and sync your complete order history
                across visits. You can also save addresses directly in this session below.
              </p>
              <div className="pt-2 inline-flex p-1 bg-[#EDF6F9] rounded-lg border border-[#D2E4E8]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError('');
                  }}
                  className={`px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    authMode === 'login' ? 'bg-white text-[#006D77] shadow-xs' : 'text-[#466369]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError('');
                  }}
                  className={`px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    authMode === 'register' ? 'bg-white text-[#006D77] shadow-xs' : 'text-[#466369]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            </div>

            <form onSubmit={handleAuthSubmit} className="flex-1 max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-3">
              {authMode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#0F292E] mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Priya Nair"
                      className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0F292E] mb-1">Phone Number</label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-medium text-[#0F292E] mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F292E] mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>

              {authError && (
                <p role="alert" className="sm:col-span-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {authError}
                </p>
              )}

              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={authLoading}
                  className="px-5 py-2.5 min-h-[42px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] disabled:opacity-60 cursor-pointer"
                >
                  {authLoading
                    ? 'Please wait...'
                    : authMode === 'register'
                      ? 'Create Customer Profile'
                      : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        </section>
      ) : (
        <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#0F292E]">{user.name}</p>
            <p className="text-xs text-[#466369]">
              {user.email} {user.phone ? `· ${user.phone}` : ''}
            </p>
          </div>
          <p className="text-xs font-mono tabular-nums text-[#006D77]">
            {addresses.length} saved addresses · {orders.length} orders
          </p>
        </section>
      )}

      {/* Multiple Saved Addresses with GPS */}
      <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
              Saved Delivery Addresses
            </h2>
            <p className="text-xs text-[#466369]">
              Add multiple addresses or capture your exact doorstep coordinates via GPS.
            </p>
          </div>

          {!showAddForm && (
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#006D77] text-white text-xs sm:text-sm font-semibold hover:bg-[#00575F] cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Address / GPS</span>
            </button>
          )}
        </div>

        {showAddForm && (
          <div className="p-4 sm:p-5 rounded-xl bg-[#F7FBFC] border border-[#D2E4E8]">
            <AddressFormWithGPS
              cityRates={cityRates}
              defaultName={user?.name || ''}
              defaultPhone={user?.phone || ''}
              onSave={async (payload) => {
                await api.addAddress(payload);
                await onRefreshAddresses();
                setShowAddForm(false);
              }}
              onCancel={() => setShowAddForm(false)}
            />
          </div>
        )}

        {addresses.length === 0 && !showAddForm ? (
          <div className="p-8 rounded-xl bg-[#EDF6F9] text-center space-y-3">
            <p className="text-sm font-medium text-[#0F292E]">No saved addresses yet</p>
            <p className="text-xs text-[#466369]">
              Save Home, Office, or Studio addresses with one-tap GPS location for faster checkout.
            </p>
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="px-4 py-2.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
            >
              Add Your First Address
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {addresses.map((addr) => (
              <div
                key={addr.id}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  addr.is_default ? 'bg-[#EDF6F9] border-[#006D77]' : 'bg-white border-[#D2E4E8]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#006D77]">
                      {addr.label} {addr.is_default ? '· Default' : ''}
                    </span>
                    {addr.lat !== null && addr.lng !== null && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#466369]">
                        <MapPin className="w-3 h-3 text-[#006D77]" aria-hidden="true" />
                        {addr.lat.toFixed(3)}, {addr.lng.toFixed(3)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#0F292E]">{addr.full_name}</p>
                  <p className="mt-0.5 text-xs text-[#466369] leading-relaxed">
                    {addr.street}, {addr.city}, {addr.state} — {addr.postal_code}
                  </p>
                  <p className="mt-1 text-xs font-mono tabular-nums text-[#466369]">{addr.phone}</p>
                </div>

                <div className="pt-2 border-t border-[#D2E4E8]/70 flex items-center justify-between gap-2">
                  {!addr.is_default ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.setDefaultAddress(addr.id);
                        await onRefreshAddresses();
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#006D77] hover:underline cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Set as Default</span>
                    </button>
                  ) : (
                    <span className="text-xs text-[#006D77] font-medium">Primary checkout address</span>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteAddress(addr.id);
                      await onRefreshAddresses();
                    }}
                    aria-label={`Delete ${addr.label} address`}
                    className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Order History */}
      <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
            Your Order History
          </h2>
          <p className="text-xs text-[#466369]">
            Inspect payment breakdowns and open real-time tracking for any order.
          </p>
        </div>

        {orders.length === 0 ? (
          <p className="text-sm text-[#466369] py-4">
            Orders placed in this account or browser session will appear here. You can also track any Order ID
            directly from the Track Order tab.
          </p>
        ) : (
          <div className="space-y-3">
            {orders.map((ord) => (
              <div
                key={ord.id}
                className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#006D77]">{ord.id}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#0F292E]">{ord.status}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#466369]">{ord.city}</span>
                  </div>
                  <p className="text-sm font-medium text-[#0F292E]">
                    {ord.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                  </p>
                  <p className="text-xs text-[#466369] font-mono tabular-nums">
                    Total {formatINR(ord.total_amount)} · Paid {formatINR(ord.advance_paid)} · COD{' '}
                    {formatINR(ord.cod_balance)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onTrackOrder(ord.id)}
                  className="px-4 py-2.5 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer whitespace-nowrap self-start sm:self-center"
                >
                  Track Live
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
