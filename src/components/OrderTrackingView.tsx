import { Bell, CheckCircle2, MessageCircle, Package, Phone, Search, Truck } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { api, formatINR } from '../lib/api';
import { requestBrowserPushPermission } from '../lib/wsClient';
import { EmailNotificationLog, OrderRecord, OrderStatus } from '../types';

interface OrderTrackingViewProps {
  initialOrderId?: string;
  liveOrderUpdate: OrderRecord | null;
  liveEmailLog: EmailNotificationLog | null;
  wsConnected: boolean;
  onOpenProfile?: () => void;
}

const STAGES: OrderStatus[] = [
  'Order Placed',
  'Crafting & Quality Check',
  'Packed & Dispatched',
  'Out for Delivery',
  'Delivered',
];

export function OrderTrackingView({
  initialOrderId,
  liveOrderUpdate,
  liveEmailLog,
  wsConnected,
  onOpenProfile,
}: OrderTrackingViewProps) {
  const [queryId, setQueryId] = useState(initialOrderId || 'KZ-1042');
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [matchedOrders, setMatchedOrders] = useState<OrderRecord[]>([]);
  const [notifications, setNotifications] = useState<EmailNotificationLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pushState, setPushState] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const loadOrder = async (queryToFetch: string) => {
    const clean = queryToFetch.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.trackOrder(clean);
      setOrder(res.order);
      setMatchedOrders(res.matchedOrders && res.matchedOrders.length > 0 ? res.matchedOrders : [res.order]);
      setNotifications(res.emailNotifications);
    } catch (err) {
      setOrder(null);
      setMatchedOrders([]);
      setNotifications([]);
      setError(err instanceof Error ? err.message : 'Order not found.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrder(initialOrderId || 'KZ-1042');
  }, [initialOrderId]);

  // Apply live WebSocket updates immediately when matching tracked order
  useEffect(() => {
    if (liveOrderUpdate && order && liveOrderUpdate.id === order.id) {
      setOrder(liveOrderUpdate);
      setMatchedOrders((prev) => prev.map((o) => (o.id === liveOrderUpdate.id ? liveOrderUpdate : o)));
      if (liveEmailLog && liveEmailLog.order_id === order.id) {
        setNotifications((prev) =>
          prev.some((e) => e.id === liveEmailLog.id) ? prev : [liveEmailLog, ...prev]
        );
      }
    }
  }, [liveOrderUpdate, liveEmailLog, order?.id]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    loadOrder(queryId);
  };

  const handleEnablePush = async () => {
    const perm = await requestBrowserPushPermission();
    setPushState(perm);
  };

  const currentStageIndex = order ? STAGES.indexOf(order.status) : -1;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#006D77]">
            WhatsApp &amp; Live Order Tracking · {wsConnected ? 'Live stream active' : 'Reconnecting stream...'}
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
            Track Order via WhatsApp Number or Order ID
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border border-[#D2E4E8] bg-white text-xs font-semibold text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5 text-[#006D77]" aria-hidden="true" />
              <span>Sign In with Phone</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleEnablePush}
            className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              pushState === 'granted'
                ? 'bg-[#EDF6F9] text-[#006D77] border border-[#83C5BE]'
                : 'bg-[#006D77] text-white hover:bg-[#00575F]'
            }`}
          >
            <Bell className="w-4 h-4" aria-hidden="true" />
            <span>
              {pushState === 'granted'
                ? 'Push Notifications Active'
                : pushState === 'denied'
                  ? 'Push Blocked in Browser'
                  : 'Enable Instant Push Alerts'}
            </span>
          </button>
        </div>
      </div>

      {/* Search Form (Order ID or WhatsApp Number) */}
      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-[#D2E4E8] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#466369] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={queryId}
              onChange={(e) => setQueryId(e.target.value)}
              placeholder="Enter WhatsApp Number (e.g. +91 98112 77390) or Order ID (e.g. KZ-1042)"
              aria-label="WhatsApp Number or Order ID"
              className="w-full pl-10 pr-4 py-2.5 min-h-[44px] rounded-lg border border-[#D2E4E8] text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2.5 min-h-[44px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] cursor-pointer whitespace-nowrap"
          >
            {loading ? 'Searching...' : 'Track Order'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#466369]">
          <span>Quick lookup:</span>
          {['+91 98112 77390', '+91 98201 44120', 'KZ-1041', 'KZ-1042', 'KZ-1043', 'KZ-1044'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setQueryId(sample);
                loadOrder(sample);
              }}
              className="font-mono text-[#006D77] hover:underline cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>

        {matchedOrders.length > 1 && (
          <div className="pt-2 border-t border-[#EDF6F9] flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#0F292E]">
              {matchedOrders.length} orders found for this WhatsApp number:
            </span>
            {matchedOrders.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => loadOrder(m.id)}
                className={`px-3 py-1 rounded-lg text-xs font-mono font-semibold border cursor-pointer ${
                  order?.id === m.id
                    ? 'bg-[#006D77] text-white border-[#006D77]'
                    : 'bg-[#EDF6F9] text-[#006D77] border-[#D2E4E8] hover:border-[#006D77]'
                }`}
              >
                {m.id} · {m.status}
              </button>
            ))}
          </div>
        )}
      </form>

      {error && (
        <div role="alert" className="bg-white rounded-xl border border-red-200 p-6 text-sm text-red-700">
          {error}
        </div>
      )}

      {order && (
        <div className="space-y-6">
          {/* Status Progress Card */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EDF6F9]">
              <div>
                <p className="text-xs font-mono text-[#466369]">
                  Order {order.id} · WhatsApp {order.customer_phone} · Placed{' '}
                  {new Date(order.created_at).toLocaleDateString('en-IN')}
                </p>
                <h2 className="mt-0.5 text-xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
                  {order.status}
                </h2>
              </div>
              <div className="text-left sm:text-right text-xs text-[#466369] font-mono tabular-nums">
                <p>Destination: {order.city}</p>
                <p className="text-sm font-semibold text-[#006D77] mt-0.5">
                  Total {formatINR(order.total_amount)}
                </p>
              </div>
            </div>

            {order.status === 'Cancelled' ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                This order was cancelled. Any advance paid is eligible for refund to the original UPI account.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                {STAGES.map((stage, idx) => {
                  const completed = idx <= currentStageIndex;
                  const isCurrent = idx === currentStageIndex;
                  return (
                    <div
                      key={stage}
                      className={`p-3.5 rounded-xl border transition-colors ${
                        isCurrent
                          ? 'bg-[#EDF6F9] border-[#006D77]'
                          : completed
                            ? 'bg-white border-[#83C5BE]'
                            : 'bg-[#F8FBFC] border-[#E4EFF2] opacity-65'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono tabular-nums font-semibold text-[#006D77]">
                          0{idx + 1}
                        </span>
                        {completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[#006D77]" aria-hidden="true" />
                        ) : idx === 3 ? (
                          <Truck className="w-4 h-4 text-[#6B858B]" aria-hidden="true" />
                        ) : (
                          <Package className="w-4 h-4 text-[#6B858B]" aria-hidden="true" />
                        )}
                      </div>
                      <p className="mt-2 text-xs font-semibold text-[#0F292E] leading-snug">{stage}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Detailed Event Timeline */}
            <div className="pt-2 space-y-3">
              <h3 className="text-xs font-semibold text-[#466369]">Live Status Activity</h3>
              <div className="space-y-2.5">
                {[...order.status_history].reverse().map((entry, idx) => (
                  <div
                    key={`${entry.status}-${idx}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm py-2 border-b border-[#EDF6F9] last:border-0"
                  >
                    <div>
                      <span className="font-semibold text-[#0F292E]">{entry.status}</span>
                      <span className="text-[#466369]"> — {entry.note}</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#466369] shrink-0">
                      {new Date(entry.timestamp).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Items, Payment Split & WhatsApp Status Updates */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-[#0F292E]">Items &amp; Payment Breakdown</h3>
              <div className="divide-y divide-[#EDF6F9]">
                {order.items.map((item, idx) => (
                  <div key={`${item.product_id}-${idx}`} className="py-3 flex gap-3.5">
                    <img
                      src={item.image_url}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-lg object-cover border border-[#D2E4E8] shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-[#0F292E]">{item.name}</p>
                      <p className="text-xs text-[#466369]">
                        {[`Qty ${item.quantity}`, item.size, item.color].filter(Boolean).join(' · ')}
                      </p>
                      {item.customization && (
                        <p className="text-xs text-[#006D77] mt-0.5">
                          {item.customization.technique || (item.customization.kind === 'embroidery' ? 'Embroidery' : 'DTG')} ·{' '}
                          {item.customization.placement}
                          {item.customization.finishColorName || item.customization.threadColorName
                            ? ` · ${item.customization.finishColorName || item.customization.threadColorName}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <p className="text-sm font-mono tabular-nums font-semibold text-[#0F292E]">
                      {formatINR(item.unit_price * item.quantity)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-[#D2E4E8] space-y-1.5 text-xs sm:text-sm">
                <div className="flex justify-between text-[#466369]">
                  <span>Delivery Charge ({order.city})</span>
                  <span className="font-mono tabular-nums">{order.delivery_fee === 0 ? 'Free' : formatINR(order.delivery_fee)}</span>
                </div>
                <div className="flex justify-between text-[#0F292E] font-medium">
                  <span>UPI Paid ({order.upi_ref})</span>
                  <span className="font-mono tabular-nums text-[#006D77]">{formatINR(order.advance_paid)}</span>
                </div>
                <div className="flex justify-between text-[#0F292E] font-semibold">
                  <span>Cash on Delivery Balance</span>
                  <span className="font-mono tabular-nums">{formatINR(order.cod_balance)}</span>
                </div>
              </div>
            </section>

            <section className="lg:col-span-5 bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[#006D77]" aria-hidden="true" />
                <h3 className="text-base font-semibold text-[#0F292E]">WhatsApp &amp; Live Status Alerts</h3>
              </div>

              {notifications.length === 0 ? (
                <p className="text-xs text-[#466369]">
                  Status notifications linked to WhatsApp number {order.customer_phone} will appear here as your order progresses.
                </p>
              ) : (
                <div className="space-y-3">
                  {notifications.map((em) => (
                    <div key={em.id} className="p-3.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#006D77]">{em.status_trigger}</span>
                        <span className="font-mono text-[#466369]">WhatsApp Alert</span>
                      </div>
                      <p className="text-xs font-medium text-[#0F292E]">{em.subject}</p>
                      <p className="text-xs text-[#466369] leading-relaxed">{em.body_preview}</p>
                      <p className="text-[11px] font-mono text-[#466369]">
                        WhatsApp: {em.recipient_phone || order.customer_phone} ·{' '}
                        {new Date(em.created_at).toLocaleTimeString('en-IN', { timeStyle: 'short' })}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
