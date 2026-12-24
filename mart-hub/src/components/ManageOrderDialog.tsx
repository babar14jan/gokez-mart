import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, IndianRupee,
  Minus, Package, Plus, Search, X,
} from 'lucide-react';
import { ordersApi, productsApi } from '../services/api';
import { orderDisplayName } from '../utils/orderName';
import { getActiveStoreId } from '../utils/store';
import SmartImage from './SmartImage';

interface Props {
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

type Step = 'search' | 'edit' | 'preview' | 'done';

const REASONS = [
  'Customer returned',
  'Damaged item',
  'Out of stock',
  'Item unavailable',
  'Customer refused item',
  'Customer requested addition',
  'Quantity mismatch',
  'Other',
];

const PAYMENT_LABELS: Record<string, string> = { cod: 'Cash', upi: 'UPI', phonepay: 'PhonePe' };

const normalizePayment = (value?: string | null): 'cod' | 'upi' =>
  value === 'upi' || value === 'phonepay' ? 'upi' : 'cod';

const EDITABLE_STATUSES = ['pending', 'confirmed', 'preparing', 'ready_to_pickup', 'picked_up', 'out_for_delivery', 'delivered'];

const MAX_ADDED_QUANTITY = 99;

const formatWhen = (value?: string | null) => value
  ? new Date(value).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
  })
  : '';

const statusLabel = (status: string) => status.replace(/_/g, ' ');

interface AddedLine {
  productId: string;
  productName: string;
  unit: string;
  price: number;
  quantity: number;
}

const getProductOptions = (product: any) => {
  const options = Array.isArray(product?.weightOptions) && product.weightOptions.length > 0
    ? product.weightOptions
    : [{ label: product?.unit || 'unit', price: Number(product?.price) || 0, discountPercent: Number(product?.discountPercent) || 0 }];
  return options.map((option: any) => {
    const catalogPrice = Number(option?.price);
    const discountPercent = Number(option?.discountPercent) || 0;
    const effectivePrice = discountPercent > 0 ? Math.round(catalogPrice * (1 - discountPercent / 100)) : catalogPrice;
    return {
      unit: String(option?.label || product?.unit || 'unit'),
      price: effectivePrice,
      mrp: catalogPrice,
      discountPercent,
    };
  });
};

export default function ManageOrderDialog({ onClose, onSaved }: Props) {
  const [step, setStep] = useState<Step>('search');

  // Search
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Selected order + correction
  const [order, setOrder] = useState<any | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState(REASONS[0]);
  const [comment, setComment] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'upi'>('cod');
  const [removeNextDayCoupon, setRemoveNextDayCoupon] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<any | null>(null);

  // Items added to the order on top of what was originally placed.
  const [addedLines, setAddedLines] = useState<AddedLine[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  const [productSearching, setProductSearching] = useState(false);
  const [productError, setProductError] = useState('');
  const [selectedOptionUnit, setSelectedOptionUnit] = useState<Record<string, string>>({});

  useEffect(() => {
    const term = productQuery.trim().toLowerCase();
    if (term.length < 2) {
      setProductResults([]);
      setProductSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      setProductSearching(true);
      setProductError('');
      try {
        const response = await productsApi.getAll(getActiveStoreId(), { fresh: true });
        const all: any[] = response.data.data || [];
        const filtered = all
          .filter((product: any) => [product.name, product.localName, ...(product.searchAliases || [])]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(term))
          .slice(0, 8);
        setProductResults(filtered);
      } catch {
        setProductError('Could not load products');
      } finally {
        setProductSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [productQuery]);

  const items: any[] = Array.isArray(order?.items) ? order.items : [];
  const deliveryCharge = Number(order?.deliveryCharge) || 0;
  const campaignDiscount = Math.floor(Number(order?.campaignDiscount) || 0);
  const referralDiscount = Number(order?.referralDiscount) || 0;
  const originalTotal = Number(order?.total) || 0;
  const hasNextDayCoupon = Boolean(
    order?.campaignRequiresScheduledDelivery &&
    (order?.campaignId || order?.couponCodeUsed || campaignDiscount > 0 || Number(order?.freeDeliverySaving) > 0),
  );
  const effectiveDeliveryCharge = deliveryCharge;
  const effectiveCampaignDiscount = removeNextDayCoupon && hasNextDayCoupon ? 0 : campaignDiscount;
  const restoredCouponAmount = removeNextDayCoupon && hasNextDayCoupon ? campaignDiscount : 0;
  const deliveredSubtotal = items.reduce((sum, item) => sum + Number(item.price) * (quantities[item.id] ?? Number(item.quantity)), 0);
  const addedSubtotal = addedLines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const newSubtotal = Math.max(0, deliveredSubtotal + addedSubtotal);
  const newTotal = Math.max(0, newSubtotal + effectiveDeliveryCharge - effectiveCampaignDiscount - referralDiscount);
  const deliveredOnlyTotal = Math.max(0, deliveredSubtotal + effectiveDeliveryCharge - effectiveCampaignDiscount - referralDiscount);
  const removedTotal = Math.max(0, deliveredOnlyTotal - newTotal);
  const addedTotalValue = addedLines.reduce((sum, line) => sum + line.price * line.quantity, 0);

  const { changedItems, allRemoved } = useMemo(() => {
    const changed = items.filter(item => quantities[item.id] !== Number(item.quantity));
    return {
      changedItems: changed,
      allRemoved: items.length > 0 && items.every(item => (quantities[item.id] ?? Number(item.quantity)) === 0),
    };
  }, [items, quantities]);

  const finalReason = `${reason}${comment.trim() ? ` — ${comment.trim()}` : ''}`;
  const hasItemEdits = changedItems.length > 0 || addedLines.length > 0;
  const paymentChanged = !!order && paymentMethod !== normalizePayment(order.paymentMethod);
  const canPreview = !allRemoved && (hasItemEdits || paymentChanged || removeNextDayCoupon)
    && (changedItems.length === 0 || reason !== 'Other' || comment.trim().length > 0);
  const submitReason = hasItemEdits
    ? finalReason
    : removeNextDayCoupon ? 'Next-day coupon removed' : 'Payment mode corrected';

  useEffect(() => {
    if (addedLines.length === 0 && changedItems.length === 0) return;
    const onlyAdded = addedLines.length > 0 && changedItems.length === 0;
    const onlyRemoved = addedLines.length === 0 && changedItems.length > 0;
    setReason((current) => {
      if (onlyAdded && current === 'Customer returned') return 'Customer requested addition';
      if (onlyRemoved && current === 'Customer requested addition') return 'Customer returned';
      return current;
    });
  }, [addedLines.length, changedItems.length]);

  const runSearch = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const term = query.trim();
    if (!term) return;
    setSearching(true);
    setSearchError('');
    try {
      const response = await ordersApi.getAll({ q: term, limit: 25 }, { fresh: true });
      setResults(response.data.data || []);
      setSearched(true);
    } catch (error: any) {
      setSearchError(error?.response?.data?.error || 'Could not search orders');
      setResults([]);
      setSearched(true);
    } finally {
      setSearching(false);
    }
  };

  const selectOrder = (entry: any) => {
    setOrder(entry);
    setQuantities(Object.fromEntries((entry.items || []).map((item: any) => [item.id, Number(item.quantity)])));
    setAddedLines([]);
    setProductQuery('');
    setProductResults([]);
    setReason(REASONS[0]);
    setComment('');
    setPaymentMethod(normalizePayment(entry.paymentMethod));
    setRemoveNextDayCoupon(false);
    setStep('edit');
  };

  const setQuantity = (item: any, next: number) => {
    const clamped = Math.max(0, Math.min(Number(item.quantity), Math.floor(Number(next) || 0)));
    setQuantities(prev => ({ ...prev, [item.id]: clamped }));
  };

  const addProduct = (product: any, option?: { unit: string; price: number }) => {
    const options = getProductOptions(product);
    const chosen = option || options.find((o: { unit: string }) => o.unit === (selectedOptionUnit[product.id] || product.unit)) || options[0];
    setAddedLines(prev => {
      const existing = prev.find(line => line.productId === product.id && line.unit === chosen.unit);
      if (existing) {
        return prev.map(line => (line.productId === product.id && line.unit === chosen.unit)
          ? { ...line, quantity: Math.min(MAX_ADDED_QUANTITY, line.quantity + 1) }
          : line);
      }
      return [...prev, {
        productId: product.id,
        productName: product.name,
        unit: chosen.unit,
        price: chosen.price,
        quantity: 1,
      }];
    });
  };

  const setAddedQuantity = (productId: string, unit: string, quantity: number) => {
    setAddedLines(prev => quantity <= 0
      ? prev.filter(line => !(line.productId === productId && line.unit === unit))
      : prev.map(line => (line.productId === productId && line.unit === unit) ? { ...line, quantity } : line));
  };

  const handleSubmit = async () => {
    if (!order || !canPreview) return;
    setSaving(true);
    try {
      const response = await ordersApi.manageOrder(
        order.id,
        changedItems.map(item => ({ orderItemId: item.id, deliveredQuantity: quantities[item.id] })),
        submitReason,
        paymentMethod,
        addedLines.map(line => ({ productId: line.productId, quantity: line.quantity, unit: line.unit, price: line.price })),
        removeNextDayCoupon,
      );
      setResult(response.data.data);
      await onSaved();
      setStep('done');
    } catch (error: any) {
      alert(error?.response?.data?.error || 'Could not update this order');
    } finally {
      setSaving(false);
    }
  };

  const stepTitle =
    step === 'search' ? 'Find an order to manage'
      : step === 'edit' ? 'Set what was actually delivered'
        : step === 'preview' ? 'Preview the changes'
          : 'Order updated';

  const stepNumber = step === 'search' ? 1 : step === 'edit' ? 2 : 3;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-800" onClick={event => event.stopPropagation()}>
        <div className="border-b border-gray-100 px-4 py-4 dark:border-slate-700">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                <Package className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">Manage order</h2>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">{stepTitle}</p>
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={saving}
              className="shrink-0 rounded-lg p-1.5 text-gray-500 transition-colors hover:bg-gray-100 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-700"
              aria-label="Close manage order" title="Close">
              <X className="h-5 w-5" />
            </button>
          </div>
          {step !== 'done' && (
            <div className="mt-4 flex items-center gap-1.5">
              {[1, 2, 3].map(stepIndex => (
                <div key={stepIndex} className={`h-1 flex-1 rounded-full ${
                  stepIndex <= stepNumber ? 'bg-emerald-500' : 'bg-gray-200 dark:bg-slate-700'
                }`} />
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {step === 'search' && (
            <>
              <form onSubmit={runSearch} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    autoFocus
                    type="text"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="Order ID / number or mobile number"
                    className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                  />
                </div>
                <button type="submit" disabled={!query.trim() || searching}
                  className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50">
                  {searching ? 'Searching…' : 'Search'}
                </button>
              </form>
              <p className="text-[11px] leading-relaxed text-gray-500 dark:text-slate-400">
                Search works across all dates. Pick the order, set what was delivered, add missing items, preview, then submit.
              </p>

              {searchError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                  <span>{searchError}</span>
                </div>
              )}

              {searched && !searching && results.length === 0 && !searchError && (
                <p className="rounded-xl bg-gray-50 px-3 py-6 text-center text-xs text-gray-500 dark:bg-slate-700/40 dark:text-slate-400">
                  No order found for “{query.trim()}”.
                </p>
              )}

              <div className="space-y-2">
                {results.map(entry => {
                  const editable = EDITABLE_STATUSES.includes(entry.status) && entry.canManageMaster !== false;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      disabled={!editable}
                      onClick={() => selectOrder(entry)}
                      className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                        editable
                          ? 'border-gray-200 hover:border-emerald-300 hover:bg-emerald-50/40 dark:border-slate-700 dark:hover:border-emerald-700 dark:hover:bg-emerald-900/10'
                          : 'cursor-not-allowed border-gray-100 opacity-60 dark:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-gray-900 dark:text-white">#{entry.orderNumber}</span>
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-gray-600 dark:bg-slate-700 dark:text-slate-300">
                            {statusLabel(entry.status)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-gray-700 dark:text-slate-300">{orderDisplayName(entry)}</p>
                        <p className="mt-0.5 text-[11px] text-gray-500 dark:text-slate-400">
                          {entry.guestPhone} · {formatWhen(entry.createdAt)} · {PAYMENT_LABELS[entry.paymentMethod] || entry.paymentMethod}
                        </p>
                        {!editable && (
                          <p className="mt-0.5 text-[11px] font-semibold text-gray-500 dark:text-slate-400">
                            {entry.canManageMaster === false
                              ? 'Managed by another store — cannot edit here'
                              : `Cannot edit a ${statusLabel(entry.status)} order`}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-1 text-sm font-bold text-gray-900 dark:text-white">
                        <IndianRupee className="h-3.5 w-3.5" />{entry.total}
                        {editable && <ChevronRight className="ml-1 h-4 w-4 text-gray-400" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 'edit' && order && (
            <>
              <div className="rounded-xl bg-gray-50 p-3 dark:bg-slate-700/50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-900 dark:text-white">#{order.orderNumber}</span>
                  <span className="text-xs font-bold text-gray-900 dark:text-white">₹{order.total}</span>
                </div>
                <p className="mt-0.5 text-xs text-gray-700 dark:text-slate-300">{orderDisplayName(order)}</p>
                <p className="text-[11px] text-gray-500 dark:text-slate-400">{order.guestPhone} · {formatWhen(order.createdAt)}</p>
              </div>

              <div className={`rounded-xl border p-3 ${
                paymentChanged
                  ? 'border-blue-200 bg-blue-50/60 dark:border-blue-800 dark:bg-blue-900/10'
                  : 'border-gray-200 dark:border-slate-700'
              }`}>
                <label className="text-xs font-semibold text-gray-700 dark:text-slate-300" htmlFor="manage-payment-edit">Payment mode</label>
                <select id="manage-payment-edit" value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as 'cod' | 'upi')}
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white">
                  <option value="cod">Cash</option>
                  <option value="upi">UPI</option>
                </select>
                <p className="mt-1.5 text-[11px] text-gray-500 dark:text-slate-400">
                  {paymentChanged
                    ? `Was ${PAYMENT_LABELS[normalizePayment(order.paymentMethod)]}. This corrects the recorded mode on both apps.`
                    : 'Change this only if the recorded mode was wrong. No item changes are needed.'}
                </p>
              </div>

              {hasNextDayCoupon && (
                <div className={`rounded-xl border p-3 ${
                  removeNextDayCoupon
                    ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-900/10'
                    : 'border-gray-200 dark:border-slate-700'
                }`}>
                  <label className="flex cursor-pointer items-start gap-2.5" htmlFor="manage-remove-next-day">
                    <input
                      id="manage-remove-next-day"
                      type="checkbox"
                      checked={removeNextDayCoupon}
                      onChange={event => setRemoveNextDayCoupon(event.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-gray-900 dark:text-white">
                        {order.status === 'delivered'
                          ? 'Remove next-day coupon and restore normal total'
                          : 'Remove next-day coupon and deliver now'}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-gray-500 dark:text-slate-400">
                        Coupon saving ₹{campaignDiscount.toFixed(0)}
                        {Number(order.freeDeliverySaving) > 0 && campaignDiscount === 0
                          ? ` · free delivery ₹${Number(order.freeDeliverySaving).toFixed(2)}`
                          : ''}
                        . The coupon usage will be released and both apps will show the revised total.
                      </span>
                    </span>
                  </label>
                  {removeNextDayCoupon && (
                    <p className="mt-2 rounded-lg bg-amber-100/70 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                      Payable increases by ₹{restoredCouponAmount.toFixed(0)}
                      {Number(order.freeDeliverySaving) > 0 && campaignDiscount === 0 ? ' at minimum; any free-delivery charge is restored if the revised subtotal falls below the store threshold' : ''}.
                      The scheduled tag and label are removed in both apps.
                      {order.status !== 'delivered' ? ' Delivery switches from the next-day slot to immediate.' : ''}
                    </p>
                  )}
                </div>
              )}

              {items.map(item => {
                const delivered = quantities[item.id] ?? Number(item.quantity);
                const missing = Number(item.quantity) - delivered;
                return (
                  <div key={item.id} className={`rounded-xl border p-3 transition-colors ${
                    missing > 0
                      ? 'border-amber-200 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-900/10'
                      : 'border-gray-200 dark:border-slate-700'
                  }`}>
                    <div className="flex items-center gap-3">
                      <SmartImage src={item.photoUrl} alt={item.productName}
                        className="h-10 w-10 flex-shrink-0 rounded-lg border border-gray-100 dark:border-slate-600"
                        imgClassName="object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold text-gray-900 dark:text-white">{item.productName}</p>
                        <p className="text-[11px] text-gray-500 dark:text-slate-400">
                          {item.unit} · ₹{item.price} each · ordered {item.quantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setQuantity(item, delivered - 1)} disabled={delivered === 0}
                          className="rounded-lg border border-gray-200 p-1.5 text-gray-600 transition-colors hover:bg-gray-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                          aria-label={`Reduce ${item.productName}`}>
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={item.quantity}
                          value={delivered}
                          onChange={event => setQuantity(item, Number(event.target.value))}
                          className="w-12 rounded-lg border border-gray-200 bg-white px-1 py-1.5 text-center text-sm font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                          aria-label={`Delivered quantity for ${item.productName}`}
                        />
                        <button type="button" onClick={() => setQuantity(item, delivered + 1)} disabled={delivered >= Number(item.quantity)}
                          className="rounded-lg border border-gray-200 p-1.5 text-gray-600 transition-colors hover:bg-gray-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                          aria-label={`Increase ${item.productName}`}>
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {missing > 0 && (
                      <p className="mt-2 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        {missing === Number(item.quantity) ? 'Not delivered' : `${missing} not delivered`} · ₹{(missing * Number(item.price)).toFixed(2)} off
                      </p>
                    )}
                  </div>
                );
              })}

              {/* Add products the customer asked to add to the placed order. */}
              <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-700">
                <label className="text-xs font-semibold text-gray-700 dark:text-slate-300" htmlFor="manage-product-search">Add item</label>
                <div className="relative mt-1.5">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    id="manage-product-search"
                    type="text"
                    value={productQuery}
                    onChange={event => setProductQuery(event.target.value)}
                    placeholder="Search product to add"
                    className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-10 text-sm text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                  />
                  {productQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductQuery('');
                        setProductResults([]);
                        setProductError('');
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-slate-600 dark:hover:text-slate-200"
                      aria-label="Clear product search"
                      title="Clear search"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {productSearching && (
                  <p className="mt-2 text-[11px] text-gray-500 dark:text-slate-400">Searching products…</p>
                )}
                {productError && (
                  <p className="mt-2 text-[11px] text-red-600 dark:text-red-400">{productError}</p>
                )}
                {!productSearching && productResults.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {productResults.map(product => {
                      const options = getProductOptions(product);
                      const selectedUnit = selectedOptionUnit[product.id] || (options.find((o: { unit: string }) => o.unit === product.unit)?.unit) || options[0].unit;
                      const selectedOption = options.find((o: { unit: string }) => o.unit === selectedUnit) || options[0];
                      const addedCount = addedLines.filter(line => line.productId === product.id).reduce((s, l) => s + l.quantity, 0);
                      return (
                        <div key={product.id} className="rounded-xl border border-gray-200 p-3 dark:border-slate-700">
                          <div className="flex items-start gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-semibold text-gray-900 dark:text-white">{product.name}</p>
                              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                                {selectedOption.discountPercent > 0 && <span className="mr-1 line-through">₹{selectedOption.mrp}</span>}
                                ₹{selectedOption.price} each
                              </p>
                              {options.length > 1 && (
                                <select
                                  value={selectedUnit}
                                  onChange={e => setSelectedOptionUnit(prev => ({ ...prev, [product.id]: e.target.value }))}
                                  className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                                  aria-label={`Select option for ${product.name}`}
                                >
                                  {options.map((option: { unit: string; price: number; discountPercent: number }) => (
                                    <option key={option.unit} value={option.unit}>
                                      {option.unit} — ₹{option.price}{option.discountPercent > 0 ? ` (${option.discountPercent}% off)` : ''}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            <button type="button" onClick={() => addProduct(product, selectedOption)}
                              className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold text-white transition-colors ${addedCount > 0 ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
                              {addedCount > 0 ? `Added (${addedCount})` : 'Add'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {!productSearching && productQuery.trim().length >= 2 && productResults.length === 0 && !productError && (
                  <p className="mt-2 text-[11px] text-gray-500 dark:text-slate-400">No product found.</p>
                )}

                {addedLines.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">Added items</p>
                    {addedLines.map(line => (
                      <div key={`${line.productId}-${line.unit}`} className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-800/60 dark:bg-emerald-900/10">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-gray-900 dark:text-white">
                            <span className="mr-1.5 inline-flex rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Added</span>
                            {line.productName}
                          </p>
                          <p className="text-[11px] text-gray-500 dark:text-slate-400">{line.unit} · ₹{line.price} each</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={() => setAddedQuantity(line.productId, line.unit, line.quantity - 1)} disabled={line.quantity <= 1}
                            className="rounded-lg border border-gray-200 p-1.5 text-gray-600 transition-colors hover:bg-gray-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                            aria-label={`Reduce added quantity of ${line.productName}`}>
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-8 text-center text-sm font-bold text-gray-900 dark:text-white">{line.quantity}</span>
                          <button type="button" onClick={() => setAddedQuantity(line.productId, line.unit, Math.min(MAX_ADDED_QUANTITY, line.quantity + 1))}
                            className="rounded-lg border border-gray-200 p-1.5 text-gray-600 transition-colors hover:bg-gray-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                            aria-label={`Increase added quantity of ${line.productName}`}>
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => setAddedQuantity(line.productId, line.unit, 0)}
                            className="rounded-lg border border-gray-200 p-1.5 text-gray-600 transition-colors hover:bg-gray-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                            aria-label={`Remove added item ${line.productName}`}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {hasItemEdits && (
                <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-700">
                  <label className="text-xs font-semibold text-gray-700 dark:text-slate-300" htmlFor="manage-reason">Reason</label>
                  <select id="manage-reason" value={reason} onChange={event => setReason(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white">
                    {REASONS.map(option => <option key={option} value={option}>{option}</option>)}
                  </select>
                  <label className="mt-2 block text-xs font-semibold text-gray-700 dark:text-slate-300" htmlFor="manage-comment">
                    Comment <span className="font-normal text-gray-400">(optional)</span>
                  </label>
                  <input
                    id="manage-comment"
                    type="text"
                    value={comment}
                    onChange={event => setComment(event.target.value)}
                    placeholder={reason === 'Other' ? 'Tell us what happened' : 'Add a note for the journey'}
                    className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                  />
                </div>
              )}

              {allRemoved && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                  <span>Every item cannot be marked undelivered here. Cancel the order instead.</span>
                </div>
              )}

              <div className="rounded-xl bg-gray-50 p-3 dark:bg-slate-700/50">
                <div className="flex items-center justify-between text-xs text-gray-500 dark:text-slate-400">
                  <span>New total</span>
                  <span className="flex items-center gap-1 text-base font-bold text-gray-900 dark:text-white">
                    <IndianRupee className="h-4 w-4" />{newTotal.toFixed(2)}
                  </span>
                </div>
              </div>
            </>
          )}

          {step === 'preview' && order && (
            <>
              <div className="rounded-xl bg-gray-50 p-3 dark:bg-slate-700/50">
                <p className="text-xs font-bold text-gray-900 dark:text-white">#{order.orderNumber} · {orderDisplayName(order)}</p>
                <p className="mt-0.5 text-[11px] text-gray-500 dark:text-slate-400">{order.guestPhone} · {order.guestAddress}</p>
                <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">
                  Status: <span className="capitalize">{statusLabel(order.status)}</span>
                  {hasItemEdits ? ` · Reason: ${finalReason}` : ''}
                </p>
              </div>

              <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-700">
                <label className="text-xs font-semibold text-gray-700 dark:text-slate-300" htmlFor="manage-payment">Payment mode</label>
                <select id="manage-payment" value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as 'cod' | 'upi')}
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white">
                  <option value="cod">Cash</option>
                  <option value="upi">UPI</option>
                </select>
                <p className="mt-1.5 text-[11px] text-gray-500 dark:text-slate-400">
                  Change this only if the recorded mode was wrong. It updates the order on both apps.
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-slate-700">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">What changes</p>
                {changedItems.map(item => {
                  const delivered = quantities[item.id];
                  return (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 break-words text-gray-700 dark:text-slate-300">{item.productName} ({item.unit})</span>
                      <span className="flex-shrink-0 font-semibold text-gray-900 dark:text-white">
                        {item.quantity} → {delivered}
                        {delivered === 0 ? ' (removed)' : ''}
                      </span>
                    </div>
                  );
                })}
                {addedLines.map(line => (
                  <div key={line.productId} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 break-words text-gray-700 dark:text-slate-300">{line.productName} ({line.unit})</span>
                    <span className="flex-shrink-0 font-semibold text-emerald-700 dark:text-emerald-400">
                      +{line.quantity} · ₹{(line.price * line.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
                {removeNextDayCoupon && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-gray-700 dark:text-slate-300">Next-day coupon</span>
                    <span className="flex-shrink-0 font-semibold text-amber-700 dark:text-amber-400">
                      removed · +₹{Math.floor(Number(restoredCouponAmount) || 0).toFixed(0)}
                    </span>
                  </div>
                )}
                {removeNextDayCoupon && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-gray-700 dark:text-slate-300">Scheduled slot</span>
                    <span className="flex-shrink-0 font-semibold text-amber-700 dark:text-amber-400">removed</span>
                  </div>
                )}
                {paymentChanged && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-gray-700 dark:text-slate-300">Payment mode</span>
                    <span className="flex-shrink-0 font-semibold text-blue-700 dark:text-blue-400">
                      {PAYMENT_LABELS[normalizePayment(order.paymentMethod)]} → {PAYMENT_LABELS[paymentMethod]}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-gray-50 p-3 dark:bg-slate-700/50">
                <div className="flex items-center justify-between text-xs text-gray-500 dark:text-slate-400">
                  <span>Old total</span><span>₹{originalTotal.toFixed(2)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-amber-700 dark:text-amber-400">
                  <span>Removed amount</span><span>-₹{removedTotal.toFixed(2)}</span>
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-gray-200 pt-2 dark:border-slate-600">
                  <span className="text-sm font-bold text-gray-900 dark:text-white">New total</span>
                  <span className="flex items-center gap-1 text-base font-bold text-gray-900 dark:text-white">
                    <IndianRupee className="h-4 w-4" />{newTotal.toFixed(2)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">
                      New subtotal ₹{newSubtotal.toFixed(2)} · delivery ₹{effectiveDeliveryCharge.toFixed(2)}
                      {effectiveCampaignDiscount > 0 ? ` · offer -₹${effectiveCampaignDiscount.toFixed(2)}` : ''}
                      {referralDiscount > 0 ? ` · referral -₹${referralDiscount.toFixed(2)}` : ''}
                  {removeNextDayCoupon ? ' · next-day coupon removed' : ''}
                </p>
              </div>

              {removedTotal > 0 && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                  <span>
                    Refund due: ₹{removedTotal.toFixed(2)}. Refunds are not moved automatically — return it to the
                    customer by cash or UPI after submitting.
                  </span>
                </div>
              )}
            </>
          )}

          {step === 'done' && result && (
            <div className="py-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
              <h3 className="mt-3 text-base font-bold text-gray-900 dark:text-white">Order updated</h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">
                #{result.orderNumber} is now ₹{Number(result.total).toFixed(2)}
                {result.paymentMethod ? ` · ${PAYMENT_LABELS[result.paymentMethod] || result.paymentMethod}` : ''}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                {result.adjustedItems > 0 && (
                  <>Removed ₹{Number(result.removedTotal).toFixed(2)} across {result.adjustedItems} line(s).{' '}</>
                )}
                {result.addedItems > 0 && (
                  <>Added ₹{addedTotalValue.toFixed(2)} across {addedLines.length} items.{' '}</>
                )}
                {result.nextDayCouponRemoved && `Next-day coupon removed (₹${Number(result.restoredAmount).toFixed(2)} restored). Scheduled tag removed. `}
                {result.adjustedItems === 0 && result.addedItems === 0 && !result.nextDayCouponRemoved && 'Payment mode updated. '}
                The hub and customer apps will show the updated order.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-gray-100 px-4 py-3 dark:border-slate-700">
          {step === 'search' && (
            <button type="button" onClick={onClose}
              className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700">
              Cancel
            </button>
          )}

          {step === 'edit' && (
            <>
              <button type="button" onClick={() => setStep('search')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700">
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <button type="button" onClick={() => setStep('preview')} disabled={!canPreview}
                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50">
                Preview changes
              </button>
            </>
          )}

          {step === 'preview' && (
            <>
              <button type="button" onClick={() => setStep('edit')} disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700">
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <button type="button" onClick={handleSubmit} disabled={saving || !canPreview}
                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50">
                {saving ? 'Submitting…' : `Submit · new total ₹${newTotal.toFixed(2)}`}
              </button>
            </>
          )}

          {step === 'done' && (
            <button type="button" onClick={onClose}
              className="w-full rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700">
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
