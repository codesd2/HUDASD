import { ArrowRight, Trash2, X } from 'lucide-react';
import { formatINR } from '../lib/api';
import { getImageFocalStyle } from '../lib/imageFocal';
import { CartItem } from '../types';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateQty: (cartItemId: string, delta: number) => void;
  onRemove: (cartItemId: string) => void;
  onCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  onClose,
  onUpdateQty,
  onRemove,
  onCheckout,
}: CartDrawerProps) {
  if (!open) return null;

  const subtotal = items.reduce((sum, item) => {
    const surcharge = item.customization?.surcharge || 0;
    return sum + (item.product.price + surcharge) * item.quantity;
  }, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag"
      className="fixed inset-0 z-50 bg-[#0F292E]/55 backdrop-blur-xs flex items-end sm:items-stretch justify-center sm:justify-end"
    >
      <div className="w-full sm:max-w-md bg-white max-h-[88vh] sm:max-h-full sm:h-full rounded-t-3xl sm:rounded-none flex flex-col border-t sm:border-t-0 sm:border-l border-[#D2E4E8] shadow-2xl">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[#C6DCE1]" aria-hidden="true" />
        </div>
        <div className="px-5 py-3.5 sm:py-4 border-b border-[#D2E4E8] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
              Shopping Bag
            </h2>
            <p className="text-xs text-[#466369] tabular-nums">
              {items.reduce((s, i) => s + i.quantity, 0)} items selected
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shopping bag"
            className="w-10 h-10 rounded-lg border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {items.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-base font-medium text-[#0F292E]">Your bag is empty</p>
              <p className="mt-1 text-sm text-[#466369]">
                Add items from Sarees, Customization, or Jewellery to begin checkout.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const unitPrice = item.product.price + (item.customization?.surcharge || 0);
              return (
                <div
                  key={item.cartItemId}
                  className="p-3.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex gap-3.5"
                >
                  <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0 bg-white border border-[#D2E4E8]">
                    <img
                      src={item.product.image_url}
                      alt={item.product.name}
                      referrerPolicy="no-referrer"
                      style={getImageFocalStyle(item.product.image_focal_point)}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[#0F292E] leading-snug">{item.product.name}</p>
                      <button
                        type="button"
                        onClick={() => onRemove(item.cartItemId)}
                        aria-label={`Remove ${item.product.name}`}
                        className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {[item.size, item.color].filter(Boolean).length > 0 && (
                      <p className="mt-0.5 text-xs text-[#466369]">
                        {[item.size, item.color].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    {item.customization && (
                      <p className="mt-1 text-xs text-[#006D77] font-medium">
                        {item.customization.technique} · {item.customization.placement}
                      </p>
                    )}

                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center bg-white border border-[#D2E4E8] rounded-lg">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.cartItemId, -1)}
                          className="w-8 h-8 text-sm font-medium text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-7 text-center text-xs font-mono tabular-nums font-semibold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.cartItemId, 1)}
                          className="w-8 h-8 text-sm font-medium text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      <p className="text-sm font-semibold text-[#0F292E] font-mono tabular-nums">
                        {formatINR(unitPrice * item.quantity)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="p-5 border-t border-[#D2E4E8] bg-white space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#466369]">Items Subtotal</span>
              <span className="text-base font-semibold text-[#0F292E] font-mono tabular-nums">
                {formatINR(subtotal)}
              </span>
            </div>
            <p className="text-xs text-[#466369]">
              City-specific delivery charge &amp; UPI QR / Advance+COD split calculated at checkout.
            </p>
            <button
              type="button"
              onClick={onCheckout}
              className="w-full py-3.5 px-5 min-h-[46px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
