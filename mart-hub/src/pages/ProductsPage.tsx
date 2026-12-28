import { useEffect, useState, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus, Trash2, Loader2, X, Package,
  Percent, GripVertical, Check, ArrowUp, ArrowDown,
  Camera, BookOpen, Search, ChevronDown, ChevronLeft, ChevronRight, Info, Download,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { productsApi, categoriesApi, inventoryApi, catalogApi, zonesApi, settingsApi } from '../services/api';
import {
  combineProductOrders, getDiscountedPrice, getProductStatus, getStockState,
  CUSTOMER_ORDER_MODES, type CustomerOrderMode, type ProductStatusFilter,
} from '../utils/productBrowse';
import { getActiveStoreId } from '../utils/store';
import { useAuthStore } from '../store/authStore';
import { useZoneSelectionStore } from '../store/zoneSelectionStore';
import ConfirmDialog from '../components/ConfirmDialog';
import SmartImage from '../components/SmartImage';
import { useToast, ToastContainer } from '../hooks/useToast';
import { useHeaderAction } from '../store/headerActionStore';
import PageSkeleton from '../components/PageSkeleton';

const CUSTOMER_DISPLAY_MODES_KEY = 'product_customer_display_modes';
const CUSTOMER_MODE_IDS = new Set<CustomerOrderMode>(CUSTOMER_ORDER_MODES.map(mode => mode.id));

function normalizeCustomerModes(value: unknown): CustomerOrderMode[] {
  const modes = Array.isArray(value)
    ? value.filter((id): id is CustomerOrderMode => typeof id === 'string' && CUSTOMER_MODE_IDS.has(id as CustomerOrderMode))
    : [];
  return modes.length > 0 ? [...new Set(modes)] : ['all'];
}

function describeCustomerModes(modes: CustomerOrderMode[]): string {
  return modes.map(id => CUSTOMER_ORDER_MODES.find(mode => mode.id === id)?.label || id).join(' → ') || 'Manual';
}

function formatStock(qty: number, unit: string): string {
  if (unit === 'kg' && qty < 1 && qty > 0) return `${Math.round(qty * 1000)} g`;
  if (unit === 'litre' && qty < 1 && qty > 0) return `${Math.round(qty * 1000)} ml`;
  return `${parseFloat(qty.toFixed(3))} ${unit}`;
}

interface Product {
  id: string; productCode: string; name: string; categoryId: string | null; categoryName: string;
  localName: string | null;
  searchAliases: string[];
  price: number; unit: string; discountPercent: number;
  approxWeight: string | null;
  weightOptions?: Array<{ label: string; price: number; discountPercent?: number; approxWeight?: string | null }> | null;
  isAvailable: boolean;
  isBundle: boolean;
  isCatalog: boolean;
  availabilityStatus: 'available' | 'out_of_stock' | 'hidden';
  photoUrl: string | null; description: string | null;
  photoVariants?: Array<{ assetId?: string; thumbnailUrl: string; largeUrl: string }>;
  sortOrder: number;
  stockQuantity: number | null;
  lowStockThreshold: number | null;
  stockUnit: string | null;
  isOnDemand?: boolean;
  deliverInAmount?: number | null;
  deliverInUnit?: 'hours' | 'days' | null;
}

interface Category {
  id: string; name: string; slug?: string; icon: string; sortOrder: number; productCount: number;
}

interface ZoneScope {
  id: string;
  name: string;
  storeId: string;
  primaryStoreId: string | null;
  primaryStoreName?: string;
  primaryStore?: { id: string; name: string } | null;
  stores?: Array<{ id: string; name: string; isPrimary?: boolean }>;
}

const inp = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400';
const PAGE_SIZE = 30;
const UNITS = ['kg', 'g', 'pcs', 'dozen', 'litre', 'ml', 'bunch', 'packet'];
const STOCK_UNITS = ['kg', 'litre', 'pcs', 'bunch', 'packet'];
const CUSTOMER_ORDER_HINTS: Record<CustomerOrderMode, string> = {
  all: 'Fallback order',
  top15: 'First 15 products',
  top15_discounted: 'Biggest deals first',
  below30: 'Low-price picks',
};
const parseSearchAliases = (value: string) => value.split(',').map(alias => alias.trim()).filter(Boolean);

interface OptionRow {
  qty: string;
  unit: string;
  price: string;
  discountPercent: string;
  approxWeight: string;
  isDefault: boolean;
}

const splitUnitLabel = (label: string): { qty: string; unit: string } => {
  const match = (label || '').trim().match(/^(\d+(?:\.\d+)?|\.\d+)\s*(.*)$/);
  const qty = match?.[1]?.trim() || '1';
  const unit = match?.[2]?.trim() || 'kg';
  return { qty, unit };
};

const optionLabel = (option: OptionRow) => {
  const qty = option.qty.trim();
  const numericQty = Number(qty);
  const normalizedQty = qty === '' ? '1' : Number.isFinite(numericQty) ? String(numericQty) : qty;
  return `${normalizedQty} ${option.unit.trim() || 'kg'}`.trim();
};

const optionDiscount = (option: OptionRow) => {
  const discount = parseFloat(option.discountPercent || '0');
  return Number.isFinite(discount) ? Math.min(100, Math.max(0, discount)) : 0;
};

const optionSellingPrice = (option: OptionRow) => {
  const price = parseFloat(option.price);
  if (!Number.isFinite(price)) return 0;
  const discount = optionDiscount(option);
  return discount > 0 ? Math.round(price * (1 - discount / 100)) : price;
};

const unitFamily = (unit: string) => {
  const u = unit.trim().toLowerCase();
  if (u.includes('kg') || u.includes('g')) return 'weight';
  if (u.includes('litre') || u.includes('liter') || u.includes('ltr') || u.includes('ml')) return 'volume';
  if (u.includes('dozen') || u.includes('pcs') || u.includes('pc')) return 'count';
  if (u.includes('bunch')) return 'bunch';
  if (u.includes('packet')) return 'packet';
  return 'count';
};

const isOptionPriceValid = (option: OptionRow) => {
  const price = parseFloat(option.price);
  return option.price.trim() !== '' && Number.isFinite(price) && price >= 0;
};

const isOptionQtyValid = (option: OptionRow) => {
  const qty = option.qty.trim();
  const parsed = parseFloat(qty);
  return qty === '' || (Number.isFinite(parsed) && parsed > 0);
};

const productOptionRows = (product: Product): OptionRow[] => {
  const options = product.weightOptions?.length
    ? product.weightOptions
    : [{
        label: product.unit,
        price: product.price,
        discountPercent: product.discountPercent,
        approxWeight: product.approxWeight,
      }];
  const defaultIndex = options.findIndex(option => option.label === product.unit);
  return options.map((option, index) => {
    const { qty, unit } = splitUnitLabel(option.label || product.unit);
    return {
      qty,
      unit,
      price: String(option.price ?? ''),
      discountPercent: String(option.discountPercent ?? 0),
      approxWeight: option.approxWeight || '',
      isDefault: index === (defaultIndex >= 0 ? defaultIndex : 0),
    };
  });
};

function stockStatus(p: Product): 'untracked' | 'out' | 'low' | 'ok' {
  return getStockState(p);
}

export default function ProductsPage() {
  const { role, storeId: adminStoreId, canAccessDailySales } = useAuthStore();
  // Zone selection is shared with the header dropdown (Layout) through
  // zoneSelectionStore — it is deliberately not kept in the URL, so raw store
  // ids stay out of the address bar. Super admins always use the header store;
  // zone heads fall back to the active store until the manageable-store list
  // resolves the default (head store first).
  const zoneProductsStore = useZoneSelectionStore(s => s.productsStore);
  const setZoneProductsStore = useZoneSelectionStore(s => s.setProductsStore);
  const selectedStoreId = role === 'super_admin' ? getActiveStoreId() : (zoneProductsStore || getActiveStoreId());
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCategory = searchParams.get('category') || 'all';
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [zones, setZones] = useState<ZoneScope[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editorMode, setEditorMode] = useState<'list' | 'edit'>('list');
  const [showComboModal, setShowComboModal] = useState(false);
  const [comboSaving, setComboSaving] = useState(false);
  const [comboName, setComboName] = useState('');
  const [comboLocalName, setComboLocalName] = useState('');
  const [comboSearchAliases, setComboSearchAliases] = useState('');
  const [editingCombo, setEditingCombo] = useState<Product | null>(null);
  const [comboCategoryId, setComboCategoryId] = useState('');
  const [comboPrice, setComboPrice] = useState('');
  const [comboUnit, setComboUnit] = useState('1 combo');
  const [comboPhotoFile, setComboPhotoFile] = useState<File | null>(null);
  const [comboPhotoPreview, setComboPhotoPreview] = useState<string | null>(null);
  const [comboComponents, setComboComponents] = useState<Array<{ productId: string; quantity: string; unit: string }>>([]);
  const [editing, setEditing] = useState<Product | null>(null);
  const [inventoryEnabled, setInventoryEnabled] = useState(false);
  const [form, setForm] = useState({
    name: '', localName: '', searchAliases: '', categoryId: '',
    weightOptions: [] as OptionRow[],
    description: '',
    availabilityStatus: 'available' as 'available' | 'out_of_stock' | 'hidden',
    isOnDemand: false,
    deliverInAmount: '',
    deliverInUnit: 'hours' as 'hours' | 'days',
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>(initialCategory);
  const [pendingArrange, setPendingArrange] = useState(() => searchParams.get('arrange') === '1');
  const [displayModes, setDisplayModes] = useState<CustomerOrderMode[]>(['all']);
  const [savedDisplayModes, setSavedDisplayModes] = useState<CustomerOrderMode[]>(['all']);
  const [manageCustomerViewOpen, setManageCustomerViewOpen] = useState(false);
  const [statuses, setStatuses] = useState<ProductStatusFilter[]>(['available']);
  const [page, setPage] = useState(0);

  // Reorder
  const [reorderMode, setReorderMode] = useState(false);
  const [reorderList, setReorderList] = useState<Product[]>([]);
  const [savingOrder, setSavingOrder] = useState(false);
  const [savingDisplayOrder, setSavingDisplayOrder] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<Product | null>(null);
  const didInitStoreReset = useRef(false);

  // Restock
  const [restocking, setRestocking] = useState<Product | null>(null);
  const [restockQty, setRestockQty] = useState('');
  const [restockUnit, setRestockUnit] = useState('kg');
  const [restockNote, setRestockNote] = useState('');
  const [restockSaving, setRestockSaving] = useState(false);
  // Inline stock update in edit modal

  // History

  // Last restock for edit modal

  const storeId = selectedStoreId;
  const canManageProductSettings = role === 'super_admin' || canAccessDailySales === true;
  const activeZone = useMemo(() => zones.find(zone =>
    zone.primaryStoreId === storeId
    || zone.stores?.some(store => store.id === storeId)
    || zone.storeId === storeId
  ) || zones.find(zone => zone.primaryStoreId === adminStoreId) || null, [zones, storeId, adminStoreId]);
  const zoneLabel = activeZone?.name || 'No zone assigned';
  const headStoreLabel = activeZone?.primaryStore?.name || activeZone?.primaryStoreName
    || (activeZone?.primaryStoreId === storeId ? 'This store' : 'Head store');
  const customerViewSettingsStoreId = activeZone?.primaryStoreId || storeId;
  const { clearHeaderAction } = useHeaderAction();
  const { toasts, show: showToast } = useToast();

  // Catalog browser state
  interface CatalogItem { id: string; productCode: string; name: string; localName: string | null; searchAliases: string[]; description: string | null; photoUrl: string | null; categoryId: string | null; categoryName: string | null; categoryIcon: string | null; }
  const [showCatalogBrowser, setShowCatalogBrowser] = useState(false);
  const [catalogBrowserMode, setCatalogBrowserMode] = useState<'single' | 'bulk'>('single');
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCat, setCatalogCat] = useState('all');
  const [catalogSelected, setCatalogSelected] = useState<Set<string>>(new Set());
  const [zoneAddedCatalogIds, setZoneAddedCatalogIds] = useState<Set<string>>(new Set());
  const [bulkAdding, setBulkAdding] = useState(false);
  const [catalogConflicts, setCatalogConflicts] = useState<Array<{ productId: string; storeId: string; storeName: string }>>([]);

  const openCatalogBrowser = async (mode: 'single' | 'bulk') => {
    if (!canManageProductSettings) return;
    setCatalogBrowserMode(mode);
    setCatalogSearch(''); setCatalogCat('all'); setCatalogSelected(new Set());
    setZoneAddedCatalogIds(new Set());
    setShowCatalogBrowser(true);
    setCatalogLoading(true);
    try {
      const storeIds = activeZone
        ? [activeZone.primaryStoreId, ...(activeZone.stores || []).map(store => store.id)].filter(Boolean) as string[]
        : [storeId];
      const [catalogRes, ...storeResults] = await Promise.all([
        catalogItems.length === 0 ? catalogApi.getAll() : Promise.resolve({ data: { data: catalogItems } }),
        ...storeIds.map(id => productsApi.getAll(id)),
      ]);
      if (catalogItems.length === 0) setCatalogItems(catalogRes.data.data || []);
      const added = new Set<string>();
      storeResults.forEach(result => {
        (result.data.data || []).forEach((product: any) => {
          if (product.id) added.add(product.id);
        });
      });
      setZoneAddedCatalogIds(added);
    } catch {} finally { setCatalogLoading(false); }
  };

  const catalogFiltered = useMemo(() => catalogItems.filter(p => {
    if (zoneAddedCatalogIds.has(p.id)) return false;
    const matchCat = catalogCat === 'all' || p.categoryId === catalogCat;
    const query = catalogSearch.trim().toLowerCase();
    const matchSearch = !query || p.productCode.toLowerCase().includes(query) || p.name.toLowerCase().includes(query) || (p.localName || '').toLowerCase().includes(query)
      || (p.searchAliases ?? []).some(alias => alias.toLowerCase().includes(query));
    return matchCat && matchSearch;
  }), [catalogItems, catalogCat, catalogSearch, zoneAddedCatalogIds]);

  const pickFromCatalog = (item: CatalogItem) => {
    setForm(f => ({ ...f, name: item.name, localName: item.localName || '' }));
    setShowCatalogBrowser(false);
  };

  const handleDownloadExcel = () => {
    const statusLabel = (p: Product) => {
      const s = p.availabilityStatus || (p.isAvailable ? 'available' : 'out_of_stock');
      return s === 'available' ? 'Active' : s === 'hidden' ? 'Hidden' : 'Out of stock';
    };
    const rows = displayProducts.map((p: Product) => ({
      'Product Code': p.productCode || '',
      'Product Name': p.name || '',
      'Local Name': p.localName || '',
      'Category': categories.find(c => c.id === p.categoryId)?.name || p.categoryName || '',
      'Unit': p.unit || '',
      'MRP / Price (₹)': p.price ?? '',
      'Discount %': p.discountPercent ?? 0,
      'Selling Price (₹)': getDiscountedPrice(p),
      'Status': statusLabel(p),
      'Stock': p.stockQuantity === null || p.stockQuantity === undefined ? ('Not tracked') : `${p.stockQuantity} ${p.stockUnit || ''}`.trim(),
      'Notes': '',
      'Manual Check': '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 16 }, { wch: 28 }, { wch: 20 }, { wch: 18 }, { wch: 10 },
      { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 24 }, { wch: 24 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    const date = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `store-products-${date}.xlsx`);
  };

  const handleBulkAddFromCatalog = async () => {
    if (!canManageProductSettings || catalogSelected.size === 0) return;
    setBulkAdding(true);
    try {
      const res = await catalogApi.bulkAddToStore([...catalogSelected], storeId);
      const payload = res.data?.data as { added?: number; skipped?: number; conflicts?: Array<{ productId: string; storeId: string; storeName: string }> } | undefined;
      if (payload?.conflicts?.length) {
        setCatalogConflicts(payload.conflicts);
        return;
      }
      setShowCatalogBrowser(false);
      const added = payload?.added ?? catalogSelected.size;
      const skipped = payload?.skipped ?? 0;
      showToast(`${added} product(s) added${skipped ? `, ${skipped} already present` : ''} — set price & availability to make them live`);
      await load();
    } catch (e: any) {
      const conflicts = e?.response?.data?.conflicts as Array<{ productId: string; storeId: string; storeName: string }> | undefined;
      if (e?.response?.status === 409 && conflicts?.length) {
        setCatalogConflicts(conflicts);
        return;
      }
      alert(e?.response?.data?.error || 'Failed to add products');
    } finally { setBulkAdding(false); }
  };

  useEffect(() => {
    if (role === 'super_admin') return;
    inventoryApi.getStores().then(r => {
      const list = r.data.data || [];
      // Keep the persisted pick (or the active store) when the user can still
      // manage it; only fall back to the head/first store when it is gone.
      const stored = useZoneSelectionStore.getState().productsStore;
      const current = stored || getActiveStoreId();
      if (list.some((s: any) => s.id === current)) {
        if (!stored) setZoneProductsStore(current);
        return;
      }
      const own = list.find((s: any) => s.isOwn)?.id || list[0]?.id;
      if (own) setZoneProductsStore(own);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  useEffect(() => {
    zonesApi.getAll().then(r => setZones(r.data.data || [])).catch(() => setZones([]));
  }, [role]);

  useEffect(() => {
    let active = true;
    settingsApi.getAll(customerViewSettingsStoreId, { fresh: true }).then(res => {
      if (!active) return;
      const raw = (res.data.data || []).find((setting: { key: string }) => setting.key === CUSTOMER_DISPLAY_MODES_KEY)?.value;
      let parsed: unknown = null;
      if (raw) {
        try { parsed = JSON.parse(raw); } catch { parsed = null; }
      }
      const modes = normalizeCustomerModes(parsed);
      setSavedDisplayModes(modes);
      setDisplayModes(modes);
    }).catch(() => {
      if (!active) return;
      setSavedDisplayModes(['all']);
      setDisplayModes(['all']);
    });
    return () => { active = false; };
  }, [customerViewSettingsStoreId]);

  const load = async (fresh = false) => {
    const [p, c, s] = await Promise.all([
      productsApi.getAll(storeId, { fresh }),
      categoriesApi.getAll({ fresh }),
      inventoryApi.getSettings(storeId),
    ]);
    setProducts([...(p.data.data || [])]);
    setCategories([...(c.data.data || [])]);
    setInventoryEnabled(Boolean(s.data.data?.inventoryTracking));
    setLoading(false);
  };

  useEffect(() => { load(); }, [selectedStoreId]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') load(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [selectedStoreId]);

  // The store can now be switched from the header zone dropdown, so keep the
  // page in a clean state whenever the selection changes.
  useEffect(() => {
    if (!didInitStoreReset.current) {
      didInitStoreReset.current = true;
      return;
    }
    setEditorMode('list');
    setShowComboModal(false);
    setReorderMode(false);
    setEditing(null);
    setSearchQuery('');
    setFilterCategory('all');
    setStatuses(['available']);
    setPage(0);
    setLoading(true);
  }, [selectedStoreId]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: products.length, __uncat__: 0 };
    for (const product of products) {
      if (product.categoryId) counts[product.categoryId] = (counts[product.categoryId] || 0) + 1;
      else counts.__uncat__ += 1;
    }
    return counts;
  }, [products]);

  const displayProducts = useMemo(() => combineProductOrders(products, displayModes, {
    query: searchQuery,
    categoryId: filterCategory,
    statuses,
  }), [products, displayModes, searchQuery, filterCategory, statuses]);

  const pageCount = Math.max(1, Math.ceil(displayProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pagedProducts = displayProducts.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  useEffect(() => { setPage(0); }, [searchQuery, filterCategory, statuses, displayModes, selectedStoreId]);

  const displayModesDirty = displayModes.length !== savedDisplayModes.length
    || displayModes.some((mode, index) => mode !== savedDisplayModes[index]);
  const canReorder = canManageProductSettings && displayModes.length === 1 && displayModes[0] === 'all'
    && filterCategory !== '__uncat__' && statuses.length === 1 && statuses[0] === 'available';
  const canSaveDisplayOrder = canManageProductSettings && displayModesDirty && displayModes.length > 0
    && filterCategory !== '__uncat__'
    && statuses.length === 1 && statuses[0] === 'available'
    && searchQuery.trim() === '' && !reorderMode;

  const toggleStatus = (status: ProductStatusFilter) => {
    setStatuses(current => {
      if (current.includes(status)) return current.length === 1 ? current : current.filter(item => item !== status);
      return [...current, status];
    });
  };

  const toggleDisplayMode = (id: CustomerOrderMode) => {
    setDisplayModes(current => {
      if (current.includes(id)) return current.filter(mode => mode !== id);
      if (id === 'all') return [...current, id];
      const allIndex = current.indexOf('all');
      if (allIndex === -1) return [...current, id];
      const next = [...current];
      next.splice(allIndex, 0, id);
      return next;
    });
    setPage(0);
    setReorderMode(false);
  };

  const moveDisplayMode = (index: number, delta: number) => {
    setDisplayModes(current => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const resetBrowse = () => {
    setSearchQuery('');
    setFilterCategory('all');
    setDisplayModes([...savedDisplayModes]);
    setStatuses(['available']);
    setPage(0);
  };

  const filterActive = filterCategory !== 'all' || displayModes.length !== 1 || displayModes[0] !== 'all'
    || statuses.length !== 1 || statuses[0] !== 'available' || searchQuery.trim() !== '';

  const enterReorderMode = () => {
    if (!canManageProductSettings) return;
    setReorderList([...displayProducts].sort((a, b) => a.sortOrder - b.sortOrder));
    setReorderMode(true);
    setManageCustomerViewOpen(true);
  };
  const moveReorderItem = (index: number, delta: number) => {
    setReorderList(current => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };
  const saveReorder = async () => {
    if (!canManageProductSettings) return;
    setSavingOrder(true);
    try {
      await Promise.all(reorderList.map((p, i) => productsApi.update(p.id, { sortOrder: i, storeId })));
      await load(); setReorderMode(false);
    } finally { setSavingOrder(false); }
  };

  const saveDisplayOrder = async () => {
    if (!canSaveDisplayOrder) return;
    setSavingDisplayOrder(true);
    try {
      const scope = products.filter(product =>
        filterCategory === 'all' || product.categoryId === filterCategory);
      const active = scope.filter(product => getProductStatus(product) === 'available');
      const ordered = combineProductOrders(active, displayModes, { statuses: ['available'] });
      const orderedIds = new Set(ordered.map(product => product.id));
      const inactive = scope
        .filter(product => getProductStatus(product) !== 'available' && !orderedIds.has(product.id))
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      const orderedProducts = [...ordered, ...inactive];
      await Promise.all([
        ...orderedProducts.map((product, index) =>
          productsApi.update(product.id, { sortOrder: index, storeId })),
        settingsApi.update(
          { [CUSTOMER_DISPLAY_MODES_KEY]: JSON.stringify(displayModes) },
          customerViewSettingsStoreId,
        ),
      ]);
      setSavedDisplayModes([...displayModes]);
      await load();
      const scopeName = filterCategory === 'all'
        ? 'all products'
        : categories.find(category => category.id === filterCategory)?.name || 'this category';
      const modeLabel = displayModes
        .map(id => CUSTOMER_ORDER_MODES.find(mode => mode.id === id)?.label)
        .filter(Boolean)
        .join(' → ');
      showToast(`Saved ${modeLabel} order for ${scopeName}`);
    } finally { setSavingDisplayOrder(false); }
  };

  const cancelReorder = () => { setReorderMode(false); setReorderList([]); };

  useEffect(() => {
    if (!pendingArrange || loading) return;
    if (canReorder && displayProducts.length > 0) enterReorderMode();
    setPendingArrange(false);
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [pendingArrange, loading, canReorder, displayProducts.length]);

  // ── Product CRUD ──────────────────────────────────────────────────────────
  useEffect(() => {
    clearHeaderAction();
    return () => clearHeaderAction();
  }, []);

  const openEdit = (p: Product) => {
    if (!canManageProductSettings) return;
    if (p.isBundle) {
      void openComboEdit(p);
      return;
    }
    setEditing(p);
    setForm({
      name: p.name, localName: p.localName || '', searchAliases: p.searchAliases.join(', '), categoryId: p.categoryId || '',
      weightOptions: productOptionRows(p),
      description: p.description || '',
      availabilityStatus: p.availabilityStatus || (p.isAvailable ? 'available' : 'out_of_stock'),
      isOnDemand: p.isOnDemand === true,
      deliverInAmount: p.deliverInAmount ? String(p.deliverInAmount) : '',
      deliverInUnit: p.deliverInUnit || 'hours',
    });
    setEditorMode('edit');
  };

  const handleComboPhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      alert('Use a JPEG, PNG, or WebP image for the combo photo.');
      event.target.value = '';
      return;
    }
    setComboPhotoFile(file);
    setComboPhotoPreview(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!canManageProductSettings) return;
    const validOptions = form.weightOptions.filter(option =>
      isOptionPriceValid(option) && isOptionQtyValid(option) && option.unit.trim()
    );
    if (validOptions.length === 0) {
      alert('Add at least one option with a valid price.');
      return;
    }
    const labels = validOptions.map(optionLabel);
    const duplicateLabel = labels.find((label, index) => labels.indexOf(label) !== index);
    if (duplicateLabel) {
      alert(`“${duplicateLabel}” is added more than once. Give each option a different quantity or unit.`);
      return;
    }
    if (new Set(validOptions.map(option => unitFamily(option.unit))).size > 1) {
      alert('All options must use the same type of unit, for example only weight (g/kg) or only pieces.');
      return;
    }
    if (isOnDemandCategory) {
      if (!form.isOnDemand) {
        alert('On Demand category products require a delivery time.');
        return;
      }
      const amount = Number(form.deliverInAmount);
      if (!Number.isInteger(amount) || amount < 1 || amount > 365) {
        alert('Choose a delivery time between 1 and 365 hours or days.');
        return;
      }
    }
    setSaving(true);
    try {
      const defaultOption = validOptions.find(option => option.isDefault) || validOptions[0];
      const orderedOptions = [defaultOption, ...validOptions.filter(option => option !== defaultOption)];
      const allOptions = orderedOptions.map(option => ({
        label: optionLabel(option),
        price: parseFloat(option.price),
        discountPercent: optionDiscount(option),
        approxWeight: option.approxWeight.trim() || null,
      }));
      // The default option becomes the store listing's primary price/unit so
      // product cards and normal ordering keep working without the options list.
      const primary = allOptions[0];
      const data: Record<string, any> = {
        price: primary.price,
        unit: primary.label,
        approxWeight: primary.approxWeight,
        discountPercent: primary.discountPercent,
        weightOptions: allOptions.length > 1 ? allOptions : null,
        availabilityStatus: form.availabilityStatus,
        isAvailable: form.availabilityStatus === 'available',
      };
      data.isOnDemand = isOnDemandCategory;
      data.deliverInAmount = isOnDemandCategory ? Number(form.deliverInAmount) : null;
      data.deliverInUnit = isOnDemandCategory ? form.deliverInUnit : null;
      if (editing) await productsApi.update(editing.id, { ...data, storeId });
      setEditorMode('list'); setEditing(null); await load();
    } catch (err: any) {
      alert(`Failed to save: ${err?.response?.data?.error || err?.message}`);
    } finally { setSaving(false); }
  };

  const handleDelete = async (id: string) => {
    if (!canManageProductSettings) return;
    try {
      await productsApi.delete(id, storeId);
      setConfirmDeleteId(null);
      setConfirmDeleteProduct(null);
      setEditorMode('list');
      setShowComboModal(false);
      setEditingCombo(null);
      showToast('Product removed from this store');
      await load();
    } catch (err: any) {
      alert(`Failed to remove: ${err?.response?.data?.error || err?.message || 'Unknown error'}`);
    }
  };

  const comboCandidates = products.filter(product =>
    product.isCatalog && !product.isBundle && product.availabilityStatus === 'available'
  );
  const openCombo = () => {
    if (!canManageProductSettings) return;
    setEditingCombo(null);
    setComboName('');
    setComboLocalName('');
    setComboSearchAliases('');
    setComboCategoryId(categories[0]?.id || '');
    setComboPrice('');
    setComboUnit('1 combo');
    setComboPhotoFile(null);
    setComboPhotoPreview(null);
    setComboComponents([]);
    setShowComboModal(true);
  };
  const openComboEdit = async (combo: Product) => {
    if (!canManageProductSettings) return;
    try {
      const response = await productsApi.getBundleComponents(combo.id, storeId);
      const components = response.data.data || [];
      setEditingCombo(combo);
      setComboName(combo.name);
      setComboLocalName(combo.localName || '');
      setComboSearchAliases((combo.searchAliases || []).join(', '));
      setComboCategoryId(combo.categoryId || '');
      setComboPrice(String(combo.price));
      setComboUnit(combo.unit);
      setComboPhotoFile(null);
      setComboPhotoPreview(combo.photoUrl);
      setComboComponents(components.map((component: { productId: string; quantity: number; unit: string }) => ({
        productId: component.productId,
        quantity: String(component.quantity),
        unit: component.unit,
      })));
      setShowComboModal(true);
    } catch (error: any) {
      alert(error?.response?.data?.error || 'Could not load this combo');
    }
  };
  const saveCombo = async () => {
    if (!canManageProductSettings) return;
    if (!comboName.trim() || !comboCategoryId || !(parseFloat(comboPrice) >= 0) || !comboUnit.trim() || comboComponents.length < 2 || comboComponents.some(component => !component.productId || !(parseFloat(component.quantity) > 0) || !component.unit)) return;
    setComboSaving(true);
    try {
      let photoUrl: string | null = editingCombo?.photoUrl || null;
      let photoVariants = editingCombo?.photoVariants;
      let imageAssetIds: string[] | undefined;
      if (comboPhotoFile) {
        const upload = await productsApi.uploadPhoto(comboPhotoFile, undefined, 'product');
        photoUrl = upload.data.data.url;
        photoVariants = [upload.data.data.photoVariants];
        imageAssetIds = [upload.data.data.photoVariants.assetId];
      }
      const data = {
        storeId, name: comboName.trim(), localName: comboLocalName.trim() || null, searchAliases: parseSearchAliases(comboSearchAliases), categoryId: comboCategoryId, price: parseFloat(comboPrice), unit: comboUnit.trim(), photoUrl, photoVariants, imageAssetIds, availabilityStatus: 'available',
        bundleComponents: comboComponents.map(component => ({ productId: component.productId, quantity: parseFloat(component.quantity), unit: component.unit })),
      };
      if (editingCombo) await productsApi.update(editingCombo.id, data);
      else await productsApi.create(data);
      setShowComboModal(false);
      setEditingCombo(null);
      showToast(editingCombo ? 'Combo updated' : 'Combo created');
      await load();
    } catch (error: any) {
      alert(error?.response?.data?.error || 'Could not save this combo');
    } finally { setComboSaving(false); }
  };

  const setAvailability = async (p: Product, status: 'available' | 'out_of_stock' | 'hidden') => {
    if (!canManageProductSettings) return;
    await productsApi.update(p.id, { availabilityStatus: status, storeId } as any); await load();
  };

  const setCategoryAvailability = async (status: 'available' | 'out_of_stock' | 'hidden') => {
    if (!canManageProductSettings || filterCategory === 'all' || filterCategory === '__uncat__') return;
    const targets = products.filter(product => product.categoryId === filterCategory);
    if (!targets.length) return;
    await Promise.all(targets.map(product => productsApi.update(product.id, { availabilityStatus: status, storeId } as any)));
    await load();
  };

  // ── Restock (standalone sheet — kept for bulk restock from inventory page) ──
  const handleRestock = async () => {
    if (!restocking || !restockQty) return;
    setRestockSaving(true);
    try {
      await inventoryApi.restock(restocking.id, parseFloat(restockQty), restockNote, storeId, restockUnit, crypto.randomUUID());
      setRestocking(null); await load();
    } catch (e: any) { alert(e?.response?.data?.error || 'Failed to restock'); }
    finally { setRestockSaving(false); }
  };

  if (loading) return <PageSkeleton />;

  const saveOnDemandTiming = async (p: Product, amountRaw: string, unit: 'hours' | 'days') => {
    if (!canManageProductSettings) return;
    const amount = Number(amountRaw);
    if (!Number.isInteger(amount) || amount < 1 || amount > 365) return;
    if (p.deliverInAmount === amount && p.deliverInUnit === unit && p.isOnDemand === true) return;
    try {
      await productsApi.update(p.id, { isOnDemand: true, deliverInAmount: amount, deliverInUnit: unit, storeId } as any);
      await load();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Failed to save delivery time');
    }
  };

  // ── Product Row ───────────────────────────────────────────────────────────
  const ProductRow = ({ p, index }: { p: Product; index: number }) => {
    const cur = p.availabilityStatus || (p.isAvailable ? 'available' : 'out_of_stock');
    const s = stockStatus(p);
    const stockColor = s === 'out' ? 'text-red-600 dark:text-red-400'
      : s === 'low' ? 'text-amber-600 dark:text-amber-400'
      : 'text-emerald-600 dark:text-emerald-400';
    const availColor = cur === 'available'
      ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
      : cur === 'out_of_stock'
      ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
      : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400 border-gray-200 dark:border-slate-600';
    const cat = p.categoryId ? categories.find(c => c.id === p.categoryId) : undefined;
    const catSlug = String(cat?.slug || '').trim().toLowerCase();
    const catName = String(cat?.name || p.categoryName || '').trim().toLowerCase();
    const isOnDemandProduct = p.isOnDemand === true || catSlug === 'on-demand' || catSlug === 'on_demand' || catName === 'on demand' || catName === 'ondemand';

    return (
      <div
        onClick={() => { if (!reorderMode && canManageProductSettings) openEdit(p); }}
        className={`flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 transition-colors ${reorderMode ? 'select-none' : canManageProductSettings ? 'hover:bg-gray-50 dark:hover:bg-slate-700/50 cursor-pointer' : ''}`}
      >
        {reorderMode && (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-[10px] font-bold text-white">
            {index + 1}
          </span>
        )}

        <SmartImage
          src={p.photoUrl}
          alt={p.name}
          className="w-10 h-10 rounded-xl flex-shrink-0 border-2 border-emerald-200 bg-gray-100 dark:bg-slate-700"
          imgClassName="object-cover"
          fallback={
            <div className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-slate-700 flex items-center justify-center flex-shrink-0">
              <Package className="w-5 h-5 text-gray-300" />
            </div>
          }
        />

        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-white break-words">{p.name}</p>
          <p className="text-[10px] font-medium tabular-nums text-indigo-600 dark:text-indigo-300">{p.productCode}</p>
          {p.localName && <p className="text-xs text-gray-500 dark:text-slate-400 break-words">{p.localName}</p>}
          {p.description && <p className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-slate-400 line-clamp-1">{p.description}</p>}
          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
            {(() => { const price = getDiscountedPrice(p); return <span className="text-xs text-gray-500 dark:text-slate-400">{price < p.price ? (<><span className="line-through opacity-60">₹{p.price}</span>{' '}₹{price}</>) : `₹${price}`} / {p.unit}</span>; })()}
            {p.discountPercent > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-red-600 bg-red-50 dark:bg-red-900/20 dark:text-red-400 px-1.5 py-0.5 rounded-full">
                <Percent className="w-2.5 h-2.5" />{p.discountPercent}% off
              </span>
            )}
            {p.categoryName && (
              <span className="text-[10px] text-gray-500 dark:text-slate-400 bg-gray-100 dark:bg-slate-700 px-1.5 py-0.5 rounded-full">{p.categoryName}</span>
            )}
            {p.isBundle && (
              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 px-1.5 py-0.5 rounded-full">Combo</span>
            )}
            {isOnDemandProduct && !reorderMode && (
              <div className="flex items-center gap-1.5 flex-wrap mt-1" onClick={e => e.stopPropagation()}>
                <span className="text-[10px] font-semibold text-purple-700 dark:text-purple-300">On demand · Deliver in</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={p.deliverInAmount ?? ''}
                  placeholder="hrs/days"
                  disabled={!canManageProductSettings}
                  onChange={e => {
                    const raw = e.target.value;
                    if (raw === '') return;
                    setProducts(list => list.map(item => item.id === p.id ? { ...item, deliverInAmount: Number(raw), isOnDemand: true } : item));
                  }}
                  onBlur={e => { if (e.target.value) void saveOnDemandTiming(p, e.target.value, p.deliverInUnit || 'hours'); }}
                  className="h-6 w-16 rounded-md border border-purple-200 bg-white px-1.5 text-[10px] text-gray-900 focus:outline-none focus:border-purple-400 dark:border-purple-800 dark:bg-slate-800 dark:text-white disabled:opacity-60"
                />
                <select
                  value={p.deliverInUnit || 'hours'}
                  disabled={!canManageProductSettings}
                  onChange={e => {
                    const unit = e.target.value as 'hours' | 'days';
                    setProducts(list => list.map(item => item.id === p.id ? { ...item, deliverInUnit: unit, isOnDemand: true } : item));
                    if (p.deliverInAmount) void saveOnDemandTiming({ ...p, deliverInUnit: unit }, String(p.deliverInAmount), unit);
                  }}
                  className="h-6 rounded-md border border-purple-200 bg-white px-1 text-[10px] text-gray-900 focus:outline-none focus:border-purple-400 dark:border-purple-800 dark:bg-slate-800 dark:text-white disabled:opacity-60"
                >
                  <option value="hours">hours</option>
                  <option value="days">days</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {inventoryEnabled && !reorderMode && (
          <div className="flex-shrink-0 text-center min-w-[36px]">
            {p.stockQuantity !== null && p.stockUnit ? (
              <>
                <p className={`text-sm font-bold tabular-nums ${stockColor}`}>
                  {formatStock(p.stockQuantity, p.stockUnit)}
                </p>
              </>
            ) : (
              <p className="text-sm text-gray-500 dark:text-slate-400">—</p>
            )}
          </div>
        )}

        {!reorderMode && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <select value={cur} onChange={e => { e.stopPropagation(); setAvailability(p, e.target.value as any); }} onClick={e => e.stopPropagation()}
              disabled={!canManageProductSettings}
              className={`text-[11px] sm:text-xs border rounded-lg px-1 sm:px-1.5 py-1 focus:outline-none font-semibold disabled:opacity-60 disabled:cursor-not-allowed ${canManageProductSettings ? 'cursor-pointer' : ''} ${availColor}`}>
              <option value="available">✅ On</option>
              <option value="out_of_stock">⚠️ Out</option>
              <option value="hidden">👁 Hide</option>
            </select>
          </div>
        )}

        {reorderMode && (
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => moveReorderItem(index, -1)} disabled={index === 0}
              aria-label={`Move ${p.name} up`} title="Move up"
              className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:border-emerald-300 hover:text-emerald-600 disabled:opacity-30 disabled:cursor-not-allowed dark:border-slate-600 dark:text-slate-300">
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => moveReorderItem(index, 1)} disabled={index === reorderList.length - 1}
              aria-label={`Move ${p.name} down`} title="Move down"
              className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:border-emerald-300 hover:text-emerald-600 disabled:opacity-30 disabled:cursor-not-allowed dark:border-slate-600 dark:text-slate-300">
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const onDemandCategory = categories.find(c => c.id === form.categoryId);
  const onDemandCategorySlug = String(onDemandCategory?.slug || '').trim().toLowerCase();
  const onDemandCategoryName = String(onDemandCategory?.name || '').trim().toLowerCase();
  const isOnDemandCategory = onDemandCategorySlug === 'on-demand' || onDemandCategorySlug === 'on_demand'
    || onDemandCategoryName === 'on demand' || onDemandCategoryName === 'ondemand';

  return (
    <div className="space-y-4">
      {editorMode === 'list' && (<>

      {/* The zone-head store picker lives in the app header now, next to the
           page title — same place as the Inventory picker. */}

      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
        <input
          type="text" value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search products or code..."
          className="w-full pl-9 pr-8 py-2.5 text-sm border border-gray-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder:text-gray-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all"
        />
        {searchQuery && (
          <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2">
            <X className="w-4 h-4 text-gray-500 hover:text-gray-700" />
          </button>
        )}
      </div>

      {!canManageProductSettings && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
          Only the zone head store owner/manager or a super admin can change product settings. You can browse this list, but editing is locked.
        </div>
      )}

      <div className="page-card flex flex-wrap items-center gap-2 p-3">
        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Show</span>
        {([
          ['available', 'Active'],
          ['hidden', 'Hidden'],
          ['out_of_stock', 'Out of stock'],
        ] as Array<[ProductStatusFilter, string]>).map(([status, label]) => (
          <button key={status} onClick={() => toggleStatus(status)}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              statuses.includes(status)
                ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-400'
            }`}>
            <span className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${statuses.includes(status) ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-gray-300 dark:border-slate-600'}`}>
              {statuses.includes(status) && <Check className="h-2.5 w-2.5" />}
            </span>
            {label}
          </button>
        ))}
        {filterActive && (
          <button onClick={resetBrowse} className="ml-auto text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">Clear</button>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[{ id: 'all', name: 'All' }, ...categories, { id: '__uncat__', name: 'Uncategorised' }].map(category => (
          <button key={category.id} onClick={() => setFilterCategory(category.id)}
            className={`whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
              filterCategory === category.id
                ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:border-indigo-300'
            }`}>
            {category.name}
            <span className="ml-1.5 text-[10px] font-medium opacity-60">{categoryCounts[category.id] || 0}</span>
          </button>
        ))}
      </div>

      {canManageProductSettings && filterCategory !== 'all' && filterCategory !== '__uncat__' && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
          <span className="text-xs font-semibold text-gray-600 dark:text-slate-300">
            {categories.find(category => category.id === filterCategory)?.name || 'Category'}:
          </span>
          <button type="button" onClick={() => setCategoryAvailability('available')} className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-300">Make all available</button>
          <button type="button" onClick={() => setCategoryAvailability('hidden')} className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200 dark:bg-slate-700 dark:text-slate-200">Hide all</button>
          <button type="button" onClick={() => setCategoryAvailability('out_of_stock')} className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-100 dark:bg-amber-900/20 dark:text-amber-300">Mark all out of stock</button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {canManageProductSettings && (
          <button type="button" onClick={() => {
            if (manageCustomerViewOpen) setManageCustomerViewOpen(false);
            else { setDisplayModes([...savedDisplayModes]); setManageCustomerViewOpen(true); }
          }}
            aria-expanded={manageCustomerViewOpen} aria-controls="manage-customer-view"
            className="flex items-center gap-1.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-gray-600 dark:text-slate-300 hover:border-emerald-300 transition-colors">
            <GripVertical className="w-3.5 h-3.5" />
            Customer view
            {displayModes.length > 1 && (
              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300">
                {displayModes.length} modes
              </span>
            )}
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${manageCustomerViewOpen ? 'rotate-180' : ''}`} />
          </button>
        )}

        <div className="flex-1" />

        <button onClick={() => openCatalogBrowser('bulk')} disabled={!canManageProductSettings}
          className="hidden lg:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-400 hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold rounded-xl transition-colors">
          <BookOpen className="w-3.5 h-3.5" /> Bulk from Catalog
        </button>
        <button onClick={openCombo} disabled={!canManageProductSettings}
          className="hidden lg:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold rounded-xl transition-colors">
          <Plus className="w-3.5 h-3.5" /> Combo
        </button>
        <button onClick={handleDownloadExcel}
          className="hidden lg:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-400 hover:border-emerald-400 hover:text-emerald-600 text-xs font-semibold rounded-xl transition-colors">
          <Download className="w-3.5 h-3.5" /> Download Excel
        </button>
        <button onClick={() => openCatalogBrowser('bulk')} disabled={!canManageProductSettings}
          className="lg:hidden flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-400 hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
          <BookOpen className="w-3.5 h-3.5" /> Bulk from Catalog
        </button>
        <button onClick={openCombo} disabled={!canManageProductSettings}
          className="lg:hidden flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
          <Plus className="w-3.5 h-3.5" /> Combo
        </button>
        <button onClick={handleDownloadExcel}
          className="lg:hidden flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-400 hover:border-emerald-400 hover:text-emerald-600 transition-colors">
          <Download className="w-3.5 h-3.5" /> Excel
        </button>
      </div>

      {manageCustomerViewOpen && canManageProductSettings && (
        <div id="manage-customer-view" className="page-card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-gray-100 p-3 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-gray-900 dark:text-white">Customer display order</h2>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300">{zoneLabel}</span>
              </div>
              <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">Head store: {headStoreLabel} · Last saved: {describeCustomerModes(savedDisplayModes)}</p>
              <p className="mt-0.5 text-[11px] text-gray-500 dark:text-slate-400">This order is used by customer category and Fresh pages.</p>
            </div>
            <button onClick={saveDisplayOrder} disabled={!canSaveDisplayOrder || savingDisplayOrder}
              title={!displayModesDirty ? 'All customer view changes are saved' : !canSaveDisplayOrder ? 'Select active products, clear search, then save' : 'Save this order for customer category and Fresh pages'}
              className={`flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition-colors sm:w-auto ${displayModesDirty ? 'bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300 opacity-70 cursor-not-allowed'}`}>
              {savingDisplayOrder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {displayModesDirty ? 'Save order' : 'Saved'}
            </button>
          </div>

          <div className="grid gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Display modes</p>
                <span className="text-[10px] font-semibold text-gray-400">{displayModes.length} of {CUSTOMER_ORDER_MODES.length} selected</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {CUSTOMER_ORDER_MODES.map(mode => {
                  const selected = displayModes.includes(mode.id);
                  return (
                    <button key={mode.id} onClick={() => toggleDisplayMode(mode.id)} disabled={!canManageProductSettings}
                      className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                        selected
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                          : 'border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800 hover:border-emerald-300'
                      }`}>
                      <span className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${selected ? 'border-emerald-600 bg-emerald-500 text-white' : 'border-gray-300 dark:border-slate-600'}`}>
                        {selected && <Check className="h-2.5 w-2.5" />}
                      </span>
                      <span className="min-w-0">
                        <span className={`block truncate text-xs font-semibold ${selected ? 'text-emerald-800 dark:text-emerald-200' : 'text-gray-700 dark:text-slate-200'}`}>{mode.label}</span>
                        <span className="mt-0.5 block text-[10px] text-gray-500 dark:text-slate-400">{CUSTOMER_ORDER_HINTS[mode.id]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-900/40">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Priority</p>
                <span className="text-[10px] font-semibold text-gray-400">{displayModes.length} active</span>
              </div>
              {displayModes.length > 0 ? (
                <ol className="space-y-1.5">
                  {displayModes.map((id, index) => (
                    <li key={id} className="flex items-center gap-1.5 rounded-lg border border-gray-100 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-bold text-white">{index + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-gray-700 dark:text-slate-200">
                        {CUSTOMER_ORDER_MODES.find(mode => mode.id === id)?.label}
                      </span>
                      <button type="button" onClick={() => moveDisplayMode(index, -1)} disabled={index === 0 || !canManageProductSettings} className="rounded p-0.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700"><ArrowUp className="w-3 h-3" /></button>
                      <button type="button" onClick={() => moveDisplayMode(index, 1)} disabled={index === displayModes.length - 1 || !canManageProductSettings} className="rounded p-0.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700"><ArrowDown className="w-3 h-3" /></button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-lg border border-dashed border-gray-200 p-3 text-center text-[11px] text-gray-400 dark:border-slate-700">Pick at least one mode.</p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-gray-100 p-3 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
              <p className="text-[11px] leading-relaxed text-gray-500 dark:text-slate-400">
                Earlier modes win products that appear in more than one list. Manual is the fallback tail, and zone catalogs use this head-store order for products shared across stores. In Reorder mode, use the arrows on each row.
              </p>
            </div>
            {!reorderMode ? (
              <button onClick={enterReorderMode} disabled={!canReorder}
                title={!canReorder ? 'Use manual order with active products to reorder' : filterCategory === 'all' ? 'Reorder all products' : 'Reorder products in this category'}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 hover:border-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 sm:w-auto">
                <GripVertical className="w-3.5 h-3.5" /> Reorder
              </button>
            ) : (
              <div className="flex w-full gap-2 sm:w-auto">
                <button onClick={cancelReorder}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-500 hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 sm:flex-none">
                  <X className="w-3.5 h-3.5" /> Cancel
                </button>
                <button onClick={saveReorder} disabled={savingOrder || !canManageProductSettings}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50 sm:flex-none">
                  {savingOrder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Save Order
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {filterActive && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 dark:text-slate-400">
            {displayProducts.length} product{displayProducts.length !== 1 ? 's' : ''} shown
          </span>
          <button onClick={resetBrowse} className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline">Clear filters</button>
        </div>
      )}

      <div className={`page-card ${reorderMode ? 'pb-24 sm:pb-0' : ''}`}>
        {products.length === 0 ? (
          <div className="text-center py-16 text-gray-500">
            <Package className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm">No products yet. Add your first product.</p>
          </div>
        ) : reorderMode ? (
          <div className="divide-y divide-gray-100 dark:divide-slate-700">
            {reorderList.map((p, i) => <ProductRow key={p.id} p={p} index={i} />)}
          </div>
        ) : displayProducts.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            <Package className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm">No products match this filter.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-slate-700">
            {pagedProducts.map((p, i) => <ProductRow key={p.id} p={p} index={i} />)}
          </div>
        )}
        {!reorderMode && displayProducts.length > 0 && (
          <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 dark:border-slate-700">
            <span className="text-[11px] text-gray-500 dark:text-slate-400">
              {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, displayProducts.length)} of {displayProducts.length.toLocaleString('en-IN')}
            </span>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setPage(Math.max(0, safePage - 1))} disabled={safePage === 0}
                className="rounded-lg border border-gray-200 p-1.5 text-gray-600 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))} disabled={safePage >= pageCount - 1}
                className="rounded-lg border border-gray-200 p-1.5 text-gray-600 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Confirm delete (row) */}
      {confirmDeleteId && (
        <ConfirmDialog title="Remove from Store" message="Remove this product from this store only? The master catalog product remains unchanged." confirmLabel="Remove"
          onConfirm={async () => { await handleDelete(confirmDeleteId); }} onCancel={() => setConfirmDeleteId(null)} />
      )}

      <ToastContainer toasts={toasts} />

      {/* Double-confirm delete (modal) */}
      {confirmDeleteProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-sm p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Remove from Store?</p>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{confirmDeleteProduct.name}</p>
              </div>
            </div>
            <p className="text-xs text-gray-500 dark:text-slate-400 mb-4">
              This removes the product only from this store&apos;s list. It does not delete the master catalog product.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmDeleteProduct(null)}
                className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 rounded-xl hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors">
                Cancel
              </button>
              <button onClick={async () => { await handleDelete(confirmDeleteProduct.id); setConfirmDeleteProduct(null); }}
                className="flex-1 py-2.5 text-sm font-semibold text-white bg-red-500 rounded-xl hover:bg-red-600 transition-colors">
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      </>)}

      {editorMode === 'edit' && editing && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button onClick={() => { setEditorMode('list'); setEditing(null); }} className="px-3 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800">Back</button>
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Edit Product</p>
                <p className="text-[11px] text-gray-500 font-mono">{editing.productCode || '—'}</p>
              </div>
            </div>
            <div className="flex gap-2">
              {editing && <button onClick={() => setConfirmDeleteProduct(editing)} className="px-3 py-2 text-xs font-semibold rounded-xl border border-red-200 text-red-500 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-900/20">Remove from Store</button>}
              <button onClick={() => { setEditorMode('list'); setEditing(null); }} className="px-3 py-2 text-xs font-semibold rounded-xl bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200">Cancel</button>
              <button onClick={handleSave} disabled={saving || !form.weightOptions.some(option => isOptionPriceValid(option) && isOptionQtyValid(option) && option.unit.trim())} className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 text-white disabled:opacity-50 flex items-center gap-2">{saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}{saving ? 'Saving...' : 'Save Product'}</button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 p-5 space-y-5">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-[11px] text-indigo-800 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:text-indigo-300">
              Catalog details are view-only here. Ask a super admin to change them in Catalog.
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-[280px_1fr] gap-5">
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Product</p>
                <div className="w-full aspect-square max-w-[280px] rounded-2xl overflow-hidden bg-gray-100 dark:bg-slate-700 border border-gray-200 dark:border-slate-600">
                  {editing.photoUrl ? <img src={editing.photoUrl} alt={editing.name} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-gray-400"><Camera className="w-8 h-8" /></div>}
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-900 dark:text-white">{editing.name}</p>
                  <p className="text-[11px] font-mono text-gray-500">{editing.productCode || '—'}</p>
                </div>
                <a href="/inventory" className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">Manage stock in Inventory</a>
              </div>

              <div className="space-y-4">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Pricing &amp; Sizes</p>
                <div className="space-y-2">
                  {form.weightOptions.map((option, index) => {
                    const price = parseFloat(option.price);
                    const discount = optionDiscount(option);
                    const after = optionSellingPrice(option);
                    const label = optionLabel(option);
                    const units = UNITS.includes(option.unit) ? UNITS : [option.unit, ...UNITS];
                    const update = (patch: Partial<OptionRow>) => setForm(f => ({ ...f, weightOptions: f.weightOptions.map((row, i) => i === index ? { ...row, ...patch } : row) }));
                    return (
                      <div key={index} className={`rounded-xl border p-3 ${option.isDefault ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800 dark:bg-emerald-950/20' : 'border-gray-200 dark:border-slate-700'}`}>
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-gray-700 dark:text-slate-200">Option {index + 1}</span>
                            {option.isDefault ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"><Check className="h-2.5 w-2.5" /> Default</span> : <button type="button" onClick={() => setForm(f => ({ ...f, weightOptions: f.weightOptions.map((row, i) => ({ ...row, isDefault: i === index })) }))} className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:text-emerald-400">Set as default</button>}
                          </div>
                          {form.weightOptions.length > 1 && <button type="button" aria-label={`Remove option ${index + 1}`} onClick={() => setForm(f => { const next = f.weightOptions.filter((_, i) => i !== index); if (next.length && !next.some(row => row.isDefault)) next[0] = { ...next[0], isDefault: true }; return { ...f, weightOptions: next }; })} className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500"><Trash2 className="h-3.5 w-3.5" /></button>}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                          <div><label className="block text-[10px] font-medium text-gray-500 dark:text-slate-400 mb-1">Quantity</label><input type="number" min="0" step="0.5" value={option.qty} onChange={e => update({ qty: e.target.value })} className={inp} /></div>
                          <div><label className="block text-[10px] font-medium text-gray-500 dark:text-slate-400 mb-1">Unit</label><select value={option.unit} onChange={e => update({ unit: e.target.value })} className={inp}>{units.map(u => <option key={u} value={u}>{u}</option>)}</select></div>
                          <div><label className="block text-[10px] font-medium text-gray-500 dark:text-slate-400 mb-1">Price (₹)</label><input type="number" min="0" step="0.5" value={option.price} onChange={e => update({ price: e.target.value })} className={inp} /></div>
                          <div><label className="block text-[10px] font-medium text-gray-500 dark:text-slate-400 mb-1">Discount %</label><input type="number" min="0" max="100" step="1" value={option.discountPercent} onChange={e => update({ discountPercent: e.target.value })} className={inp} /></div>
                        </div>
                        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2">
                          <div><label className="block text-[10px] font-medium text-gray-500 dark:text-slate-400 mb-1">Approx. weight (optional)</label><input value={option.approxWeight} onChange={e => update({ approxWeight: e.target.value })} className={inp} placeholder="e.g. 200-300 g" /></div>
                          <div className="flex items-end justify-between gap-2 rounded-lg bg-white/70 px-2 py-2 text-[11px] dark:bg-slate-800/60"><span className="truncate text-gray-500 dark:text-slate-400">Shown as <span className="font-semibold text-gray-800 dark:text-slate-200">{label}</span></span><span className="flex shrink-0 items-baseline gap-1.5">{discount > 0 && Number.isFinite(price) && <span className="text-gray-400 line-through dark:text-slate-500">₹{price}</span>}<span className="font-bold text-gray-900 dark:text-white">₹{after}</span>{discount > 0 && <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">{discount}% off</span>}</span></div>
                        </div>
                      </div>
                    );
                  })}
                  <button type="button" onClick={() => setForm(f => ({ ...f, weightOptions: [...f.weightOptions, { qty: '1', unit: f.weightOptions[0]?.unit || 'kg', price: '', discountPercent: '0', approxWeight: '', isDefault: false }] }))} className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-300 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400"><Plus className="h-3.5 w-3.5" /> Add another size / option</button>
                </div>
                <div className="max-w-xs">
                  <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Availability</label>
                  <select value={form.availabilityStatus} onChange={e => setForm(f => ({ ...f, availabilityStatus: e.target.value as any }))} className={inp}><option value="available">✅ Available</option><option value="out_of_stock">⚠️ Out of Stock</option><option value="hidden">👁 Hide</option></select>
                </div>
                {isOnDemandCategory && (
                  <div className="rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/60 dark:bg-purple-950/20 p-3 space-y-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-purple-900 dark:text-purple-200 cursor-pointer">
                      <input type="checkbox" checked={form.isOnDemand} onChange={e => setForm(f => ({ ...f, isOnDemand: e.target.checked }))} className="accent-purple-600" />
                      On demand product
                    </label>
                    {form.isOnDemand && (
                      <div className="flex flex-wrap items-end gap-2 max-w-md">
                        <div className="w-24">
                          <label className="block text-[10px] font-medium text-purple-800 dark:text-purple-300 mb-1">Deliver in</label>
                          <input type="number" min={1} max={365} value={form.deliverInAmount} onChange={e => setForm(f => ({ ...f, deliverInAmount: e.target.value }))} className={inp} placeholder="2" />
                        </div>
                        <div className="w-28">
                          <label className="block text-[10px] font-medium text-purple-800 dark:text-purple-300 mb-1">Unit</label>
                          <select value={form.deliverInUnit} onChange={e => setForm(f => ({ ...f, deliverInUnit: e.target.value as 'hours' | 'days' }))} className={inp}>
                            <option value="hours">hours</option>
                            <option value="days">days</option>
                          </select>
                        </div>
                        <p className="text-[11px] text-purple-700 dark:text-purple-300 pb-2">Shown on the On demand page as &ldquo;Deliver in X {form.deliverInUnit}&rdquo;.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <details className="group rounded-xl border border-gray-200 dark:border-slate-700">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden"><span className="text-xs font-semibold text-gray-700 dark:text-slate-300">Catalog details <span className="font-normal text-gray-400 dark:text-slate-500">(read-only)</span></span><ChevronDown className="w-4 h-4 shrink-0 text-gray-400 transition-transform group-open:rotate-180" /></summary>
              <div className="space-y-2 border-t border-gray-100 px-3 py-3 dark:border-slate-700">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Product Code</label><input type="text" value={editing.productCode || ''} readOnly className={`${inp} cursor-not-allowed bg-gray-100 dark:bg-slate-700/60 font-mono`} /></div>
                  <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Name</label><input type="text" value={form.name} readOnly className={`${inp} cursor-not-allowed bg-gray-100 dark:bg-slate-700/60`} /></div>
                  <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Hindi Name</label><input type="text" value={form.localName} readOnly className={`${inp} cursor-not-allowed bg-gray-100 dark:bg-slate-700/60`} /></div>
                  <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Category</label><select value={form.categoryId} disabled className={`${inp} cursor-not-allowed bg-gray-100 dark:bg-slate-700/60`}><option value="">Uncategorised</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                </div>
                <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Search aliases</label><input type="text" value={form.searchAliases} readOnly className={`${inp} cursor-not-allowed bg-gray-100 dark:bg-slate-700/60`} /></div>
                <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Description</label><textarea value={form.description} readOnly className={`${inp} resize-none cursor-not-allowed bg-gray-100 dark:bg-slate-700/60`} rows={2} /></div>
              </div>
            </details>
          </div>
        </div>
      )}

      {showComboModal && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-slate-700">
              <div><h2 className="text-sm font-bold text-gray-900 dark:text-white">{editingCombo ? 'Edit Combo' : 'Create Combo'}</h2><p className="text-[11px] text-gray-500 mt-0.5">One customer product, with linked inventory deductions.</p></div>
              <div className="flex items-center gap-2">
                {editingCombo && (
                  <button onClick={() => { setConfirmDeleteProduct(editingCombo); setShowComboModal(false); }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 border border-red-200 dark:border-red-800 transition-colors">
                    <Trash2 className="w-3 h-3" /> Remove from Store
                  </button>
                )}
                <button onClick={() => setShowComboModal(false)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700"><X className="w-4 h-4 text-gray-500" /></button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-2">
              <div className="flex items-center gap-2.5">
                <label className="w-12 h-12 shrink-0 rounded-lg overflow-hidden border-2 border-dashed border-gray-300 dark:border-slate-600 flex items-center justify-center cursor-pointer bg-gray-50 dark:bg-slate-700">
                  {comboPhotoPreview ? <img src={comboPhotoPreview} alt="" className="w-full h-full object-cover" /> : <Camera className="w-5 h-5 text-gray-400" />}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleComboPhoto} />
                </label>
                <p className="text-[11px] text-gray-500 dark:text-slate-400">Add a separate combo image.</p>
              </div>
              <input value={comboName} onChange={event => setComboName(event.target.value)} className={inp} placeholder="Combo name" />
              <input value={comboLocalName} onChange={event => setComboLocalName(event.target.value)} className={inp} placeholder="Hindi / local name (optional)" maxLength={30} />
              <input value={comboSearchAliases} onChange={event => setComboSearchAliases(event.target.value)} className={inp} placeholder="Search aliases, separated by commas (optional)" />
              <select value={comboCategoryId} onChange={event => setComboCategoryId(event.target.value)} className={inp}><option value="">Choose a category</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
              <div className="grid grid-cols-2 gap-2"><input type="number" min="0" step="0.5" value={comboPrice} onChange={event => setComboPrice(event.target.value)} className={inp} placeholder="Selling price (₹)" /><input value={comboUnit} onChange={event => setComboUnit(event.target.value)} className={inp} placeholder="Quantity, e.g. 1 combo" /></div>
              <div className="space-y-2 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-xs font-bold text-gray-800 dark:text-slate-200">Combo items</p><p className="text-[10px] text-gray-500 dark:text-slate-400">Choose at least two available products. The quantity is deducted for every combo delivered.</p></div>
                  <button onClick={() => setComboComponents(items => [...items, { productId: '', quantity: '1', unit: '' }])} className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"><Plus className="h-3.5 w-3.5" /> Add item</button>
                </div>
                <div className="flex items-center justify-between border-t border-emerald-100 pt-2 text-[10px] font-semibold text-emerald-800 dark:border-emerald-900/50 dark:text-emerald-300">
                  <span>{comboComponents.length} item{comboComponents.length === 1 ? '' : 's'} added</span>
                  <span>{comboComponents.filter(component => component.productId).length} selected</span>
                </div>
                {comboComponents.length === 0 && (
                  <button onClick={() => setComboComponents([{ productId: '', quantity: '1', unit: '' }])} className="w-full rounded-lg border border-dashed border-emerald-300 bg-white px-3 py-4 text-left text-xs text-emerald-800 hover:border-emerald-500 dark:border-emerald-800 dark:bg-slate-800 dark:text-emerald-300">
                    <span className="block font-bold">Add the first combo item</span>
                    <span className="mt-0.5 block text-[10px] font-medium text-gray-500 dark:text-slate-400">Select a product, then set the quantity and deduction measure.</span>
                  </button>
                )}
                {comboComponents.map((component, index) => { const selected = products.find(product => product.id === component.productId); return <div key={index} className="rounded-lg bg-gray-50 dark:bg-slate-700/50 p-2 space-y-1.5"><select value={component.productId} onChange={event => { const product = products.find(candidate => candidate.id === event.target.value); setComboComponents(items => items.map((item, itemIndex) => itemIndex === index ? { ...item, productId: event.target.value, unit: product?.stockUnit || item.unit || 'pcs' } : item)); }} className={`${inp} py-2.5 font-medium`}><option value="">Select inventory product</option>{comboCandidates.filter(product => !comboComponents.some((item, itemIndex) => itemIndex !== index && item.productId === product.id)).map(product => <option key={product.id} value={product.id}>{product.name}{product.localName ? ` (${product.localName})` : ''}</option>)}</select>{selected && <div className="rounded-md bg-white dark:bg-slate-800 px-2.5 py-1.5"><p className="text-xs font-semibold text-gray-800 dark:text-slate-100">Selected: {selected.name}{selected.localName ? ` · ${selected.localName}` : ''}</p><p className="text-[10px] text-gray-500">Stock: {selected.stockQuantity === null || !selected.stockUnit ? 'Not tracked' : formatStock(selected.stockQuantity, selected.stockUnit)} · Unit: {selected.unit}</p></div>}<div className="flex items-center gap-2"><input value={component.quantity} onChange={event => setComboComponents(items => items.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item))} className={`${inp} flex-1 py-2`} inputMode="decimal" placeholder="Amount" /><select value={component.unit} onChange={event => setComboComponents(items => items.map((item, itemIndex) => itemIndex === index ? { ...item, unit: event.target.value } : item))} className={`${inp} w-24 py-2`} aria-label="Deduction measure"><option value="">Unit</option>{UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select><button onClick={() => setComboComponents(items => items.filter((_, itemIndex) => itemIndex !== index))} className="p-2 text-gray-400 hover:text-red-500" aria-label="Remove inventory product"><X className="w-4 h-4" /></button></div>{selected && <p className="text-[10px] text-gray-500 px-1">Deduct {component.quantity || '0'} {component.unit || 'units'} on delivery.</p>}</div>})}
              </div>
            </div>
            <div className="shrink-0 px-4 py-3 border-t border-gray-100 dark:border-slate-700 flex gap-3"><button onClick={() => setShowComboModal(false)} className="flex-1 py-2.5 text-sm font-semibold text-gray-600 bg-gray-100 dark:bg-slate-700 rounded-xl">Cancel</button><button onClick={saveCombo} disabled={comboSaving || !comboName.trim() || !comboCategoryId || !(parseFloat(comboPrice) >= 0) || !comboUnit.trim() || comboComponents.length < 2 || comboComponents.some(component => !component.productId || !(parseFloat(component.quantity) > 0) || !component.unit)} className="flex-1 py-2.5 text-sm font-semibold text-white bg-emerald-500 rounded-xl disabled:opacity-50">{comboSaving ? 'Saving...' : editingCombo ? 'Save Combo' : 'Create Combo'}</button></div>
          </div>
        </div>
      )}

      {/* ── Catalog Browser Modal ── */}
      {showCatalogBrowser && (
        <div className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => !bulkAdding && setShowCatalogBrowser(false)} />
          <div className="relative bg-white dark:bg-slate-800 w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700 flex-shrink-0">
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">
                  {catalogBrowserMode === 'bulk' ? 'Bulk Add from Catalog' : 'Browse Catalog'}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {catalogBrowserMode === 'bulk' ? 'Select products to add — set price & availability later' : 'Pick a product to auto-fill name & photo'}
                </p>
              </div>
              <button onClick={() => setShowCatalogBrowser(false)} className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-700">
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>

            {/* Search + category filter */}
            <div className="px-4 pt-3 pb-2 space-y-2 flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input type="text" value={catalogSearch} onChange={e => setCatalogSearch(e.target.value)}
                  placeholder="Search by name or code..." autoFocus
                  className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500" />
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                <button onClick={() => setCatalogCat('all')}
                  className={`flex-shrink-0 px-3 py-1 rounded-xl text-xs font-semibold transition-all ${catalogCat === 'all' ? 'bg-emerald-500 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-400'}`}>
                  All
                </button>
                {categories.map(cat => (
                  <button key={cat.id} onClick={() => setCatalogCat(cat.id)}
                    className={`flex-shrink-0 px-3 py-1 rounded-xl text-xs font-semibold transition-all ${catalogCat === cat.id ? 'bg-emerald-500 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-400'}`}>
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {catalogBrowserMode === 'bulk' && (
              <div className="px-4 pb-2 flex gap-2">
                <button type="button"
                  onClick={() => setCatalogSelected(new Set(catalogFiltered.map(item => item.id)))}
                  className="px-3 py-1 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 hover:bg-gray-200 dark:hover:bg-slate-600">
                  Select all{catalogCat !== 'all' ? ' in category' : ''}
                </button>
                <button type="button"
                  onClick={() => setCatalogSelected(new Set())}
                  className="px-3 py-1 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 hover:bg-gray-200 dark:hover:bg-slate-600">
                  Clear
                </button>
              </div>
            )}

            {/* Product list */}
            <div className="overflow-y-auto flex-1 px-4 pb-4">
              {catalogLoading ? (
                <div className="flex justify-center py-12"><div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" /></div>
              ) : catalogFiltered.length === 0 ? (
                <div className="text-center py-12 text-gray-500"><Package className="w-8 h-8 mx-auto mb-2 opacity-30" /><p className="text-sm">No products found.</p></div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {catalogFiltered.map(item => {
                    const isSelected = catalogSelected.has(item.id);
                    return (
                      <div key={item.id}
                        onClick={() => {
                          if (catalogBrowserMode === 'single') { pickFromCatalog(item); return; }
                          setCatalogSelected(s => { const n = new Set(s); n.has(item.id) ? n.delete(item.id) : n.add(item.id); return n; });
                        }}
                        className={`relative rounded-xl border overflow-hidden cursor-pointer transition-all ${
                          isSelected ? 'border-indigo-400 ring-2 ring-indigo-300 dark:ring-indigo-700' : 'border-gray-100 dark:border-slate-700 hover:border-emerald-300'
                        } bg-white dark:bg-slate-700`}>
                        <div className="aspect-square bg-gray-50 dark:bg-slate-600">
                          <SmartImage
                            src={item.photoUrl}
                            alt={item.name}
                            className="h-full w-full"
                            imgClassName="object-cover"
                            fallback={<div className="w-full h-full flex items-center justify-center text-2xl">🥦</div>}
                          />
                          {catalogBrowserMode === 'bulk' && (
                            <div className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${
                              isSelected ? 'bg-indigo-500 border-indigo-500' : 'bg-white/80 border-gray-300'
                            }`}>
                              {isSelected && <Check className="w-3 h-3 text-white" />}
                            </div>
                          )}
                        </div>
                        <div className="p-1.5">
                          <p className="text-[11px] font-semibold text-gray-900 dark:text-white line-clamp-2 leading-tight">{item.name}</p>
                          <p className="mt-0.5 text-[10px] font-medium tabular-nums text-indigo-600 dark:text-indigo-300">{item.productCode}</p>
                          {item.localName && <p className="text-[10px] text-gray-500 truncate">{item.localName}</p>}
                          {item.description && <p className="mt-0.5 text-[10px] leading-snug text-gray-500 dark:text-slate-400 line-clamp-2">{item.description}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bulk mode footer */}
            {catalogBrowserMode === 'bulk' && (
              <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-700 flex-shrink-0 flex gap-3">
                <button onClick={() => setShowCatalogBrowser(false)} disabled={bulkAdding}
                  className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 rounded-xl disabled:opacity-50">
                  Cancel
                </button>
                <button onClick={handleBulkAddFromCatalog} disabled={bulkAdding || catalogSelected.size === 0}
                  className="flex-1 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50 flex items-center justify-center gap-2 transition-colors">
                  {bulkAdding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {bulkAdding ? 'Adding...' : `Add ${catalogSelected.size || ''} product${catalogSelected.size !== 1 ? 's' : ''}`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Restock sheet */}
      {restocking && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => setRestocking(null)} />
          <div className="relative bg-white dark:bg-slate-800 w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl shadow-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Restock</p>
                <p className="text-xs text-gray-500 dark:text-slate-400">{restocking.name} · {restocking.unit} · <span className="text-emerald-600 dark:text-emerald-400 font-semibold">₹{restocking.price}</span></p>
              </div>
              <button onClick={() => setRestocking(null)} className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-700">
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>
            <div className="bg-gray-50 dark:bg-slate-700 rounded-xl px-4 py-3 mb-4 flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-slate-400">Current stock</span>
              <span className="text-sm font-bold text-gray-900 dark:text-white">
                {restocking.stockQuantity !== null && restocking.stockUnit ? formatStock(restocking.stockQuantity, restocking.stockUnit) : 'Not set'}
              </span>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Add quantity *</label>
                  <input type="number" value={restockQty} min="0.001" step="0.001"
                    onChange={e => setRestockQty(e.target.value)} className={inp} placeholder="e.g. 5" autoFocus />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Unit</label>
                  <select value={restockUnit} onChange={e => setRestockUnit(e.target.value)} className={inp}>
                    {STOCK_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>
              {restockQty && parseFloat(restockQty) > 0 && (
                <div className="bg-emerald-50 dark:bg-emerald-900/20 rounded-xl px-4 py-2.5 flex items-center justify-between">
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">New total</span>
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {formatStock((restocking.stockQuantity ?? 0) + parseFloat(restockQty), restockUnit)}
                  </span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1">Note (optional)</label>
                <input type="text" value={restockNote} onChange={e => setRestockNote(e.target.value)} className={inp} placeholder="e.g. New stock arrived" />
              </div>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setRestocking(null)} className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-50 dark:bg-slate-700 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-600 transition-colors">Cancel</button>
              <button onClick={handleRestock} disabled={restockSaving || !restockQty || parseFloat(restockQty) <= 0}
                className="flex-1 py-2.5 text-sm font-semibold text-white bg-emerald-500 rounded-xl hover:bg-emerald-600 disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                {restockSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Add Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Zone duplicate add popup */}
      {catalogConflicts.length > 0 && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-md p-5">
            <p className="text-sm font-bold text-gray-900 dark:text-white">Already selling in this zone</p>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1.5">
              One or more products are already mapped to another store in the same zone, so they cannot be added again.
            </p>
            <div className="mt-3 max-h-40 overflow-y-auto space-y-1.5">
              {catalogConflicts.map(conflict => (
                <div key={conflict.productId} className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2">
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">{conflict.storeName}</p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">Product already selling in this zone.</p>
                </div>
              ))}
            </div>
            <button onClick={() => setCatalogConflicts([])} className="mt-4 w-full py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors">
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
