import { useEffect, useMemo, useState } from 'react';
import { productsApi, posApi, storesApi, categoriesApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { getActiveStoreId } from '../utils/store';
import { Search, Plus, Minus, Trash2, Printer, CheckCircle2, Clock, Package, X, Eye, Pencil } from 'lucide-react';
import SmartImage from '../components/SmartImage';
import ConfirmDialog from '../components/ConfirmDialog';

type CartLine = { productId: string; name: string; localName?: string | null; unit: string; price: number; quantity: number; stockQuantity?: number | null; stockUnit?: string | null };
const money = (n: number) => `₹${Number(n || 0).toFixed(2)}`;

export default function BillingPosPage() {
  const { role, storeId: ownStoreId } = useAuthStore();
  // Non-super-admin users are locked to their own store.
  const storeId = role === 'super_admin' ? getActiveStoreId() : (ownStoreId || '');
  const [q, setQ] = useState('');
  const [txQ, setTxQ] = useState('');
  const [products, setProducts] = useState<any[]>([]);
  const [categoriesList, setCategoriesList] = useState<any[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [txs, setTxs] = useState<any[]>([]);
  const [loadingTx, setLoadingTx] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [heldBills, setHeldBills] = useState<any[]>([]);
  const [viewDraft, setViewDraft] = useState<any | null>(null);
  const [deleteDraft, setDeleteDraft] = useState<any | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [fulfilmentType, setFulfilmentType] = useState<'PICKUP' | 'DELIVERY'>('PICKUP');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'card' | 'other'>('upi');
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'loading' | 'found' | 'not_found'>('idle');
  const [discountMode, setDiscountMode] = useState<'flat' | 'percent'>('percent');
  const [discountInput, setDiscountInput] = useState('0');
  const [showDiscount, setShowDiscount] = useState(false);
  const [notes, setNotes] = useState('');
  const [expectedDeliveryDays, setExpectedDeliveryDays] = useState('');
  const [expectedDeliveryHours, setExpectedDeliveryHours] = useState('');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [posEnabled, setPosEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    if (!storeId) { setPosEnabled(null); return; }
    storesApi.getAll().then(r => {
      const list = (r.data as any).data || [];
      const s = list.find((x: any) => x.id === storeId);
      setPosEnabled(s ? s.posEnabled === true : false);
    }).catch(() => setPosEnabled(null));
  }, [storeId]);

  const loadProducts = async () => {
    if (!storeId) return;
    setLoadingProducts(true);
    try {
      const [prodRes, catRes] = await Promise.all([
        productsApi.getAll(storeId),
        categoriesApi.getAll({ fresh: true }).catch(() => ({ data: { data: [] } } as any)),
      ]);
      const data = ((prodRes.data as any)?.data || []) as any[];
      setProducts(data.filter((p: any) => p.isAvailable !== false && p.availabilityStatus !== 'hidden' && !p.isOnDemand && String(p.categoryName || '').toLowerCase() !== 'on demand'));
      setCategoriesList(((catRes as any).data as any)?.data || []);
    } finally { setLoadingProducts(false); }
  };

  const categories = useMemo(() => {
    const present = new Map<string, string>();
    for (const p of products) {
      const id = p.categoryId || '__uncat__';
      const name = p.categoryName || 'Other';
      if (!present.has(id)) present.set(id, name);
    }
    const order = new Map<string, number>();
    for (const c of categoriesList as any[]) {
      const n = Number(c?.sortOrder);
      if (c?.id && Number.isFinite(n)) order.set(c.id, n);
    }
    const sorted = Array.from(present.entries())
      .map(([id, name]) => ({ id, name, sortOrder: order.get(id) ?? Number.MAX_SAFE_INTEGER }))
      .sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name));
    return [{ id: 'all', name: 'All' }, ...sorted.map(({ id, name }) => ({ id, name }))];
  }, [products, categoriesList]);

  const loadTx = async () => {
    if (!storeId) return;
    setLoadingTx(true);
    try {
      const res = await posApi.list({ storeId, limit: 30, q: txQ || undefined });
      setTxs((res.data as any).data || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || 'Could not load recent POS transactions');
    } finally { setLoadingTx(false); }
  };
  useEffect(() => { loadProducts(); }, [storeId]);
  useEffect(() => { loadTx(); }, [storeId, txQ]);

  useEffect(() => {
    try { const raw = localStorage.getItem(`pos_hold_${storeId}`); setHeldBills(raw ? JSON.parse(raw) : []); } catch { setHeldBills([]); }
  }, [storeId]);
  const persistHeld = (next: any[]) => { setHeldBills(next); try { localStorage.setItem(`pos_hold_${storeId}`, JSON.stringify(next)); } catch {} };
  const draftTotal = (b: any) => {
    const sub = (b.cart || []).reduce((s: number, l: any) => s + Number(l.price || 0) * Number(l.quantity || 0), 0);
    return Math.max(0, sub - Math.max(0, Number(b.discountAmount || 0)));
  };
  const holdCurrent = () => {
    if (!cart.length) return;
    const bill = { id: `hold-${Date.now()}`, createdAt: new Date().toISOString(), cart, customerName, customerPhone, customerAddress, fulfilmentType, paymentMethod, discountAmount: String(discount), discountMode, discountInput, notes };
    persistHeld([bill, ...heldBills].slice(0, 20));
    setCart([]); setCustomerName(''); setCustomerPhone(''); setCustomerAddress(''); setNotes(''); setDiscountMode('percent'); setDiscountInput('0'); setResult(null); setError('');
  };
  const resumeHeld = (id: string) => {
    const b = heldBills.find(x => x.id === id); if (!b) return;
    setCart(b.cart || []); setCustomerName(b.customerName||''); setCustomerPhone(b.customerPhone||''); setCustomerAddress(b.customerAddress||'');
    setFulfilmentType(b.fulfilmentType||'PICKUP'); setPaymentMethod(b.paymentMethod||'cash'); setDiscountMode((b.discountMode as any) || 'flat'); setDiscountInput(String(b.discountInput ?? b.discountAmount ?? '0')); setNotes(b.notes||'');
    persistHeld(heldBills.filter(x => x.id !== id));
    setViewDraft(null);
  };
  const removeHeld = (id: string) => {
    persistHeld(heldBills.filter(x => x.id !== id));
    if (viewDraft?.id === id) setViewDraft(null);
    setDeleteDraft(null); setDeleteArmed(false);
  };

  const addProduct = (p: any) => {
    setCart(prev => {
      const ex = prev.find(l => l.productId === p.id);
      if (ex) return prev.map(l => l.productId === p.id ? { ...l, quantity: l.quantity + 1 } : l);
      const price = p.discountPercent > 0 ? Math.round(p.price * (1 - p.discountPercent / 100)) : p.price;
      return [...prev, { productId: p.id, name: p.name, localName: p.localName || null, unit: p.unit, price, quantity: 1, stockQuantity: p.stockQuantity, stockUnit: p.stockUnit }];
    });
  };
  const setQty = (id: string, qty: number) => setCart(prev => prev.map(l => l.productId === id ? { ...l, quantity: Math.max(0, qty) } : l).filter(l => l.quantity > 0));
  const subtotal = useMemo(() => cart.reduce((s, l) => s + l.price * l.quantity, 0), [cart]);
  const discount = useMemo(() => {
    const raw = Math.max(0, Number(discountInput || 0));
    const d = discountMode === 'percent' ? (subtotal * Math.min(raw, 100)) / 100 : raw;
    return Math.min(subtotal, Math.round((d + Number.EPSILON) * 100) / 100);
  }, [discountInput, discountMode, subtotal]);
  const total = Math.max(0, subtotal - discount);
  useEffect(() => {
    if (fulfilmentType === 'PICKUP') {
      setCustomerAddress('');
      setExpectedDeliveryDays('');
      setExpectedDeliveryHours('');
    }
  }, [fulfilmentType]);

  useEffect(() => {
    const digits = customerPhone.replace(/\D/g, '').slice(-10);
    if (!storeId || digits.length !== 10) { setLookupStatus('idle'); return; }
    let cancelled = false;
    setLookupStatus('loading');
    const t = setTimeout(async () => {
      try {
        const res = await posApi.lookupCustomer({ storeId, phone: digits });
        if (cancelled) return;
        const c = (res.data as any).data;
        if (c) {
          setLookupStatus('found');
          if (!customerName.trim() && c.name) setCustomerName(c.name);
          if (fulfilmentType === 'DELIVERY' && !customerAddress.trim() && c.address) setCustomerAddress(c.address);
        } else {
          setLookupStatus('not_found');
        }
      } catch {
        if (!cancelled) setLookupStatus('idle');
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [customerPhone, storeId, fulfilmentType]);

  const createBill = async (markPaidNow: boolean) => {
    if (!storeId) { setError('Select a store first'); return; }
    if (posEnabled === false) { setError('POS is not enabled for this store'); return; }
    if (!cart.length) { setError('Add at least one product'); return; }
    const phoneDigits = customerPhone.replace(/\D/g, '');
    if (customerPhone.trim() && phoneDigits.length !== 10) { setError('Enter a valid 10-digit mobile number'); return; }
    if (fulfilmentType === 'DELIVERY' && !customerName.trim()) { setError('Customer name is required for home delivery'); return; }
    if (fulfilmentType === 'DELIVERY' && phoneDigits.length !== 10) { setError('Customer mobile number is required for home delivery'); return; }
    if (fulfilmentType === 'DELIVERY' && customerAddress.trim().length < 5) { setError('Delivery address is required for home delivery'); return; }
    const expDays = expectedDeliveryDays === '' ? undefined : Number(expectedDeliveryDays);
    const expHours = expectedDeliveryHours === '' ? undefined : Number(expectedDeliveryHours);
    if (expDays !== undefined && (!Number.isFinite(expDays) || expDays < 0)) { setError('Expected delivery days must be 0 or more'); return; }
    if (expHours !== undefined && (!Number.isFinite(expHours) || expHours < 0 || expHours > 23)) { setError('Expected delivery hours must be 0-23'); return; }
    setError(''); setSaving(true);
    try {
      const res = await posApi.create({
        storeId, fulfilmentType, paymentMethod, paymentStatus: fulfilmentType === 'DELIVERY' ? 'PAID' : (markPaidNow ? 'PAID' : 'PENDING'), discountAmount: discount,
        customerName: customerName || undefined, customerPhone: customerPhone || undefined,
        customerAddress: fulfilmentType === 'DELIVERY' ? customerAddress : undefined,
        notes: notes || undefined,
        expectedDeliveryDays: expDays,
        expectedDeliveryHours: expHours,
        items: cart.map(l => ({ productId: l.productId, quantity: l.quantity, unit: l.unit })),
      }, `pos-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      await res;
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setDiscountMode('percent');
      setDiscountInput('0');
      setNotes('');
      setExpectedDeliveryDays('');
      setExpectedDeliveryHours('');
      setLookupStatus('idle');
      setResult(null);
      await loadTx();
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || 'Failed to create bill');
    } finally { setSaving(false); }
  };

  const markPaid = async (id: string, method: 'cash' | 'upi' | 'card' | 'other' = 'cash') => {
    try { await posApi.markPaid(id, { storeId, method }); await loadTx(); }
    catch (e: any) { setError(e?.response?.data?.error || e?.message || 'Failed to mark paid'); }
  };

  const printReceipt = (bill?: any) => {
    const b = bill || result;
    if (!b) return;
    const w = window.open('', '_blank', 'width=420,height=700');
    if (!w) return;
    const items = b.items || [];
    const rows = items.map((it: any) => `<tr><td>${it.name || it.productName}</td><td>${it.quantity} ${it.unit || ''}</td><td>${money(it.price)}</td><td>${money(it.total)}</td></tr>`).join('');
    const paid = b.paymentStatus === 'PAID' || !!b.paymentCollectedAt;
    w.document.write(`<html><head><title>${b.invoiceNumber || b.orderNumber}</title><style>body{font-family:Arial;padding:16px;color:#111}table{width:100%;border-collapse:collapse}td,th{padding:6px;border-bottom:1px solid #eee;text-align:left;font-size:12px}.tot{margin-top:12px;font-size:14px}.muted{color:#666;font-size:12px}</style></head><body>
      <h2 style="margin:0">Gokez Mart</h2><div class="muted">POS Invoice</div>
      <p class="muted">Invoice: ${b.invoiceNumber || '-'}<br/>Order: ${b.orderNumber}<br/>Date: ${new Date(b.createdAt || Date.now()).toLocaleString('en-IN')}<br/>Billed by: ${b.billedByName || b.billedByUsername || '-'}${b.billedByUsername ? ` (@${b.billedByUsername})` : ''}<br/>Type: ${b.fulfilmentType || ''}<br/>Payment: ${(b.paymentMethod||'').toUpperCase()} · ${paid ? 'PAID' : 'PENDING'}</p>
      <p class="muted">Customer: ${b.customerName || b.guestName || 'Guest'} ${(b.customerPhone || b.guestPhone) ? '('+(b.customerPhone || b.guestPhone)+')' : ''}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amt</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="tot"><div>Subtotal: ${money(b.subtotal)}</div><div>Discount: ${money(b.discountAmount)}</div><div>Delivery: ${money(b.deliveryCharge)}</div><div><strong>Total: ${money(b.total)}</strong></div></div>
      <p class="muted">Thank you.</p><script>window.print()</script></body></html>`);
    w.document.close();
  };

  return (
    <div className="space-y-4">
      {(!storeId || posEnabled === false) && (
        <div className="flex items-center justify-end gap-3">
          {!storeId && <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Select a store first.</div>}
          {storeId && posEnabled === false && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">POS is not enabled for this store. Ask super admin to enable it.</div>}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,0.9fr)] gap-3 sm:gap-4 items-start">
        <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3 min-w-0">
          <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-hide">
            {categories.map(c => (
              <button
                key={c.id}
                onClick={() => { setSelectedCategory(c.id); setCatalogOpen(true); }}
                className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold border transition-colors ${selectedCategory === c.id ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-emerald-300 hover:bg-white'}`}
              >
                {c.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={e => { setQ(e.target.value); setCatalogOpen(true); }}
                onFocus={() => setCatalogOpen(true)}
                placeholder="Search products..."
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/15 focus:border-emerald-500 focus:bg-white"
              />
            </div>
            {(catalogOpen || q) && (
              <button
                onClick={() => { setQ(''); setCatalogOpen(false); setSelectedCategory('all'); }}
                className="shrink-0 w-10 h-10 rounded-xl border border-red-200 bg-red-50 flex items-center justify-center text-red-600 hover:bg-red-100"
                aria-label="Close search"
                title="Show added products"
              >
                <X size={18} />
              </button>
            )}
          </div>

          <div className="max-h-[58vh] xl:max-h-[640px] overflow-auto pr-0.5">
            {(() => {
              const needle = q.trim().toLowerCase();
              const inCategory = selectedCategory === 'all' ? products : products.filter((p: any) => (p.categoryId || '__uncat__') === selectedCategory);
              const cartIds = new Set(cart.map(c => c.productId));
              const list = catalogOpen
                ? inCategory.filter((p: any) => !needle || p.name?.toLowerCase().includes(needle) || p.localName?.toLowerCase?.().includes(needle)).slice(0, 80)
                : inCategory.filter((p: any) => cartIds.has(p.id));
              return (
                <>
                  {!catalogOpen && (
                    <div className="mb-2 flex items-center justify-between px-0.5">
                      <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Added products</p>
                      <span className="text-[11px] text-slate-400">{list.length} item{list.length === 1 ? '' : 's'}</span>
                    </div>
                  )}
                  <div className={!catalogOpen
                    ? "flex gap-2 overflow-x-auto pb-1 scrollbar-hide sm:flex sm:flex-wrap sm:overflow-visible"
                    : "grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-6 2xl:grid-cols-8 gap-2"}>
                    {list.map((p: any) => {
                      const base = Number(p.price || 0);
                      const discountPct = Number(p.discountPercent || 0);
                      const price = discountPct > 0 ? Math.round(base * (1 - discountPct / 100)) : base;
                      const inCart = cart.find(l => l.productId === p.id)?.quantity || 0;
                      const img = p.photoVariants?.[0]?.thumbnailUrl || p.thumbnailUrl || p.photoUrl;
                      return (
                        <div key={p.id} className={`group relative flex h-full flex-col overflow-hidden rounded-xl border border-cream-200 bg-white shadow-card transition-[transform,box-shadow] duration-200 active:scale-[0.98] hover:-translate-y-0.5 hover:shadow-lift ${!catalogOpen ? 'shrink-0 w-[118px] sm:w-[118px]' : 'w-full'}`}>
                          <button type="button" onClick={() => addProduct(p)} aria-label={`Add ${p.name}`} className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gokez-500" />
                          <div className="pointer-events-none relative z-10 aspect-square overflow-hidden bg-white">
                            {img ? (
                              <SmartImage src={img} alt={p.name} className="h-full w-full" imgClassName="object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center bg-white text-gokez-300">
                                <Package className="h-8 w-8" aria-hidden="true" />
                              </div>
                            )}
                            <div className="absolute left-1.5 top-1.5 z-10 flex flex-col items-start gap-1">
                              {discountPct > 0 && (
                                <span className="rounded-md border border-red-700/40 bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(127,29,29,0.35)]">
                                  {discountPct}% OFF
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="pointer-events-none relative flex flex-1 flex-col px-2 pb-2.5 pt-1.5 bg-white">
                            <div className="pointer-events-auto absolute -top-[26px] right-0.5 z-20">
                              <div className={`flex items-center overflow-hidden rounded-lg transition-[width] duration-200 ease-out ${inCart === 0 ? 'h-[30px] w-[72px] border-2 border-gokez-600 bg-white' : 'h-[30px] w-[88px] border border-gokez-700 bg-gradient-to-r from-gokez-700 via-gokez-500 to-gokez-700 p-0.5'}`}>
                                {inCart === 0 ? (
                                  <button type="button" onClick={() => addProduct(p)} className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-gokez-700 transition-colors hover:bg-gokez-50 active:scale-[0.98]" aria-label="Add to cart">
                                    <span className="text-[11px] font-extrabold leading-none tracking-wide">ADD</span>
                                  </button>
                                ) : (
                                  <>
                                    <button type="button" onClick={() => setQty(p.id, inCart - 1)} className="flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-white transition-colors hover:bg-gokez-700 active:bg-gokez-800" aria-label="Remove one">
                                      <Minus className="h-4 w-4" />
                                    </button>
                                    <span className="min-w-0 flex-1 text-center text-xs font-extrabold tabular-nums text-white" aria-live="polite">{inCart}</span>
                                    <button type="button" onClick={() => addProduct(p)} className="flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-white transition-colors hover:bg-gokez-700 active:bg-gokez-800" aria-label="Add one more">
                                      <Plus className="h-4 w-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="mb-0.5 min-h-[2.6em]">
                              <p className="line-clamp-2 text-[13px] font-semibold leading-[1.3] text-ink">{p.name}</p>
                            </div>
                            <p className="text-[11px] font-medium leading-none text-gray-500">{p.unit || ''}</p>
                            <div className="mt-auto flex flex-wrap items-baseline gap-x-1.5 pt-1.5">
                              <span className="text-base font-extrabold leading-none text-ink">{money(price)}</span>
                              {discountPct > 0 && <span className="text-[11px] font-semibold leading-none text-gray-400 line-through">{money(base)}</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {!list.length && (
                    <div className="py-10 text-center text-sm text-slate-400">
                      {loadingProducts ? 'Loading products...' : catalogOpen ? (needle ? 'No matching products.' : 'No products in this category.') : 'Search or open a category to add products.'}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3 xl:sticky xl:top-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Current bill</h2>
            <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2 py-1 rounded-full">{cart.length} item{cart.length === 1 ? '' : 's'}</span>
          </div>
          <div className="space-y-2 max-h-[240px] sm:max-h-[300px] overflow-auto pr-0.5">
            {cart.map(l => (
              <div key={l.productId} className="flex items-center gap-2 border border-slate-100 rounded-xl p-2 bg-slate-50/50 min-w-0">
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-slate-900 leading-snug truncate">{l.name}</div>
                  {l.localName ? <div className="text-[11px] text-slate-500 leading-snug truncate">{l.localName}</div> : null}
                  <div className="text-[11px] text-slate-500 mt-0.5">{money(l.price)} / {l.unit}</div>
                </div>
                <div className="shrink-0 text-right whitespace-nowrap">
                  <div className="text-[12px] font-semibold text-slate-900">{l.unit} × {l.quantity}</div>
                  <div className="text-[12px] font-bold text-slate-900 mt-0.5">{money(l.price * l.quantity)}</div>
                </div>
                <button className="p-1.5 text-slate-400 hover:text-red-500 shrink-0" onClick={() => setQty(l.productId, 0)} aria-label="Remove item"><Trash2 size={14} /></button>
              </div>
            ))}
            {!cart.length && <div className="text-sm text-slate-400 py-8 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60">Add products to start billing.</div>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={fulfilmentType} onChange={e => setFulfilmentType(e.target.value as any)} className="border rounded-lg px-3 py-2 text-sm min-w-0 w-full">
              <option value="PICKUP">In-store pickup</option>
              <option value="DELIVERY">Home delivery</option>
            </select>
            <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value as any)} className="border rounded-lg px-3 py-2 text-sm min-w-0 w-full">
              <option value="upi">UPI</option>
              <option value="cash">Cash</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="min-w-0">
              <input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder={fulfilmentType === 'DELIVERY' ? 'Mobile number *' : 'Mobile number'} className="border rounded-lg px-3 py-2 text-sm w-full min-w-0" />
              {lookupStatus === 'found' && <div className="text-[11px] text-emerald-700 mt-1">Existing customer found</div>}
              {lookupStatus === 'not_found' && customerPhone.replace(/\D/g,'').length >= 10 && <div className="text-[11px] text-slate-400 mt-1">New customer</div>}
            </div>
            <input value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder={fulfilmentType === 'DELIVERY' ? 'Customer name *' : 'Customer name'} className="border rounded-lg px-3 py-2 text-sm w-full min-w-0" />
          </div>
          {fulfilmentType === 'DELIVERY' && (
            <>
              <input value={customerAddress} onChange={e => setCustomerAddress(e.target.value)} placeholder="Delivery address *" className="border rounded-lg px-3 py-2 text-sm w-full" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min="0" value={expectedDeliveryDays} onChange={e => setExpectedDeliveryDays(e.target.value)} placeholder="Expected days (optional)" className="border rounded-lg px-3 py-2 text-sm w-full min-w-0" />
                <input type="number" min="0" max="23" value={expectedDeliveryHours} onChange={e => setExpectedDeliveryHours(e.target.value)} placeholder="Expected hours (optional)" className="border rounded-lg px-3 py-2 text-sm w-full min-w-0" />
              </div>
              <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Note (optional)" className="border rounded-lg px-3 py-2 text-sm w-full" />
            </>
          )}

          <div className="border-t pt-3 space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span>{money(subtotal)}</span></div>
            <button type="button" onClick={() => setShowDiscount(true)} className="w-full flex justify-between items-center py-0.5 text-left hover:bg-slate-50 rounded">
              <span className="text-slate-500 flex items-center gap-2">Discount {discount > 0 ? <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-100">{discountMode === 'percent' ? `${Number(discountInput||0)}%` : `₹${Number(discountInput||0)}`}</span> : <span className="text-[11px] text-emerald-700">Add</span>}</span>
              <span className={discount > 0 ? 'text-emerald-700 font-medium' : 'text-slate-400'}>-{money(discount)}</span>
            </button>
            <div className="flex justify-between font-semibold text-base"><span>Total</span><span>{money(total)}</span></div>
          </div>
          {error && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</div>}
          <div className="grid grid-cols-2 gap-2">
            <button disabled={!storeId || posEnabled === false || cart.length === 0 || saving} onClick={holdCurrent} className="w-full py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 font-semibold disabled:opacity-50">
              Save Draft
            </button>
            <button disabled={!storeId || posEnabled === false || cart.length === 0 || saving} onClick={() => createBill(fulfilmentType === 'DELIVERY' ? true : true)} className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50">
              {saving ? 'Saving...' : (fulfilmentType === 'DELIVERY' ? 'Confirm & Send to Delivery' : 'Confirm Payment')}
            </button>
          </div>

          {result && (
            <div className="border border-emerald-200 bg-emerald-50 rounded-lg p-3 space-y-2">
              <div className="flex items-center gap-2 text-emerald-800 font-medium"><CheckCircle2 size={16} />Bill created</div>
              <div className="text-sm text-emerald-900">Invoice: {result.invoiceNumber} · Order: {result.orderNumber}</div>
              <div className="text-sm text-emerald-900">Total: {money(result.total)} · {result.paymentStatus}</div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => printReceipt(result)} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-emerald-200 text-sm font-medium"><Printer size={14} />Print bill</button>
                {result.paymentStatus !== 'PAID' && (
                  <>
                    <button onClick={async () => { await markPaid(result.id, 'cash'); setResult((r:any)=>r?{...r,paymentStatus:'PAID'}:r); }} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium">Cash paid</button>
                    <button onClick={async () => { await markPaid(result.id, 'upi'); setResult((r:any)=>r?{...r,paymentStatus:'PAID'}:r); }} className="px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium">UPI paid</button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {heldBills.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="font-semibold text-slate-900">Draft bills</h2>
            <span className="text-xs text-slate-500">{heldBills.length} saved</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {heldBills.map((b: any) => (
              <div key={b.id} className="px-3 py-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-amber-900 truncate">{b.customerName || 'Guest'}</div>
                    {b.customerPhone ? <div className="text-[11px] text-amber-800 truncate">{b.customerPhone}</div> : null}
                  </div>
                  <div className="text-[11px] text-amber-700 shrink-0">{new Date(b.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
                </div>
                <div className="text-xs text-amber-800 mt-1">{b.cart?.length || 0} items · {money(draftTotal(b))}</div>
                <div className="text-[11px] text-amber-700 mt-0.5">{b.fulfilmentType === 'DELIVERY' ? 'Delivery' : 'Pickup'} · {String(b.paymentMethod || 'cash').toUpperCase()}</div>
                <div className="mt-3 flex items-center gap-2">
                  <button onClick={() => { setViewDraft(b); setDeleteArmed(false); }} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 text-xs font-medium text-amber-900 hover:bg-amber-100"><Eye size={13} />View</button>
                  <button onClick={() => resumeHeld(b.id)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"><Pencil size={13} />Edit</button>
                  <button onClick={() => { setDeleteDraft(b); setDeleteArmed(false); }} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50 ml-auto"><Trash2 size={13} />Delete</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showDiscount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowDiscount(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Add discount</h3>
                <p className="text-xs text-slate-500 mt-0.5">Apply percent or flat discount on bill subtotal.</p>
              </div>
              <button onClick={() => setShowDiscount(false)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <button onClick={() => setDiscountMode('percent')} className={`py-2.5 rounded-xl text-sm font-semibold border ${discountMode==='percent' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'}`}>Percent %</button>
              <button onClick={() => setDiscountMode('flat')} className={`py-2.5 rounded-xl text-sm font-semibold border ${discountMode==='flat' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'}`}>Flat ₹</button>
            </div>
            {discountMode === 'percent' && (
              <div className="flex flex-wrap gap-2 mb-3">
                {[5,10,15,20].map(v => (
                  <button key={v} onClick={() => setDiscountInput(String(v))} className={`px-3 py-1.5 rounded-lg text-sm border ${Number(discountInput)===v ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>{v}%</button>
                ))}
              </div>
            )}
            <label className="block text-xs font-medium text-slate-500 mb-1">{discountMode === 'percent' ? 'Discount percent' : 'Discount amount'}</label>
            <input
              type="number"
              min="0"
              max={discountMode==='percent' ? 100 : undefined}
              value={discountInput}
              onChange={e => setDiscountInput(e.target.value)}
              placeholder={discountMode === 'percent' ? 'e.g. 5' : 'e.g. 30'}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
            <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span>{money(subtotal)}</span></div>
              <div className="flex justify-between mt-1"><span className="text-slate-500">Discount</span><span className="text-emerald-700 font-medium">-{money(discount)}</span></div>
              <div className="flex justify-between mt-1 font-semibold"><span>Total</span><span>{money(total)}</span></div>
            </div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => { setDiscountInput('0'); setDiscountMode('percent'); }} className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-medium hover:bg-slate-50">Clear</button>
              <button onClick={() => setShowDiscount(false)} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700">Apply</button>
            </div>
          </div>
        </div>
      )}

      {viewDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-900/60 backdrop-blur-sm" onClick={() => setViewDraft(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-5 max-h-[85vh] overflow-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Draft bill</h3>
                <p className="text-xs text-slate-500 mt-0.5">{new Date(viewDraft.createdAt).toLocaleString('en-IN')}</p>
              </div>
              <button onClick={() => setViewDraft(null)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"><X size={16} /></button>
            </div>
            <div className="text-sm text-slate-700 space-y-1 mb-4">
              <div><span className="text-slate-500">Customer:</span> {viewDraft.customerName || 'Guest'}{viewDraft.customerPhone ? ` (${viewDraft.customerPhone})` : ''}</div>
              <div><span className="text-slate-500">Type:</span> {viewDraft.fulfilmentType === 'DELIVERY' ? 'Delivery' : 'Pickup'} · {String(viewDraft.paymentMethod || 'cash').toUpperCase()}</div>
              {viewDraft.customerAddress ? <div><span className="text-slate-500">Address:</span> {viewDraft.customerAddress}</div> : null}
            </div>
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr className="text-left text-slate-500"><th className="px-3 py-2">Item</th><th className="px-3 py-2">Qty</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
                <tbody>
                  {(viewDraft.cart || []).map((it: any, idx: number) => (
                    <tr key={idx} className="border-t border-slate-100">
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{it.name}</div>
                        {it.localName ? <div className="text-xs text-slate-500">{it.localName}</div> : null}
                        <div className="text-xs text-slate-500">{money(it.price)} / {it.unit}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-700">{it.quantity}</td>
                      <td className="px-3 py-2 text-right font-medium">{money(Number(it.price || 0) * Number(it.quantity || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-slate-500">Total</span>
              <span className="text-lg font-bold text-slate-900">{money(draftTotal(viewDraft))}</span>
            </div>
            <div className="mt-5 flex gap-2">
              <button onClick={() => resumeHeld(viewDraft.id)} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700">Edit & Continue</button>
              <button onClick={() => { setDeleteDraft(viewDraft); setDeleteArmed(false); setViewDraft(null); }} className="px-4 py-2.5 rounded-xl border border-red-200 text-red-700 font-semibold hover:bg-red-50">Delete</button>
            </div>
          </div>
        </div>
      )}

      {deleteDraft && (
        <ConfirmDialog
          title={deleteArmed ? 'Confirm delete draft?' : 'Delete draft bill?'}
          message={deleteArmed
            ? `This will permanently remove the draft for ${deleteDraft.customerName || 'Guest'} (${deleteDraft.cart?.length || 0} items).`
            : `Draft for ${deleteDraft.customerName || 'Guest'} · ${money(draftTotal(deleteDraft))}. Click Delete again to confirm.`}
          confirmLabel={deleteArmed ? 'Confirm Delete' : 'Delete'}
          cancelLabel="Cancel"
          danger
          onCancel={() => { setDeleteDraft(null); setDeleteArmed(false); }}
          onConfirm={() => {
            if (!deleteArmed) { setDeleteArmed(true); return; }
            removeHeld(deleteDraft.id);
          }}
        />
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="font-semibold text-slate-900">Recent</h2>
          <input value={txQ} onChange={e => setTxQ(e.target.value)} placeholder="Search invoice / order / phone" className="border rounded-lg px-3 py-2 text-sm w-72 max-w-full" />
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Invoice</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Date</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Time</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Billed By</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Customer</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Order Type</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Payment Mode</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium text-right">Amount</th>
                <th className="py-2.5 pr-4 whitespace-nowrap font-medium">Status</th>
                <th className="py-2.5 whitespace-nowrap font-medium">Print</th>
              </tr>
            </thead>
            <tbody>
              {txs.map((tx: any) => {
                const d = new Date(tx.createdAt);
                const date = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                const time = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
                return (
                <tr key={tx.id} className="border-b border-slate-100 align-top">
                  <td className="py-3 pr-4 font-medium whitespace-nowrap">{tx.invoiceNumber || tx.orderNumber}</td>
                  <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">{date}</td>
                  <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">{time}</td>
                  <td className="py-3 pr-4 min-w-[140px]">
                    <div className="text-slate-800 leading-snug">{tx.billedByName || tx.billedByUsername || '-'}</div>
                    {tx.billedByUsername ? <div className="text-xs text-slate-400">@{tx.billedByUsername}</div> : null}
                  </td>
                  <td className="py-3 pr-4 min-w-[150px]">
                    <div className="text-slate-800 leading-snug">{tx.guestName || 'Guest'}</div>
                    {tx.guestPhone ? <div className="text-xs text-slate-400">{tx.guestPhone}</div> : null}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <div className="text-slate-800 leading-snug">Offline</div>
                    <div className="text-xs text-slate-400">{tx.fulfilmentType === 'PICKUP' ? 'Pickup' : 'Home Delivery'}</div>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">{String(tx.paymentMethod || '-').toUpperCase()}</td>
                  <td className="py-3 pr-4 font-medium whitespace-nowrap text-right">{money(tx.total)}</td>
                  <td className="py-3 pr-4 min-w-[180px]">
                    {tx.paymentCollectedAt ? <span className="inline-flex items-center gap-1 text-emerald-700 whitespace-nowrap"><CheckCircle2 size={14}/>Paid</span> :
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 text-amber-700 whitespace-nowrap"><Clock size={14}/>Pending</span>
                      <button onClick={() => markPaid(tx.id, 'cash')} className="text-xs px-2 py-1 rounded border border-emerald-200 text-emerald-700 hover:bg-emerald-50 whitespace-nowrap">Cash paid</button>
                      <button onClick={() => markPaid(tx.id, 'upi')} className="text-xs px-2 py-1 rounded border border-blue-200 text-blue-700 hover:bg-blue-50 whitespace-nowrap">UPI paid</button>
                    </div>}
                  </td>
                  <td className="py-3 whitespace-nowrap"><button onClick={() => printReceipt(tx)} className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1"><Printer size={12}/>Print</button></td>
                </tr>
                );
              })}
               {!txs.length && <tr><td colSpan={10} className="py-8 text-center text-slate-400">{loadingTx ? 'Loading...' : 'No POS transactions yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
