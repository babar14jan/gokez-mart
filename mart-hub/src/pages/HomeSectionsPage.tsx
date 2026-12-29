import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, GripVertical, Pencil, Trash2, Eye, EyeOff, LayoutGrid, Copy, Search, X, ArrowUp, ArrowDown, Image, Sparkles, Package } from 'lucide-react';
import { homeSectionsApi, productsApi, categoriesApi, carouselApi } from '../services/api';
import { browseProducts, getDiscountedPrice } from '../utils/productBrowse';
import { getActiveStoreId } from '../utils/store';
import PageSkeleton from '../components/PageSkeleton';
import SmartImage from '../components/SmartImage';
import { ShelfAppearancePreview, TEMPLATE_OPTIONS, DEFAULT_APPEARANCE as PREVIEW_DEFAULT } from '../components/ShelfAppearancePreview';
import OnDemandManager from '../components/OnDemandManager';

const KINDS = [
  { key: 'manual', label: 'Hand-picked', hint: 'Curate exact products in a specific order.', icon: Sparkles, usesProducts: true, multiCategory: true },
  { key: 'category', label: 'Category shelf', hint: 'Show products from one or more categories, auto-sorted.', icon: LayoutGrid, usesProducts: false, multiCategory: true },
  { key: 'combo', label: 'Combos / Basket', hint: 'Mix products from different categories into one basket.', icon: Package, usesProducts: true, multiCategory: true },
  { key: 'deals', label: 'Deals', hint: 'Auto-show discounted products, biggest discount first.', icon: Package, usesProducts: false, multiCategory: true },
  { key: 'below_30', label: 'Below ₹30', hint: 'Auto-show active in-stock products under a price you choose.', icon: Package, usesProducts: false, multiCategory: true },
  { key: 'bestsellers', label: 'Bestsellers', hint: 'Top-selling products for this store in the last 30 days.', icon: Sparkles, usesProducts: false, multiCategory: true },
  { key: 'new_arrivals', label: 'New arrivals', hint: 'Curate exact products in a specific order (hand-picked).', icon: Sparkles, usesProducts: true, multiCategory: false },
  { key: 'banner', label: 'Banner', hint: 'Promo image with text, CTA and an optional featured product.', icon: Image, usesProducts: false, multiCategory: false },
  { key: 'promo_banner', label: 'Promo banner card', hint: '16:5 card with gradient, up to 3 featured products and a Shop now button. Add multiple for an autoplay slideshow.', icon: Image, usesProducts: false, multiCategory: false },
  { key: 'referral_banner', label: 'Refer & Earn banner', hint: 'Refer & Earn banner with share/code for logged-in customers.', icon: Image, usesProducts: false, multiCategory: false },
  { key: 'category_tiles', label: 'Shop by categories', hint: '3 wide cards per line with 4 product photos each. Add multiple sections, hide any, or toggle “See all”.', icon: LayoutGrid, usesProducts: false, multiCategory: true },
  { key: 'fresh', label: 'Fresh page', hint: 'Choose the Fresh tabs (categories) and how products display.', icon: LayoutGrid, usesProducts: false, multiCategory: true },
] as const;

const PROMO_BACKGROUNDS = [
  { key: 'gokez', label: 'Gokez gold', gradient: 'linear-gradient(120deg, #FFD34D 0%, #FF8A3D 100%)', textColor: '#1B2B1A', buttonBgColor: '#FFFFFF', buttonTextColor: '#1B2B1A' },
  { key: 'forest', label: 'Forest', gradient: 'linear-gradient(120deg, #1F7A4A 0%, #0E4B2E 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#14532D' },
  { key: 'sunset', label: 'Sunset', gradient: 'linear-gradient(120deg, #FF6B35 0%, #C83E1D 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#9A3412' },
  { key: 'berry', label: 'Berry', gradient: 'linear-gradient(120deg, #6D28D9 0%, #DB2777 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#6B21A8' },
  { key: 'ocean', label: 'Ocean', gradient: 'linear-gradient(120deg, #0EA5E9 0%, #1D4ED8 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#1E40AF' },
  { key: 'midnight', label: 'Midnight', gradient: 'linear-gradient(120deg, #1E293B 0%, #0F172A 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFD34D', buttonTextColor: '#1B2B1A' },
  { key: 'mint', label: 'Mint', gradient: 'linear-gradient(120deg, #D1FAE5 0%, #6EE7B7 100%)', textColor: '#123524', buttonBgColor: '#FFFFFF', buttonTextColor: '#123524' },
  { key: 'cream', label: 'Cream', gradient: 'linear-gradient(120deg, #FFF7DD 0%, #FFE3A3 100%)', textColor: '#3B2A10', buttonBgColor: '#1F7A4A', buttonTextColor: '#FFFFFF' },
];

function PromoCardPreview({ form, featuredProducts }: { form: FormState; featuredProducts: any[] }) {
  const preset = PROMO_BACKGROUNDS.find(b => b.key === form.backgroundStyle) || PROMO_BACKGROUNDS[0];
  const gradient = form.backgroundStyle === 'custom'
    ? `linear-gradient(120deg, ${form.backgroundFrom} 0%, ${form.backgroundTo} 100%)`
    : preset.gradient;
  const textColor = form.textColor || (form.imageUrl ? '#FFFFFF' : preset.textColor);
  const buttonBg = form.buttonBgColor || preset.buttonBgColor;
  const buttonText = form.buttonTextColor || preset.buttonTextColor;
  const isReferral = form.kind === 'referral_banner';
  const buttonLabel = form.buttonText || (isReferral ? 'Share' : 'Shop now');

  return (
    <div className="relative w-full overflow-hidden rounded-2xl" style={{ aspectRatio: form.aspectRatio || '16/5' }}>
      {form.imageUrl ? (
        <img src={form.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0" style={{ background: isReferral ? 'linear-gradient(120deg, #1F7A4A 0%, #0E4B2E 100%)' : gradient }} />
      )}
      <div className="absolute inset-0 flex items-center justify-between gap-2 px-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="line-clamp-2 text-sm font-bold leading-tight drop-shadow-sm sm:text-base" style={{ color: isReferral ? '#FFFFFF' : textColor }}>
              {form.title || (isReferral ? 'Refer & Earn' : 'Promo title')}
            </p>
            {isReferral && <span className="rounded-full bg-amber-400 px-2.5 py-0.5 font-mono text-xs font-bold text-black">Code: SHH657</span>}
          </div>
          {form.subtitle && <p className="mt-0.5 line-clamp-2 text-xs leading-snug drop-shadow-sm sm:text-sm" style={{ color: isReferral ? '#FFFFFF' : textColor, opacity: 0.9 }}>{form.subtitle}</p>}
          {!isReferral && <span className="mt-1.5 inline-block whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-bold shadow sm:mt-2 sm:rounded-lg sm:px-3 sm:py-1.5 sm:text-xs" style={{ backgroundColor: buttonBg, color: buttonText }}>{buttonLabel}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {isReferral && <span className="whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-bold shadow sm:rounded-lg sm:px-3 sm:py-1.5 sm:text-xs" style={{ backgroundColor: '#FFFFFF', color: '#14532D' }}>{buttonLabel}</span>}
          {!isReferral && featuredProducts.length > 0 && (
            <div className="flex items-center">
              {[...featuredProducts].reverse().map((p: any, index: number) => (
                <SmartImage key={p.id} src={p.photoUrl} alt={p.name} className={`h-11 w-11 rounded-lg border-2 border-white object-cover shadow-md sm:h-16 sm:w-16 ${index > 0 ? '-ml-3 sm:-ml-4' : ''}`} imgClassName="object-cover" fallback={<div className="h-11 w-11 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CategoryTilesPreview({ form, categories, products }: { form: FormState; categories: any[]; products: any[] }) {
  const activeProducts = products.filter((p: any) => p.availabilityStatus !== 'hidden');
  const byId = new Map(activeProducts.map((p: any) => [p.id, p]));
  const categoryOrder = new Map(categories.map((c: any, i: number) => [String(c.slug).toLowerCase(), i]));
  const slugs = [...(form.categorySlugs.length
    ? form.categorySlugs
    : categories.map((c: any) => c.slug))]
    .sort((a: string, b: string) => (categoryOrder.get(String(a).toLowerCase()) ?? Infinity) - (categoryOrder.get(String(b).toLowerCase()) ?? Infinity));
  const shown = slugs
    .map((slug: string) => categories.find((c: any) => String(c.slug).toLowerCase() === String(slug).toLowerCase()))
    .filter(Boolean)
    .map((cat: any) => {
      const pickedIds = form.categoryTileProducts[cat.slug] || [];
      const picked = (pickedIds.length
        ? pickedIds.map((id: string) => byId.get(id))
        : activeProducts.filter((p: any) => p.categoryId === cat.id)).filter(Boolean).slice(0, 4);
      return picked.length ? { cat, picked } : null;
    })
    .filter(Boolean)
    .slice(0, form.categorySlugs.length ? undefined : (Number(form.limit) > 0 ? Number(form.limit) : 8));
  return (
    <div className="rounded-xl border border-gray-200 dark:border-slate-700 p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-gray-700 dark:text-slate-300">Preview — 3 cards per row</p>
        {form.viewAllStyle === 'button' && <span className="rounded-md border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-600 dark:border-slate-600 dark:text-slate-300">See all</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {shown.map((tile: any) => {
          const cat = tile.cat;
          const slots = Array.from({ length: 4 }, (_, i) => tile.picked[i]?.photoUrl || null);
          return (
            <div key={cat.id} className="relative flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-[18px] bg-gradient-to-b from-white to-slate-50 p-1.5 text-center shadow-[0_4px_0_#E2E8F0,0_8px_14px_rgba(15,23,42,0.12)] ring-1 ring-black/5">
              <span aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 top-0.5 h-0.5 rounded-full bg-white/80 blur-[1px]" />
              <div className="grid aspect-square w-full grid-cols-2 grid-rows-2 gap-0.5">
                {slots.map((url, i) => (
                  <span key={i} className="relative overflow-hidden rounded-lg bg-white shadow-[0_2px_0_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] ring-1 ring-black/5">
                    {url
                      ? <img src={url} alt="" className="h-full w-full object-cover" />
                      : <span className="flex h-full w-full items-center justify-center bg-slate-50 text-sm" aria-hidden="true">{i === 0 ? (cat.icon || '🛒') : ''}</span>}
                    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-white/20 to-transparent" />
                  </span>
                ))}
              </div>
              <span className="w-full break-words px-1 text-[10px] font-bold leading-tight text-slate-900">{cat.name}</span>
            </div>
          );
        })}
        {shown.length === 0 && <p className="text-[11px] text-amber-600">No categories match.</p>}
      </div>
    </div>
  );
}

type KindKey = typeof KINDS[number]['key'];

interface ShelfAppearanceForm {
  enabled: boolean;
  template: 'classic' | 'botanical' | 'soft_curved' | 'festive';
  backgroundColor: string;
  backgroundImageUrl: string;
  backgroundFit: 'contain' | 'cover';
  primaryColor: string;
  secondaryColor: string;
  titleColor: string;
  subtitleColor: string;
  borderStyle: 'none' | 'soft' | 'solid';
  cornerRadius: string;
  intensity: 'subtle' | 'medium' | 'prominent';
}

const DEFAULT_APPEARANCE: ShelfAppearanceForm = {
  enabled: false,
  template: 'classic',
  backgroundColor: '#f6fbf7',
  backgroundImageUrl: '',
  backgroundFit: 'contain',
  primaryColor: '#1f7a4a',
  secondaryColor: '#b8dfc7',
  titleColor: '#123524',
  subtitleColor: '#4b6357',
  borderStyle: 'soft',
  cornerRadius: '20',
  intensity: 'medium',
};

interface FormState {
  kind: KindKey;
  title: string;
  subtitle: string;
  categorySlugs: string[];
  productIds: string[];
  productId: string;
  featuredProductIds: string[];
  excludeProductIds: string[];
  limit: string;
  maxPrice: string;
  columns: '' | '2' | '3' | '4';
  layout: '' | 'row' | 'grid' | 'hero' | 'tiles';
  isEnabled: boolean;
  badge: string;
  fallback: 'none' | 'bestsellers' | 'new_arrivals';
  sort: 'catalogue' | 'discount' | 'price_asc' | 'price_desc' | 'newest' | 'bestselling';
  imageUrl: string;
  buttonText: string;
  searchKeyword: string;
  categoryTileProducts: Record<string, string[]>;
  aspectRatio: string;
  buttonColor: string;
  backgroundStyle: string;
  backgroundFrom: string;
  backgroundTo: string;
  textColor: string;
  buttonBgColor: string;
  buttonTextColor: string;
  href: string;
  alt: string;
  visibilityRule: string;
  viewAllStyle: 'button' | 'bar' | 'none';
  titleAlign: 'left' | 'center';
  appearance: ShelfAppearanceForm;
}

const emptyForm = (k: KindKey): FormState => ({
  kind: k, title: k === 'fresh' ? 'Fresh' : (k === 'referral_banner' ? 'Refer & Earn' : k === 'promo_banner' ? '' : k === 'below_30' ? 'Below ₹30' : (KINDS.find(x => x.key === k)?.label || k)), subtitle: '',
  categorySlugs: k === 'fresh' ? ['vegetables'] : [], productIds: [], productId: '', featuredProductIds: [], excludeProductIds: [],
  limit: k === 'below_30' ? '30' : (k === 'category_tiles' ? '8' : ''), maxPrice: '30', columns: '', layout: '', isEnabled: true, badge: '',
  fallback: 'none', sort: 'catalogue',
  imageUrl: '', buttonText: k === 'promo_banner' ? 'Shop now' : (k === 'referral_banner' ? 'Share' : ''), searchKeyword: '', categoryTileProducts: {}, href: '', alt: '', visibilityRule: 'always', aspectRatio: '16/5', buttonColor: 'white',
  backgroundStyle: 'gokez', backgroundFrom: '#FFD34D', backgroundTo: '#FF8A3D', textColor: '', buttonBgColor: '', buttonTextColor: '',
  viewAllStyle: 'button',
  titleAlign: 'left',
  appearance: { ...DEFAULT_APPEARANCE },
});

const inp = "w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40";

export default function HomeSectionsPage() {
  const navigate = useNavigate();
  const storeId = getActiveStoreId();
  const [sections, setSections] = useState<any[]>([]);
  const [onDemandSections, setOnDemandSections] = useState<any[]>([]);
  const [tab, setTab] = useState<'shelves' | 'on_demand'>('shelves');
  const [categories, setCategories] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm('manual'));
  const [productSearch, setProductSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [showGallery, setShowGallery] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [tilePickerSlug, setTilePickerSlug] = useState('');
  const [tilePickerSearch, setTilePickerSearch] = useState('');

  const load = async () => {
    try {
      const [sr, cr, pr] = await Promise.all([
        homeSectionsApi.getAll(storeId),
        categoriesApi.getAll().catch(() => ({ data: { data: [] } })),
        productsApi.getAll(storeId).catch(() => ({ data: { data: [] } })),
      ]);
      const all = sr.data.data || [];
      setSections(all.filter((s: any) => s.kind !== 'on_demand'));
      setOnDemandSections(all.filter((s: any) => s.kind === 'on_demand'));
      setCategories(cr.data.data || []);
      setProducts(pr.data.data || []);
    } catch {} finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleImageUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingImage(true);
    try {
      const res: any = await carouselApi.uploadImage(file, 'banner');
      const url = res?.data?.data?.url || res?.data?.url || res?.data?.data?.photoUrl;
      if (url) setForm((f: any) => ({ ...f, imageUrl: url }));
      else alert('Upload failed');
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Upload failed');
    } finally {
      setUploadingImage(false);
    }
  };

  const openCreate = (kind?: KindKey) => {
    const k = kind || 'manual';
    // The Fresh page is one config per store — edit the existing row instead of
    // creating a duplicate.
    if (k === 'fresh') {
      const existing = sections.find((s: any) => (s.kind || s.sectionKey) === 'fresh');
      if (existing) { openEdit(existing); return; }
    }
    setEditing(null);
    setProductSearch('');
    setForm(emptyForm(k));
    setShowGallery(false);
    setPreviewOpen(false);
    setTilePickerSlug('');
    setTilePickerSearch('');
    setShowModal(true);
  };

  const openEdit = (s: any) => {
    setEditing(s);
    setProductSearch('');
    const cfg = s.config || {};
    const slugs = Array.isArray(cfg.categorySlugs) && cfg.categorySlugs.length ? cfg.categorySlugs : (cfg.categorySlug ? [cfg.categorySlug] : []);
    setForm({
      kind: s.kind || s.sectionKey || 'manual',
      title: s.title || '',
      subtitle: s.subtitle || '',
      categorySlugs: slugs,
      productIds: Array.isArray(cfg.productIds) ? cfg.productIds : [],
      productId: cfg.productId || '',
      featuredProductIds: (Array.isArray(cfg.featuredProductIds) && cfg.featuredProductIds.length
        ? cfg.featuredProductIds : (cfg.productId ? [cfg.productId] : [])).slice(0, 3),
      excludeProductIds: Array.isArray(cfg.excludeProductIds) ? cfg.excludeProductIds : [],
      limit: cfg.limit != null ? String(cfg.limit) : '',
      maxPrice: cfg.maxPrice != null ? String(cfg.maxPrice) : '30',
      columns: cfg.columns != null ? String(cfg.columns) as FormState['columns'] : '',
      layout: s.layout || cfg.layout || '',
      isEnabled: s.isEnabled !== false,
      badge: s.badge || '',
      fallback: cfg.fallback || 'none',
      sort: cfg.sort || 'catalogue',
      imageUrl: cfg.imageUrl || '',
      buttonText: cfg.buttonText || (cfg as any).cta || '',
      searchKeyword: cfg.searchKeyword || '',
      categoryTileProducts: cfg.categoryTileProducts || {},
      href: cfg.href || '',
      alt: cfg.alt || '',
      visibilityRule: s.visibilityRule || 'always',
      aspectRatio: cfg.aspectRatio || '16/5',
      buttonColor: cfg.buttonColor || 'white',
      backgroundStyle: cfg.backgroundStyle || 'gokez',
      backgroundFrom: cfg.backgroundFrom || '#FFD34D',
      backgroundTo: cfg.backgroundTo || '#FF8A3D',
      textColor: cfg.textColor || '',
      buttonBgColor: cfg.buttonBgColor || '',
      buttonTextColor: cfg.buttonTextColor || '',
      viewAllStyle: cfg.viewAllStyle === 'bar' || cfg.viewAllStyle === 'none' ? cfg.viewAllStyle : 'button',
      titleAlign: cfg.titleAlign === 'center' ? 'center' : 'left',
      appearance: {
        enabled: cfg.appearance?.enabled === true,
        template: cfg.appearance?.template || 'classic',
        backgroundColor: cfg.appearance?.backgroundColor || '#f6fbf7',
        backgroundImageUrl: cfg.appearance?.backgroundImageUrl || '',
        backgroundFit: cfg.appearance?.backgroundFit === 'cover' ? 'cover' : 'contain',
        primaryColor: cfg.appearance?.primaryColor || '#1f7a4a',
        secondaryColor: cfg.appearance?.secondaryColor || '#b8dfc7',
        titleColor: cfg.appearance?.titleColor || '#123524',
        subtitleColor: cfg.appearance?.subtitleColor || '#4b6357',
        borderStyle: cfg.appearance?.borderStyle || 'soft',
        cornerRadius: String(cfg.appearance?.cornerRadius ?? 20),
        intensity: cfg.appearance?.intensity || 'medium',
      },
    });
    setShowGallery(false);
    setPreviewOpen(false);
    setTilePickerSlug('');
    setTilePickerSearch('');
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.title.trim()) { alert('A section title is required'); return; }
    setSaving(true);
    try {
      const limitNum = form.limit.trim() ? Number(form.limit.trim()) : null;
      const data: any = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        isEnabled: form.isEnabled,
        layout: form.layout || (form.kind === 'fresh' ? 'grid' : 'row'),
        badge: form.badge.trim() || null,
        visibilityRule: form.visibilityRule || 'always',
        config: {
          categorySlugs: form.categorySlugs,
          productIds: form.kind === 'fresh' ? [] : form.productIds,
          productId: (form.kind === 'banner' || form.kind === 'promo_banner') ? (form.productId || null) : null,
          featuredProductIds: form.kind === 'promo_banner' ? form.featuredProductIds.slice(0, 3) : undefined,
          excludeProductIds: form.kind === 'fresh' ? [] : form.excludeProductIds,
          limit: limitNum != null && Number.isFinite(limitNum) ? limitNum : null,
          maxPrice: form.kind === 'below_30' && Number(form.maxPrice) > 0 ? Number(form.maxPrice) : null,
          columns: form.columns ? Number(form.columns) : null,
          fallback: form.fallback,
          sort: form.sort,
      imageUrl: (form.imageUrl||'').trim() || null,
      href: form.kind === 'promo_banner' ? null : ((form.href||'').trim() || null),
      alt: (form.alt||'').trim() || null,
      buttonText: ((form as any).buttonText||'').trim() || null,
      searchKeyword: form.kind === 'promo_banner' ? (form.searchKeyword||'').trim() || null : undefined,
      categoryTileProducts: form.kind === 'category_tiles' ? Object.fromEntries(
        Object.entries(form.categoryTileProducts || {})
          .map(([slug, ids]) => [String(slug).toLowerCase(), (ids || []).slice(0, 4)])
          .filter(([, ids]) => (ids as string[]).length > 0)
      ) : undefined,
      aspectRatio: (form as any).aspectRatio || '16/5',
      buttonColor: (form as any).buttonColor || 'white',
      backgroundStyle: form.kind === 'promo_banner' ? form.backgroundStyle : undefined,
      backgroundFrom: form.kind === 'promo_banner' && form.backgroundStyle === 'custom' ? form.backgroundFrom : undefined,
      backgroundTo: form.kind === 'promo_banner' && form.backgroundStyle === 'custom' ? form.backgroundTo : undefined,
      textColor: form.kind === 'promo_banner' ? (form.textColor || undefined) : undefined,
      buttonBgColor: form.kind === 'promo_banner' ? (form.buttonBgColor || undefined) : undefined,
      buttonTextColor: form.kind === 'promo_banner' ? (form.buttonTextColor || undefined) : undefined,
      viewAllStyle: form.viewAllStyle || 'button',
      titleAlign: form.titleAlign || 'left',
      appearance: {
        enabled: form.appearance.enabled === true,
        template: form.appearance.template,
        backgroundColor: form.appearance.backgroundColor,
        backgroundImageUrl: form.appearance.backgroundImageUrl.trim() || null,
        backgroundFit: form.appearance.backgroundFit === 'cover' ? 'cover' : 'contain',
        primaryColor: form.appearance.primaryColor,
        secondaryColor: form.appearance.secondaryColor,
        titleColor: form.appearance.titleColor,
        subtitleColor: form.appearance.subtitleColor,
        borderStyle: form.appearance.borderStyle,
        cornerRadius: Math.max(0, Math.min(32, Number(form.appearance.cornerRadius) || 20)),
        intensity: form.appearance.intensity,
      },
    },
      };
      if (editing) await homeSectionsApi.update(storeId, editing.id, data);
      else await homeSectionsApi.create(storeId, { ...data, kind: form.kind });
      setShowModal(false);
      await load();
    } catch (e: any) { alert(e?.response?.data?.error || 'Failed to save'); }
    finally { setSaving(false); }
  };

  const toggleEnabled = async (s: any) => {
    await homeSectionsApi.update(storeId, s.id, { isEnabled: !s.isEnabled });
    await load();
  };

  const duplicate = async (s: any) => {
    if ((s.kind || s.sectionKey) === 'fresh') {
      alert('Only one Fresh page config is allowed. Edit the existing one instead.');
      return;
    }
    await homeSectionsApi.duplicate(storeId, s.id);
    await load();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this section? The storefront will stop showing it.')) return;
    await homeSectionsApi.delete(storeId, id);
    await load();
  };

  const handleDragEnd = async () => {
    if (dragging === null || dragOver === null || dragging === dragOver) { setDragging(null); setDragOver(null); return; }
    const reordered = [...sections];
    const [moved] = reordered.splice(dragging, 1);
    reordered.splice(dragOver, 0, moved);
    setSections(reordered);
    setDragging(null); setDragOver(null);
    await homeSectionsApi.reorder(storeId, reordered.map((s: any) => s.id));
  };

  const toggleProduct = (id: string) => {
    setForm(f => f.productIds.includes(id)
      ? { ...f, productIds: f.productIds.filter((productId: string) => productId !== id) }
      : { ...f, productIds: [...f.productIds, id] });
  };
  const moveProduct = (id: string, dir: -1 | 1) => {
    setForm(f => {
      const ids = [...f.productIds];
      const i = ids.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ids.length) return f;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      return { ...f, productIds: ids };
    });
  };
  const toggleSlug = (slug: string) => {
    setForm(f => f.categorySlugs.includes(slug)
      ? { ...f, categorySlugs: f.categorySlugs.filter(s => s !== slug) }
      : { ...f, categorySlugs: [...f.categorySlugs, slug] });
  };
  const moveSlug = (slug: string, dir: -1 | 1) => {
    setForm(f => {
      const slugs = [...f.categorySlugs];
      const i = slugs.indexOf(slug);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= slugs.length) return f;
      [slugs[i], slugs[j]] = [slugs[j], slugs[i]];
      return { ...f, categorySlugs: slugs };
    });
  };

  if (loading) return <PageSkeleton />;

  const activeKind = KINDS.find(k => k.key === form.kind);
  const selectedProducts = form.productIds.map((id: string) => products.find((product: any) => product.id === id)).filter(Boolean);
  const selectedBannerProduct = form.productId ? products.find((product: any) => product.id === form.productId) : null;
  const selectedFeatureProducts = form.featuredProductIds
    .map((id: string) => products.find((product: any) => product.id === id))
    .filter(Boolean) as any[];
  const filteredProducts = products
    .filter((product: any) => (product.name || '').toLowerCase().includes(productSearch.trim().toLowerCase()))
    .slice(0, 80);
  const previewCategoryIds = new Set(categories.filter((c: any) => form.categorySlugs.includes(c.slug)).map((c: any) => c.id));
  const previewSource = form.categorySlugs.length
    ? products.filter((product: any) => product.categoryId && previewCategoryIds.has(product.categoryId))
    : products;
  const below30Limit = Number(form.limit) > 0 ? Math.min(Number(form.limit), 60) : 30;
  const below30Price = Number(form.maxPrice) > 0 ? Number(form.maxPrice) : 30;
  const below30Preview = form.kind === 'below_30'
    ? browseProducts(previewSource, {
        statuses: ['available'],
        preset: 'below30',
        maxDiscountedPrice: below30Price,
        sort: 'price_asc',
        excludedIds: form.excludeProductIds,
        limit: below30Limit,
      })
    : [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 px-4 py-3">
        <p className="text-xs text-emerald-800 dark:text-emerald-300">
          Home Builder — drag shelves to reorder. Add unlimited shelves, mix categories and products, and control what appears on the customer home page.
        </p>
      </div>

      <div className="flex gap-2 border-b border-gray-100 dark:border-slate-700">
        <button onClick={() => setTab('shelves')} className={`px-4 py-2 text-xs font-semibold rounded-t-xl ${tab === 'shelves' ? 'text-emerald-600 border-b-2 border-emerald-500' : 'text-gray-500'}`}>Home shelves</button>
        <button onClick={() => setTab('on_demand')} className={`px-4 py-2 text-xs font-semibold rounded-t-xl ${tab === 'on_demand' ? 'text-amber-600 border-b-2 border-amber-500' : 'text-gray-500'}`}>On demand</button>
      </div>

      {tab === 'on_demand' ? (
        <OnDemandManager storeId={storeId} sections={onDemandSections} products={products} reload={load} />
      ) : (
      <>
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500 dark:text-slate-400">{sections.length} shelf{sections.length !== 1 ? 's' : ''} · Drag to reorder</p>
        <button onClick={() => setShowGallery(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm">
          <Plus className="w-3.5 h-3.5" /> Add Shelf
        </button>
      </div>

      {sections.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <LayoutGrid className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">No home shelves yet.</p>
          <button onClick={() => setShowGallery(true)} className="mt-3 text-sm text-emerald-600 font-semibold">Add your first shelf</button>
        </div>
      ) : (
        <div className="space-y-2">
          {sections.map((s, i) => {
            const Icon = KINDS.find(k => k.key === (s.kind || s.sectionKey))?.icon || LayoutGrid;
            const kindLabel = KINDS.find(k => k.key === (s.kind || s.sectionKey))?.label || s.kind || s.sectionKey;
            const thumbIds = [s.config?.productId, ...(s.config?.productIds || [])].filter(Boolean);
            const thumbs = thumbIds.slice(0,4).map((pid: string) => products.find(p => p.id === pid)).filter(Boolean);
            return (
            <div key={s.id}
              draggable
              onDragStart={() => setDragging(i)}
              onDragEnter={() => setDragOver(i)}
              onDragEnd={handleDragEnd}
              onDragOver={e => e.preventDefault()}
              className={`bg-white dark:bg-slate-800 rounded-2xl border overflow-hidden shadow-sm transition-all cursor-grab active:cursor-grabbing ${dragOver === i ? 'border-emerald-400 scale-[1.01]' : 'border-gray-100 dark:border-slate-700'}`}>
              <div className="flex items-center gap-3 p-3">
                <div className={`flex items-center gap-3 flex-1 min-w-0 ${!s.isEnabled ? 'opacity-50' : ''}`}>
                  <GripVertical className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  <div className="w-10 h-10 rounded-xl flex-shrink-0 bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-emerald-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{s.title || 'Untitled'}</p>
                      {s.badge && <span className="text-[9px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">{s.badge}</span>}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <span className="text-[10px] font-bold bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 px-1.5 py-0.5 rounded-full">{kindLabel}</span>
                      {!s.isEnabled && <span className="text-[10px] font-bold bg-gray-200 dark:bg-slate-700 text-gray-600 dark:text-slate-300 px-1.5 py-0.5 rounded-full">Hidden</span>}
                      {(s.config?.categorySlugs?.length || s.config?.categorySlug) && <span className="text-[10px] text-gray-500">· {(s.config?.categorySlugs?.length||1)} categor{(s.config?.categorySlugs?.length||1)===1?'y':'ies'}</span>}
                    </div>
                    {thumbs.length > 0 && (
                      <div className="flex items-center gap-1 mt-2">
                        {thumbs.map((p: any) => (
                          <SmartImage key={p.id} src={p.photoUrl} className="w-8 h-8 rounded-lg" imgClassName="object-cover" fallback={<div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                        ))}
                        {(s.config?.productIds?.length||0) > 4 && <span className="text-[10px] text-gray-400">+{s.config.productIds.length - 4}</span>}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => toggleEnabled(s)} title={s.isEnabled ? 'Hide' : 'Show'}>{s.isEnabled ? <Eye className="w-4 h-4 text-emerald-500" /> : <EyeOff className="w-4 h-4 text-gray-400" />}</button>
                  <button onClick={() => duplicate(s)} title="Duplicate"><Copy className="w-4 h-4 text-gray-400 hover:text-indigo-600" /></button>
                  <button onClick={() => openEdit(s)} title="Edit"><Pencil className="w-4 h-4 text-gray-400 hover:text-indigo-600" /></button>
                  <button onClick={() => handleDelete(s.id)} title="Delete"><Trash2 className="w-4 h-4 text-gray-400 hover:text-red-500" /></button>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* Gallery */}
      {showGallery && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-800 w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700">
              <p className="text-sm font-bold text-gray-900 dark:text-white">Add a shelf</p>
              <button onClick={() => setShowGallery(false)} className="p-2 rounded-xl bg-red-50 dark:bg-red-900/20"><X className="w-4 h-4 text-red-500" /></button>
            </div>
            <div className="p-5 grid grid-cols-2 gap-2">
              {KINDS.filter(k => k.key !== 'banner').map(k => (
                <button key={k.key} onClick={() => openCreate(k.key)} className="text-left p-3 rounded-xl border border-gray-200 dark:border-slate-600 hover:border-emerald-400 hover:bg-emerald-50/50 dark:hover:bg-emerald-900/10">
                  <k.icon className="w-4 h-4 text-emerald-500 mb-1" />
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{k.label}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">{k.hint}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Editor */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-800 w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700 flex-shrink-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">{editing ? 'Edit shelf' : 'Add shelf'} — {activeKind?.label}</p>
              <button onClick={() => setShowModal(false)} className="p-2 rounded-xl bg-red-50 dark:bg-red-900/20"><X className="w-4 h-4 text-red-500" /></button>
            </div>
            <div className="overflow-y-auto flex-1 p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Title</label><input value={form.title} onChange={e => setForm(f => ({...f, title: e.target.value}))} className={inp} /></div>
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Badge <span className="text-gray-400">(optional)</span></label><input value={form.badge} onChange={e => setForm(f => ({...f, badge: e.target.value}))} className={inp} placeholder="e.g. Sale" /></div>
              </div>
              <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Subtitle <span className="text-gray-400">(optional)</span></label><input value={form.subtitle} onChange={e => setForm(f => ({...f, subtitle: e.target.value}))} className={inp} /></div>
              {!['banner','promo_banner','referral_banner','fresh'].includes(form.kind) && (
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Title alignment</label>
                  <select value={form.titleAlign} onChange={e => setForm(f => ({ ...f, titleAlign: e.target.value as 'left' | 'center' }))} className={inp}>
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                  </select>
                </div>
              )}

              <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Show to</label><select value={form.visibilityRule} onChange={e => setForm(f => ({...f, visibilityRule: e.target.value}))} className={inp}><option value="always">Everyone</option><option value="logged_in">Logged-in customers</option><option value="guests">Guests only</option></select></div>

              {form.kind === 'fresh' ? (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Fresh categories (tab order)</label>
                  {form.categorySlugs.length === 0 ? (
                    <p className="text-[11px] text-amber-600 mb-2">Add at least one category. If empty, the storefront falls back to Vegetables.</p>
                  ) : (
                    <div className="space-y-1.5 mb-3">
                      {form.categorySlugs.map((slug, idx) => {
                        const cat = categories.find((c: any) => c.slug === slug);
                        return (
                          <div key={slug} className="flex items-center gap-2 rounded-xl border border-gray-200 dark:border-slate-600 px-2 py-1.5">
                            <span className="text-[11px] font-bold text-gray-400 w-4">{idx + 1}</span>
                            <span className="flex-1 min-w-0 text-xs text-gray-900 dark:text-white truncate">{cat?.name || slug}</span>
                            {cat && (
                              <button type="button" title="Arrange products in this category" onClick={() => navigate(`/products?category=${encodeURIComponent(cat.id)}&arrange=1`)}>
                                <GripVertical className="w-3.5 h-3.5 text-emerald-500" />
                              </button>
                            )}
                            <button type="button" onClick={() => moveSlug(slug, -1)} disabled={idx === 0}><ArrowUp className="w-3.5 h-3.5 text-gray-400" /></button>
                            <button type="button" onClick={() => moveSlug(slug, 1)} disabled={idx === form.categorySlugs.length - 1}><ArrowDown className="w-3.5 h-3.5 text-gray-400" /></button>
                            <button type="button" onClick={() => toggleSlug(slug)}><X className="w-3.5 h-3.5 text-red-400" /></button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {categories.filter((c: any) => !form.categorySlugs.includes(c.slug)).map((c: any) => (
                      <button key={c.id} type="button" onClick={() => toggleSlug(c.slug)}
                        className="px-2.5 py-1 text-xs rounded-full border border-gray-200 dark:border-slate-600 text-gray-600 dark:text-slate-300">
                        + {c.name}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-gray-400 mt-1">Only these categories appear as Fresh tabs; add any category here. Other categories never show in Fresh.</p>
                  <p className="text-[11px] text-gray-400 mt-1">Use the grip icon to mix display order modes for a Fresh tab. Earlier modes win shared products; the same saved order is used on customer category pages.</p>
                </div>
              ) : (activeKind?.multiCategory) && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Categories</label>
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((c: any) => (
                      <button key={c.id} type="button" onClick={() => toggleSlug(c.slug)}
                        className={`px-2.5 py-1 text-xs rounded-full border ${form.categorySlugs.includes(c.slug) ? 'border-emerald-400 bg-emerald-50 text-emerald-700' : 'border-gray-200 dark:border-slate-600 text-gray-600 dark:text-slate-300'}`}>
                        {c.name}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-gray-400 mt-1">Leave empty to use all categories (up to the Limit below).{form.kind === 'category_tiles' ? ' Card order follows the Categories page.' : ''}</p>
                </div>
              )}

              {form.kind === 'category_tiles' && (
                <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-600 space-y-2">
                  <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300">Photos in each category card <span className="text-gray-400">(4 each, optional)</span></label>
                  <p className="text-[11px] text-gray-400">Leave empty to show the first 4 products of that category. Pick exact products to control the 2×2 photo collage.</p>
                  {[...(form.categorySlugs.length ? form.categorySlugs : categories.slice(0, 8).map((c: any) => c.slug))]
                    .sort((a: string, b: string) => categories.findIndex((c: any) => c.slug === a) - categories.findIndex((c: any) => c.slug === b))
                    .map((slug: string) => {
                    const cat = categories.find((c: any) => c.slug === slug);
                    if (!cat) return null;
                    const ids = form.categoryTileProducts[slug] || [];
                    const open = tilePickerSlug === slug;
                    return (
                      <div key={slug} className="rounded-lg border border-gray-100 dark:border-slate-700 p-2">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-gray-900 dark:text-white">{cat.name}</span>
                          <div className="flex items-center">
                            {ids.map((id: string) => {
                              const p = products.find((x: any) => x.id === id);
                              if (!p) return null;
                              return (
                                <span key={id} className="relative">
                                  <SmartImage src={p.photoUrl} className="h-6 w-6 rounded border-2 border-white object-cover" imgClassName="object-cover" fallback={<div className="h-6 w-6 rounded bg-gray-100" />} />
                                  <button type="button" onClick={() => setForm(f => {
                                    const next = (f.categoryTileProducts[slug] || []).filter(x => x !== id);
                                    const map = { ...f.categoryTileProducts };
                                    if (next.length) map[slug] = next; else delete map[slug];
                                    return { ...f, categoryTileProducts: map };
                                  })} className="absolute -right-1 -top-1 rounded-full bg-red-500 text-white"><X className="h-2.5 w-2.5" /></button>
                                </span>
                              );
                            })}
                          </div>
                          <button type="button" onClick={() => { setTilePickerSlug(open ? '' : slug); setTilePickerSearch(''); }} className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">{open ? 'Done' : (ids.length ? `${ids.length}/4` : 'Choose 4')}</button>
                        </div>
                        {open && (
                          <div className="mt-2">
                            <div className="relative mb-2">
                              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                              <input value={tilePickerSearch} onChange={e => setTilePickerSearch(e.target.value)} className={`${inp} pl-9`} placeholder={`Search products in ${cat.name}...`} />
                            </div>
                            <div className="max-h-36 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100 dark:divide-slate-700 dark:border-slate-700">
                              {products.filter((p: any) => (!p.categoryId || p.categoryId === cat.id) && (p.name || '').toLowerCase().includes(tilePickerSearch.trim().toLowerCase())).slice(0, 60).map((p: any) => {
                                const selected = ids.includes(p.id);
                                const full = ids.length >= 4 && !selected;
                                return (
                                  <button key={p.id} type="button" onClick={() => setForm(f => {
                                    const cur = f.categoryTileProducts[slug] || [];
                                    const next = selected ? cur.filter(x => x !== p.id) : (full ? cur : [...cur, p.id]);
                                    const map = { ...f.categoryTileProducts };
                                    if (next.length) map[slug] = next; else delete map[slug];
                                    return { ...f, categoryTileProducts: map };
                                  })} className="flex w-full items-center gap-2 px-2 py-1.5 text-left">
                                    <SmartImage src={p.photoUrl} className="h-7 w-7 flex-shrink-0 rounded-lg" imgClassName="object-cover" fallback={<div className="h-7 w-7 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                                    <span className="min-w-0 flex-1 truncate text-xs text-gray-900 dark:text-white">{p.name}</span>
                                    {selected && <span className="text-[10px] font-semibold text-emerald-600">Selected</span>}
                                    {!selected && full && <span className="text-[10px] text-gray-400">Max 4</span>}
                                  </button>
                                );
                              })}
                              {products.filter((p: any) => (!p.categoryId || p.categoryId === cat.id) && (p.name || '').toLowerCase().includes(tilePickerSearch.trim().toLowerCase())).length === 0 && (
                                <p className="px-3 py-3 text-[11px] text-gray-400">No products match your search.</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {(form.kind === 'banner' || form.kind === 'promo_banner' || form.kind === 'referral_banner') && (
                <div className="space-y-2">
                  {(form.kind === 'banner' || form.kind === 'promo_banner') && (
                    <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-600">
                      <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-slate-300">
                        {form.kind === 'promo_banner' ? 'Featured products' : 'Featured product'} <span className="text-gray-400">(optional{form.kind === 'promo_banner' ? ', up to 3' : ''})</span>
                      </label>
                      {(form.kind === 'promo_banner' ? selectedFeatureProducts : (selectedBannerProduct ? [selectedBannerProduct] : [])).map((p: any, index: number) => (
                        <div key={p.id} className="mb-2 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-2 py-1.5 dark:border-emerald-800 dark:bg-emerald-900/20">
                          <SmartImage src={p.photoUrl} className="h-8 w-8 flex-shrink-0 rounded-lg" imgClassName="object-cover" fallback={<div className="h-8 w-8 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                          <span className="min-w-0 flex-1 truncate text-xs text-gray-900 dark:text-white">
                            {form.kind === 'promo_banner' && <span className="mr-1 font-semibold text-emerald-700 dark:text-emerald-400">#{index + 1}{index === 0 ? ' (rightmost)' : ''}</span>}
                            {p.name}
                          </span>
                          <button type="button" onClick={() => setForm(f => {
                            if (f.kind === 'banner') return { ...f, productId: '' };
                            const next = f.featuredProductIds.filter((id: string) => id !== p.id);
                            return { ...f, featuredProductIds: next, productId: next[0] || '' };
                          })}><X className="h-3.5 w-3.5 text-red-400" /></button>
                        </div>
                      ))}
                      {((form.kind === 'promo_banner' ? form.featuredProductIds.length : (selectedBannerProduct ? 1 : 0)) === 0) && (
                        <p className="mb-2 text-[11px] text-gray-400">
                          {form.kind === 'promo_banner'
                            ? 'Pick up to 3 products. Their photos appear on the right side of the banner, first pick rightmost; tapping them opens the first pick.'
                            : 'Choose a product to use its photo and open its detail page by default.'}
                        </p>
                      )}
                      <div className="relative mb-2">
                        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                        <input value={productSearch} onChange={e => setProductSearch(e.target.value)} className={`${inp} pl-9`} placeholder="Search product for this banner..." />
                      </div>
                      <div className="max-h-36 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100 dark:divide-slate-700 dark:border-slate-700">
                        {filteredProducts.map((p: any) => {
                          const isSelected = form.kind === 'banner' ? form.productId === p.id : form.featuredProductIds.includes(p.id);
                          const atMax = form.kind === 'promo_banner' && form.featuredProductIds.length >= 3;
                          return (
                            <button key={p.id} type="button" onClick={() => setForm(f => {
                              if (f.kind === 'banner') return { ...f, productId: p.id, imageUrl: '' };
                              if (f.featuredProductIds.includes(p.id)) {
                                const next = f.featuredProductIds.filter((id: string) => id !== p.id);
                                return { ...f, featuredProductIds: next, productId: next[0] || '' };
                              }
                              if (f.featuredProductIds.length >= 3) return f;
                              const next = [...f.featuredProductIds, p.id];
                              return { ...f, featuredProductIds: next, productId: next[0], imageUrl: '' };
                            })} className="flex w-full items-center gap-2 px-2 py-1.5 text-left">
                              <SmartImage src={p.photoUrl} className="h-7 w-7 flex-shrink-0 rounded-lg" imgClassName="object-cover" fallback={<div className="h-7 w-7 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                              <span className="min-w-0 flex-1 truncate text-xs text-gray-900 dark:text-white">{p.name}</span>
                              {isSelected && <span className="text-[10px] font-semibold text-emerald-600">Selected{form.kind === 'promo_banner' ? ` #${form.featuredProductIds.indexOf(p.id) + 1}` : ''}</span>}
                              {!isSelected && atMax && <span className="text-[10px] text-gray-400">Max 3</span>}
                            </button>
                          );
                        })}
                        {filteredProducts.length === 0 && <p className="px-3 py-3 text-[11px] text-gray-400">No products match your search.</p>}
                      </div>
                    </div>
                  )}
                  {form.kind === 'promo_banner' && (
                    <div className="rounded-xl border border-gray-200 p-3 dark:border-slate-600 space-y-3">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-slate-300">Background color / gradient</label>
                        <div className="grid grid-cols-3 gap-2">
                          {PROMO_BACKGROUNDS.map(bg => (
                            <button key={bg.key} type="button" onClick={() => setForm(f => ({
                              ...f, backgroundStyle: bg.key, textColor: '', buttonBgColor: '', buttonTextColor: '',
                            }))} className={`rounded-lg border-2 px-2 py-2 text-[10px] font-semibold transition-all ${form.backgroundStyle === bg.key ? 'border-emerald-500 ring-2 ring-emerald-200' : 'border-transparent hover:border-gray-300'}`} style={{ background: bg.gradient, color: bg.textColor }}>
                              {bg.label}
                            </button>
                          ))}
                          <button type="button" onClick={() => setForm(f => ({ ...f, backgroundStyle: 'custom' }))} className={`rounded-lg border-2 px-2 py-2 text-[10px] font-semibold ${form.backgroundStyle === 'custom' ? 'border-emerald-500 ring-2 ring-emerald-200' : 'border-gray-200 dark:border-slate-600'}`}>
                            Custom gradient
                          </button>
                        </div>
                        {form.backgroundStyle === 'custom' && (
                          <div className="mt-2 flex items-center gap-3">
                            <label className="flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-slate-300">From <input type="color" value={form.backgroundFrom} onChange={e => setForm(f => ({ ...f, backgroundFrom: e.target.value }))} className="h-8 w-10 cursor-pointer rounded border border-gray-200 bg-transparent" /></label>
                            <label className="flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-slate-300">To <input type="color" value={form.backgroundTo} onChange={e => setForm(f => ({ ...f, backgroundTo: e.target.value }))} className="h-8 w-10 cursor-pointer rounded border border-gray-200 bg-transparent" /></label>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">Text color
                          <input type="color" value={form.textColor || (PROMO_BACKGROUNDS.find(b => b.key === form.backgroundStyle)?.textColor || '#FFFFFF')} onChange={e => setForm(f => ({ ...f, textColor: e.target.value }))} className="mt-1 block h-8 w-full cursor-pointer rounded border border-gray-200 bg-transparent" />
                        </label>
                        <label className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">Button color
                          <input type="color" value={form.buttonBgColor || (PROMO_BACKGROUNDS.find(b => b.key === form.backgroundStyle)?.buttonBgColor || '#FFFFFF')} onChange={e => setForm(f => ({ ...f, buttonBgColor: e.target.value }))} className="mt-1 block h-8 w-full cursor-pointer rounded border border-gray-200 bg-transparent" />
                        </label>
                        <label className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">Button text
                          <input type="color" value={form.buttonTextColor || (PROMO_BACKGROUNDS.find(b => b.key === form.backgroundStyle)?.buttonTextColor || '#1B2B1A')} onChange={e => setForm(f => ({ ...f, buttonTextColor: e.target.value }))} className="mt-1 block h-8 w-full cursor-pointer rounded border border-gray-200 bg-transparent" />
                        </label>
                      </div>
                      <details className="text-xs text-gray-500 dark:text-slate-400">
                        <summary className="cursor-pointer font-semibold text-gray-700 dark:text-slate-300">Optional background image (overrides gradient)</summary>
                        <div className="mt-2 space-y-2">
                          <input value={form.imageUrl || ''} onChange={e => setForm((f:any) => ({...f, imageUrl: e.target.value}))} className={inp} placeholder="https://..." />
                          <input type="file" accept="image/*" disabled={uploadingImage} onChange={e => handleImageUpload(e.target.files?.[0] || null)} className={inp} />
                        </div>
                      </details>
                    </div>
                  )}
                  {form.kind !== 'promo_banner' && (
                    <>
                      <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Image URL</label><input value={form.imageUrl || ''} onChange={e => setForm((f:any) => ({...f, imageUrl: e.target.value}))} className={inp} placeholder="https://..." /></div>
                      <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Or upload image</label><input type="file" accept="image/*" disabled={uploadingImage} onChange={e => handleImageUpload(e.target.files?.[0] || null)} className={inp} /></div>
                    </>
                  )}
                  <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Button text</label><input value={(form as any).buttonText || ''} onChange={e => setForm((f:any) => ({...f, buttonText: e.target.value} as any))} className={inp} placeholder={form.kind === 'referral_banner' ? 'Share' : 'Shop now'} /></div>
                  {form.kind === 'promo_banner' && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Catalog search keyword <span className="text-gray-400">(hidden on app banner)</span></label>
                      <input value={form.searchKeyword} onChange={e => setForm(f => ({ ...f, searchKeyword: e.target.value }))} className={inp} placeholder="e.g. Ashirwad" maxLength={100} />
                      <p className="mt-1 text-[11px] text-gray-400">“Shop now” opens catalog search with this keyword (e.g. all Ashirwad products). Leave empty to open the first featured product instead.</p>
                    </div>
                  )}
                  <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Aspect ratio</label><select value={(form as any).aspectRatio || '16/5'} onChange={e => setForm((f:any) => ({...f, aspectRatio: e.target.value} as any))} className={inp}><option value="16/5">16:5 (wide)</option><option value="16/4">16:4</option><option value="16/3">16:3</option><option value="4/1">4:1 (narrow)</option></select></div>
                  {form.kind !== 'promo_banner' && <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Button color</label><select value={(form as any).buttonColor || 'white'} onChange={e => setForm((f:any) => ({...f, buttonColor: e.target.value} as any))} className={inp}><option value="white">White</option><option value="banner">Banner color</option></select></div>}
                  {form.kind !== 'promo_banner' && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Link (optional)</label>
                      <select value={(form.href && (form.href.startsWith('#') || form.href.startsWith('/category/'))) ? form.href : (form.href ? 'custom' : '')} onChange={e => {
                        const v = e.target.value;
                        if (v === 'custom') setForm((f:any) => ({...f, href: f.href?.startsWith('#') || f.href?.startsWith('/category/') ? '' : f.href}));
                        else setForm((f:any) => ({...f, href: v}));
                      }} className={inp}>
                        <option value="">None</option>
                        <option value="#categories">All Categories</option>
                        <option value="#catalog">Catalog</option>
                        <option value="#cart">Cart</option>
                        {categories?.map((c:any)=> (<option key={c.id} value={`/category/${c.slug}`}>Category: {c.name}</option>))}
                        <option value="custom">Custom URL</option>
                      </select>
                      {form.href && !String(form.href).startsWith('#') && !String(form.href).startsWith('/category/') && <input value={form.href} onChange={e => setForm((f:any) => ({...f, href: e.target.value}))} className={`${inp} mt-2`} placeholder="https://..." />}
                      {form.kind === 'banner' && form.productId && !form.href && <p className="mt-1 text-[11px] text-gray-400">Leave empty to open the featured product automatically.</p>}
                    </div>
                  )}
                  {form.kind === 'promo_banner' && <p className="text-[11px] text-gray-400">“Shop now” opens the catalog search keyword above, or the first featured product when no keyword is set. Add multiple Promo banner cards to show them in an autoplay slideshow.</p>}
                </div>
              )}

              {(form.kind === 'referral_banner' || form.kind === 'promo_banner') && (
                <div className="rounded-xl border border-gray-200 dark:border-slate-700 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-700 dark:text-slate-300">Preview</p>
                    <button type="button" onClick={() => setPreviewOpen(true)} className="text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400">Open full preview</button>
                  </div>
                  <PromoCardPreview form={form} featuredProducts={selectedFeatureProducts} />
                </div>
              )}

              {form.kind === 'category_tiles' && <CategoryTilesPreview form={form} categories={categories} products={products} />}

              {form.kind === 'below_30' && (
                <div className="rounded-xl border border-gray-200 dark:border-slate-700 p-3">
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-slate-300">Preview — active, in stock, discounted price under ₹{below30Price}</p>
                  {below30Preview.length === 0 ? (
                    <p className="text-[11px] text-amber-600">No products match this shelf.</p>
                  ) : (
                    <div className="max-h-40 overflow-y-auto divide-y divide-gray-100 rounded-lg dark:divide-slate-700">
                      {below30Preview.slice(0, 8).map((product: any) => (
                        <div key={product.id} className="flex items-center gap-2 px-2 py-1.5">
                          <SmartImage src={product.photoUrl} className="h-7 w-7 flex-shrink-0 rounded-lg" imgClassName="object-cover" fallback={<div className="h-7 w-7 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                          <span className="min-w-0 flex-1 truncate text-xs text-gray-900 dark:text-white">{product.name}</span>
                          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">₹{getDiscountedPrice(product)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="mt-1 text-[11px] text-gray-400">Showing {Math.min(below30Preview.length, 8)} of {below30Preview.length} matching products.</p>
                </div>
              )}

              {!['banner','promo_banner','referral_banner','fresh'].includes(form.kind) && (
                <div className="rounded-xl border border-gray-200 dark:border-slate-700 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-gray-800 dark:text-slate-200">Shelf appearance</p>
                      <p className="text-[11px] text-gray-400">Title colors apply on the storefront. Enable for decorative background.</p>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-slate-300">
                      <input type="checkbox" checked={form.appearance.enabled} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, enabled: e.target.checked } }))} />
                      Enable background
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      ['titleColor','Title text color'],
                      ['subtitleColor','Subtitle text color'],
                    ] as const).map(([key,label]) => (
                      <label key={key} className="flex items-center gap-2 rounded-lg border border-gray-100 dark:border-slate-700 px-2 py-1.5">
                        <input type="color" value={(form.appearance as any)[key]} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, [key]: e.target.value } }))} className="h-7 w-8 rounded border-0 bg-transparent p-0" />
                        <span className="min-w-0">
                          <span className="block text-[11px] font-medium text-gray-700 dark:text-slate-300">{label}</span>
                          <span className="block text-[10px] text-gray-400">{(form.appearance as any)[key]}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {form.appearance.enabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Template</label>
                          <select value={form.appearance.template} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, template: e.target.value as any } }))} className={inp}>
                            {TEMPLATE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Intensity</label>
                          <select value={form.appearance.intensity} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, intensity: e.target.value as any } }))} className={inp}>
                            <option value="subtle">Subtle</option><option value="medium">Medium</option><option value="prominent">Prominent</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Border style</label>
                          <select value={form.appearance.borderStyle} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, borderStyle: e.target.value as any } }))} className={inp}>
                            <option value="none">None</option><option value="soft">Soft</option><option value="solid">Solid</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Corner radius</label>
                          <input type="number" min={0} max={32} value={form.appearance.cornerRadius} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, cornerRadius: e.target.value } }))} className={inp} />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Background image (optional)</label>
                        <input value={form.appearance.backgroundImageUrl} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, backgroundImageUrl: e.target.value } }))} className={inp} placeholder="Paste image URL..." />
                        <input type="file" accept="image/*" disabled={uploadingImage} onChange={async e => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploadingImage(true);
                          try {
                            const res: any = await carouselApi.uploadImage(file, 'banner');
                            const url = res?.data?.data?.url || res?.data?.url || res?.data?.data?.photoUrl;
                            if (url) setForm(f => ({ ...f, appearance: { ...f.appearance, backgroundImageUrl: url } }));
                            else alert('Upload failed');
                          } catch (err: any) { alert(err?.response?.data?.error || 'Upload failed'); }
                          finally { setUploadingImage(false); e.target.value = ''; }
                        }} className={`${inp} mt-2`} />
                        <p className="mt-1 text-[10px] text-gray-400">Upload an image or paste URL. Image background overrides the decorative template.</p>
                        {form.appearance.backgroundImageUrl && (
                          <div className="mt-2">
                            <label className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Image fit</label>
                            <select value={form.appearance.backgroundFit} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, backgroundFit: e.target.value as 'contain' | 'cover' } }))} className={inp}>
                              <option value="contain">Show full image (no cropping)</option>
                              <option value="cover">Fill area (crops edges)</option>
                            </select>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {([
                          ['backgroundColor','Background color'],
                          ['primaryColor','Primary decoration'],
                          ['secondaryColor','Secondary decoration'],
                        ] as const).map(([key,label]) => (
                          <label key={key} className="flex items-center gap-2 rounded-lg border border-gray-100 dark:border-slate-700 px-2 py-1.5">
                            <input type="color" value={(form.appearance as any)[key]} onChange={e => setForm(f => ({ ...f, appearance: { ...f.appearance, [key]: e.target.value } }))} className="h-7 w-8 rounded border-0 bg-transparent p-0" />
                            <span className="min-w-0">
                              <span className="block text-[11px] font-medium text-gray-700 dark:text-slate-300">{label}</span>
                              <span className="block text-[10px] text-gray-400">{(form.appearance as any)[key]}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold text-gray-600 dark:text-slate-400">Preview</p>
                        <ShelfAppearancePreview
                          appearance={{ ...PREVIEW_DEFAULT, ...form.appearance, cornerRadius: Number(form.appearance.cornerRadius) || 20 }}
                          title={form.title || 'Shelf title'}
                          subtitle={form.subtitle || 'Shelf subtitle'}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              {activeKind?.usesProducts && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Picked products (drag to reorder)</label>
                  {selectedProducts.length === 0 ? <p className="text-[11px] text-gray-400 mb-2">Nothing picked yet.</p> : (
                    <div className="space-y-1.5 mb-3">
                      {selectedProducts.map((p: any, idx: number) => (
                        <div key={p.id} className="flex items-center gap-2 rounded-xl border border-gray-200 dark:border-slate-600 px-2 py-1.5">
                          <span className="text-[11px] font-bold text-gray-400 w-4">{idx + 1}</span>
                          <SmartImage src={p.photoUrl} className="w-8 h-8 rounded-lg flex-shrink-0" imgClassName="object-cover" fallback={<div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                          <span className="flex-1 min-w-0 text-xs text-gray-900 dark:text-white truncate">{p.name}</span>
                          <button onClick={() => moveProduct(p.id, -1)} disabled={idx === 0}><ArrowUp className="w-3.5 h-3.5 text-gray-400" /></button>
                          <button onClick={() => moveProduct(p.id, 1)} disabled={idx === selectedProducts.length - 1}><ArrowDown className="w-3.5 h-3.5 text-gray-400" /></button>
                          <button onClick={() => toggleProduct(p.id)}><X className="w-3.5 h-3.5 text-red-400" /></button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="relative mb-2">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                    <input value={productSearch} onChange={e => setProductSearch(e.target.value)} className={`${inp} pl-9`} placeholder="Search products to add..." />
                  </div>
                  <div className="max-h-44 overflow-y-auto rounded-xl border border-gray-100 dark:border-slate-700 divide-y divide-gray-100 dark:divide-slate-700">
                    {filteredProducts.map((p: any) => (
                      <button key={p.id} onClick={() => toggleProduct(p.id)} className="w-full flex items-center gap-2 px-2 py-1.5 text-left">
                        <SmartImage src={p.photoUrl} className="w-7 h-7 rounded-lg flex-shrink-0" imgClassName="object-cover" fallback={<div className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-slate-700" />} />
                        <span className="flex-1 min-w-0 text-xs text-gray-900 dark:text-white truncate">{p.name}</span>
                        {form.productIds.includes(p.id) && <span className="text-[10px] text-emerald-600 font-semibold">Added</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {form.kind === 'below_30' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Price below (₹)</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={form.maxPrice}
                    onChange={e => {
                      const maxPrice = e.target.value;
                      setForm(f => {
                        const next = { ...f, maxPrice };
                        if (!/^[\d.]+$/.test(maxPrice.trim()) || Number(maxPrice) <= 0) return next;
                        if (/^Below ₹[\d.]+$/.test(f.title)) {
                          return { ...next, title: `Below ₹${maxPrice.trim()}` };
                        }
                        return next;
                      });
                    }}
                    className={inp}
                    placeholder="e.g. 30"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">Products with a discounted price below this amount are shown. The shelf title updates to “Below ₹{form.maxPrice || '30'}”.</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Layout</label>
                  <select value={form.layout} onChange={e => setForm(f => ({...f, layout: e.target.value as any}))} className={inp}>
                    <option value="">Auto</option>
                    <option value="row">Row (scroll)</option>
                    <option value="grid">Grid</option>
                    {form.kind !== 'fresh' && <option value="hero">Hero</option>}
                    {form.kind !== 'fresh' && <option value="tiles">Tiles</option>}
                  </select>
                </div>
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Limit</label><input value={form.limit} onChange={e => setForm(f => ({...f, limit: e.target.value}))} className={inp} placeholder="e.g. 10" /></div>
              </div>

              {form.kind === 'category_tiles' && (
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">“See all” button</label>
                  <select value={form.viewAllStyle} onChange={e => setForm(f => ({ ...f, viewAllStyle: e.target.value as 'button' | 'none' }))} className={inp}>
                    <option value="button">Show “See all”</option>
                    <option value="none">Hide “See all”</option>
                  </select>
                </div>
              )}
              {!['banner','promo_banner','referral_banner','fresh','category_tiles'].includes(form.kind) && (
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">“View all” button style</label>
                  <select value={form.viewAllStyle} onChange={e => setForm(f => ({ ...f, viewAllStyle: e.target.value as 'button' | 'bar' | 'none' }))} className={inp}>
                    <option value="button">Small button (top right)</option>
                    <option value="bar">Full-width button (below products)</option>
                    <option value="none">No View all</option>
                  </select>
                </div>
              )}

              {form.kind === 'fresh' && (
                <div><label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Columns</label>
                  <select value={form.columns} onChange={e => setForm(f => ({...f, columns: e.target.value as any}))} className={inp}>
                    <option value="">Auto (3)</option>
                    <option value="2">2 columns</option>
                    <option value="3">3 columns</option>
                    <option value="4">4 columns</option>
                  </select>
                </div>
              )}
            </div>
            <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-700 flex items-center gap-2 flex-shrink-0">
              <button onClick={() => setShowModal(false)} className="flex-1 py-2.5 text-sm font-semibold text-gray-700 dark:text-slate-200 bg-gray-100 dark:bg-slate-700 rounded-xl">Cancel</button>
              {(form.kind === 'promo_banner' || form.kind === 'referral_banner') && (
                <button type="button" onClick={() => setPreviewOpen(true)} className="flex-1 py-2.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/30 rounded-xl">Preview</button>
              )}
              <button onClick={handleSave} disabled={saving} className="flex-1 py-2.5 text-sm font-semibold text-white bg-emerald-500 rounded-xl disabled:opacity-50">{saving ? 'Saving...' : editing ? 'Save' : 'Add shelf'}</button>
            </div>
          </div>
        </div>
      )}

      {showModal && previewOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setPreviewOpen(false)}>
          <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-800" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Banner preview</p>
                <p className="text-[11px] text-gray-400">Exact 16:5 card as shown on the home slideshow.</p>
              </div>
              <button type="button" onClick={() => setPreviewOpen(false)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700"><X className="h-4 w-4" /></button>
            </div>
            <PromoCardPreview form={form} featuredProducts={selectedFeatureProducts} />
            {form.kind === 'promo_banner' && (
              <p className="mt-3 text-[11px] text-gray-400">Tap “{form.buttonText || 'Shop now'}” to {form.searchKeyword ? `search the catalog for “${form.searchKeyword}”` : `open ${selectedFeatureProducts[0]?.name || 'the first featured product'}`}; tap the featured product images to open {selectedFeatureProducts[0]?.name || 'the first featured product'}.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
