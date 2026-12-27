import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Clock, Heart, Share } from 'lucide-react';
import { storeApi, type Product } from '../services/api';
import { useCartStore } from '../store/cartStore';
import { useOnDemandCartStore } from '../store/onDemandCartStore';
import { trackOnce } from '../utils/track';
import { recordRecentlyViewed } from '../utils/recentlyViewed';
import { getLinePricing } from '../utils/productPricing';
import CartQuantityControl from './CartQuantityControl';
import SmartImage from './SmartImage';

function displayName(product: Product) {
  const eng = product.name?.trim();
  const local = product.localName?.trim();
  if (eng && local) return `${eng} (${local})`;
  if (eng) return eng;
  if (local) return local;
  return '';
}

function DetailBlock({ title, text }: { title: string; text: string }) {
  return (
    <div className="py-3 border-b border-gray-100 last:border-b-0 dark:border-slate-700">
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">{title}</p>
      <p className="text-sm leading-relaxed text-gray-700 dark:text-slate-300 whitespace-pre-line">{text}</p>
    </div>
  );
}

type Props = { product: Product; variant: 'sheet' | 'page'; onClose?: () => void; cartMode?: 'regular' | 'on_demand' };

export default function ProductDetailContent({ product, variant, onClose, cartMode = 'regular' }: Props) {
  const regular = useCartStore();
  const onDemand = useOnDemandCartStore();
  const { items, addItem, updateQty } = cartMode === 'on_demand' ? onDemand : regular;
  const [showFullDetails, setShowFullDetails] = useState(false);
  const [shareMsg, setShareMsg] = useState('');
  const [wished, setWished] = useState(false);
  const galleryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    trackOnce('product_viewed', { productId: product.id, productName: product.name });
    recordRecentlyViewed(product.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  const weightOptions = useMemo(() => product.weightOptions?.length
    ? product.weightOptions
    : [{ label: product.unit, price: product.price, discountPercent: product.discountPercent, approxWeight: product.approxWeight }],
    [product]);

  const [selectedWeightLabel, setSelectedWeightLabel] = useState(() => {
    const inCart = items.find(i => i.productId === product.id && weightOptions.some(o => o.label === i.unit));
    const primary = weightOptions.find(o => o.label === product.unit) || weightOptions[0];
    return inCart?.unit || primary.label;
  });
  const [addNotice, setAddNotice] = useState('');

  const selectedWeightOption = weightOptions.find(o => o.label === selectedWeightLabel) || weightOptions[0];
  const cartItem = items.find(i => i.productId === product.id && i.unit === selectedWeightOption.label);
  const otherUnitItem = items.find(i => i.productId === product.id && i.unit !== selectedWeightOption.label);
  const qty = cartItem?.quantity || 0;
  const isOutOfStock = product.availabilityStatus === 'out_of_stock' || !product.isAvailable;
  const { price: discountedPrice, mrp: selectedBasePrice, discountPercent: selectedDiscount } = getLinePricing(product, selectedWeightLabel);
  const savings = Math.max(0, selectedBasePrice - discountedPrice);

  const photos = useMemo(() => {
    const fromVariants = product.photoVariants?.length ? product.photoVariants : null;
    if (fromVariants) return fromVariants;
    const urls = (product.photos?.length ? product.photos : product.photoUrl ? [product.photoUrl] : []).filter(Boolean);
    return urls.map(p => ({ thumbnailUrl: p, largeUrl: p }));
  }, [product]);
  const [activePhoto, setActivePhoto] = useState(0);
  useEffect(() => { setActivePhoto(0); setShowFullDetails(false); }, [product.id]);

  const [catalogDetails, setCatalogDetails] = useState<Product['catalogDetails']>(product.catalogDetails);
  useEffect(() => {
    if (product.catalogDetails) { setCatalogDetails(product.catalogDetails); return; }
    let cancelled = false;
    storeApi.getProduct(product.id).then(res => { if (!cancelled) setCatalogDetails(res.data.data?.catalogDetails || null); }).catch(() => {});
    return () => { cancelled = true; };
  }, [product.id, product.catalogDetails]);
  const d = catalogDetails;
  const category = (product.categoryName || '').toLowerCase();
  const isProduce = /vegetable|fruit|fresh/.test(category);
  const mock = isProduce ? {
    brand: 'Fresh Farm', shelfLife: '2-3 days', countryOfOrigin: 'India',
    manufacturerName: 'Everyday Store Local Sourcing', manufacturerAddress: 'Shapoorji, New Town - Kolkata',
    soldBy: 'Everyday Store', ingredients: 'Fresh produce. No added ingredients.',
    nutritionalInformation: 'Naturally rich in vitamins, minerals, and dietary fiber. Values vary by produce.',
    allergenInformation: 'No known allergens. Packed in a facility that may handle other produce.',
    disclaimer: 'Image shown is for representation. Actual product may vary in size, shape, and color.',
  } : null;
  const val = (v: string | null | undefined, fallback?: string | null) => (typeof v === 'string' && v.trim()) ? v : (fallback || null);
  const about = val(product.description, val(d?.showcaseDescription, d?.fullDescription));
  const infoRows = [
    ['Brand', val(d?.brand, mock?.brand)], ['Variant / Pack', val(d?.variant)],
    ['Net quantity', val(d?.netQuantity || d?.netWeight || (d?.quantityValue ? `${d.quantityValue} ${d?.quantityUnit || ''}`.trim() : null), selectedWeightOption.label)],
    ['Shelf life', val(d?.shelfLife, mock?.shelfLife)], ['Country of origin', val(d?.countryOfOrigin, mock?.countryOfOrigin)],
    ['Manufacturer', val(d?.manufacturerName, mock?.manufacturerName)], ['Manufacturer address', val(d?.manufacturerAddress, mock?.manufacturerAddress)],
    ['Sold by', val(d?.soldBy, mock?.soldBy)], ['Dimensions', val(d?.dimensions)], ['Disclaimer', val(d?.disclaimer, mock?.disclaimer)],
  ].filter(([, v]) => typeof v === 'string' && String(v).trim()) as [string, string][];
  const ingredients = val(d?.ingredients, mock?.ingredients);
  const nutritionalInformation = val(d?.nutritionalInformation, mock?.nutritionalInformation);
  const allergenInformation = val(d?.allergenInformation, mock?.allergenInformation);
  const hasFullDetails = infoRows.length > 0 || !!ingredients || !!nutritionalInformation || !!allergenInformation || !!about;

  const handleAdd = () => {
    const result = addItem(product, selectedWeightOption.label, discountedPrice, selectedBasePrice);
    if (result === 'different_unit' && otherUnitItem) {
      setAddNotice(`Remove ${otherUnitItem.unit} from cart to add ${selectedWeightOption.label}.`);
      return;
    }
    setAddNotice('');
  };

  const shareUrl = `${window.location.origin}/product/${product.id}`;
  const handleShare = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: displayName(product), url: shareUrl }); return; }
    } catch { /* ignore */ }
    try { await navigator.clipboard.writeText(shareUrl); setShareMsg('Link copied'); setTimeout(() => setShareMsg(''), 1500); }
    catch { setShareMsg(shareUrl); }
  };

  const onGalleryScroll = () => {
    const el = galleryRef.current;
    if (!el) return;
    const idx = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (idx !== activePhoto) setActivePhoto(Math.max(0, Math.min(photos.length - 1, idx)));
  };

  const bottomBar = (
    <div className={variant === 'page'
      ? 'pdp-bottom-bar-page fixed inset-x-0 bottom-0 z-30 border-t border-gray-100 bg-white/95 backdrop-blur px-4 pb-[env(safe-area-inset-bottom,0px)] dark:border-slate-700 dark:bg-slate-800/95'
      : 'pdp-bottom-bar-sheet relative shrink-0 border-t border-gray-100 bg-white px-4 pb-[env(safe-area-inset-bottom,0px)] dark:border-slate-700 dark:bg-slate-800'}>
      {addNotice && <p className="absolute bottom-full left-4 right-4 mb-1 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700 shadow-sm dark:bg-amber-950/80 dark:text-amber-300" role="status">{addNotice}</p>}
      <div className="mx-auto flex h-16 max-w-3xl items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-gray-900 dark:text-slate-100">{selectedWeightOption.label}</p>
          <p className="text-lg font-extrabold text-gray-900 dark:text-white">₹{discountedPrice}{savings > 0 && <span className="ml-2 text-sm font-semibold text-gray-400 line-through">₹{selectedBasePrice}</span>}</p>
        </div>
        <div className="w-40 shrink-0">
          {isOutOfStock ? <div className="h-11 flex items-center justify-center rounded-xl bg-gray-100 text-sm font-bold text-gray-500 dark:bg-slate-700 dark:text-slate-400">Out of stock</div>
          : qty === 0 ? <button type="button" onClick={handleAdd} className={`w-full h-11 rounded-xl text-sm font-bold text-white ${product.isOnDemand ? 'bg-purple-700 hover:bg-purple-800 dark:bg-purple-600 dark:hover:bg-purple-700' : 'bg-gokez-700 hover:bg-gokez-800'}`}>{product.isOnDemand ? 'Add on demand' : 'Add to Cart'}</button>
          : <CartQuantityControl variant="sheet" quantity={qty} tone={product.isOnDemand ? 'purple' : 'green'} onAdd={handleAdd} onDecrease={() => updateQty(product.id, selectedWeightOption.label, qty - 1)} />}
        </div>
      </div>
    </div>
  );

  const iconBtn = 'flex h-10 w-10 items-center justify-center rounded-full bg-gray-100/95 text-gray-800 shadow-sm backdrop-blur hover:bg-gray-200 dark:bg-slate-700/95 dark:text-slate-100 dark:hover:bg-slate-600';
  const content = (
    <>
        <div className="bg-white dark:bg-slate-800">
          <div className="flex items-center justify-between px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
            {onClose ? (
              <button type="button" onClick={onClose} aria-label="Close" className={iconBtn}>
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
              </button>
            ) : <div className="w-10" />}
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setWished(v => !v)} aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'} className={iconBtn}>
                <Heart className={`h-5 w-5 ${wished ? 'fill-red-500 text-red-500' : ''}`} />
              </button>
              <button type="button" onClick={handleShare} aria-label="Share product" className={iconBtn}>
                <Share className="h-5 w-5" />
              </button>
              {/* Search hidden for now; re-enable when PDP search UX is finalized.
              <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('open-catalog-search'))} aria-label="Search products" className={iconBtn}>
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              </button>
              */}
            </div>
          </div>
          <div className="relative">
            <div ref={galleryRef} onScroll={onGalleryScroll} className="flex snap-x snap-mandatory overflow-x-auto scrollbar-hide">
              {(photos.length ? photos : [{ thumbnailUrl: product.photoUrl || '', largeUrl: product.photoUrl || '' }]).map((photo, idx) => (
                <div key={`${photo.largeUrl}-${idx}`} className="relative w-full shrink-0 snap-center bg-white dark:bg-slate-800">
                  <SmartImage src={photo.largeUrl || photo.thumbnailUrl || undefined} alt={product.name} className="h-[min(42dvh,360px)] w-full bg-white dark:bg-slate-800" imgClassName={`object-contain ${isOutOfStock ? 'opacity-50' : ''}`} loading={idx === 0 ? 'eager' : 'lazy'} fetchPriority={idx === 0 ? 'high' : 'auto'} fallback={<div className="flex h-full w-full items-center justify-center text-7xl">🥦</div>} />
                </div>
              ))}
            </div>
            {shareMsg && <span className="absolute right-3 top-3 z-20 rounded-md bg-black/75 px-2 py-1 text-[11px] text-white">{shareMsg}</span>}
            {photos.length > 1 && <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">{photos.map((_, i) => <span key={i} className={`h-1.5 rounded-full ${i === activePhoto ? 'w-4 bg-gokez-700' : 'w-1.5 bg-gray-300 dark:bg-slate-500'}`} />)}</div>}
          </div>
        </div>

        <div className="bg-white px-4 pb-3 pt-4 dark:bg-slate-800">
          <div>
            <h2 className="text-xl font-bold leading-snug text-gray-900 dark:text-white">{displayName(product)}</h2>
            {!isProduce && (product.foodType === 'veg' || product.foodType === 'non_veg' || product.foodType === 'egg') && (
              <span className="mt-2 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-gray-800 shadow-sm ring-1 ring-gray-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700">
                <span className={`h-3 w-3 rounded-full ${
                  product.foodType === 'veg'
                    ? 'bg-green-600'
                    : product.foodType === 'egg'
                      ? 'bg-amber-500'
                      : 'bg-red-600'
                }`} />
                <span>{product.foodType === 'veg' ? 'Veg' : product.foodType === 'egg' ? 'Egg' : 'Non-Veg'}</span>
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-medium text-gray-900 dark:text-slate-100">{selectedWeightOption.label}{selectedWeightOption.approxWeight ? ` • approx ${selectedWeightOption.approxWeight}` : ''}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-2xl font-extrabold text-gray-900 dark:text-white">₹{discountedPrice}</span>
            {savings > 0 && <span className="text-sm font-medium text-gray-500 dark:text-slate-400">MRP <span className="line-through">₹{selectedBasePrice}</span></span>}
            {savings > 0 && <span className="rounded-md bg-green-100 px-2 py-0.5 text-xs font-bold text-green-700 dark:bg-green-950/40 dark:text-green-300">{selectedDiscount}% OFF</span>}
          </div>
          {product.isOnDemand && !!product.deliverInAmount && product.deliverInUnit && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-purple-50 px-3 py-1.5 text-xs font-bold text-purple-800 dark:bg-purple-900/30 dark:text-purple-200">
              <Clock className="h-3.5 w-3.5" /> Deliver in {product.deliverInAmount} {product.deliverInUnit}
            </div>
          )}

          {hasFullDetails && (
            <div className="mt-3 flex justify-end">
              <button type="button" onClick={() => setShowFullDetails(v => !v)} className="inline-flex items-center gap-1.5 text-sm font-bold text-gokez-700 dark:text-gokez-400">
                <span>{showFullDetails ? 'Hide product details' : 'View product details'}</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${showFullDetails ? 'rotate-180' : ''}`} />
              </button>
            </div>
          )}

          {weightOptions.length > 1 && (
            <div className="mt-4">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">Pack size</p>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">{weightOptions.map((option, index) => {
                const optionPrice = getLinePricing(product, option.label).price;
                const isSelected = selectedWeightLabel === option.label;
                return (
                  <button key={`${option.label}-${index}`} type="button" onClick={() => { setSelectedWeightLabel(option.label); setAddNotice(''); }} className={`min-w-[7.5rem] rounded-xl border-2 px-3 py-2 text-left ${isSelected ? 'border-gokez-600 bg-gokez-50 dark:bg-gokez-950/40' : 'border-gray-200 dark:border-slate-600'}`}>
                    <span className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-gray-900 dark:text-white truncate">{option.label}</span>{isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-gokez-700" />}</span>
                    <span className="mt-1 block text-sm font-extrabold text-gray-900 dark:text-white">₹{optionPrice}</span>
                  </button>
                );
              })}</div>
            </div>
          )}

          {showFullDetails && hasFullDetails && (
            <div className="mt-3 border-t border-gray-100 pt-3 dark:border-slate-700">
              {about && <p className="mb-3 text-sm leading-relaxed text-gray-700 dark:text-slate-300 whitespace-pre-line">{about}</p>}
              {infoRows.length > 0 && <dl className="divide-y divide-gray-100 dark:divide-slate-700 rounded-xl border border-gray-100 dark:border-slate-700 overflow-hidden mb-3">{infoRows.map(([k, v]) => <div key={k} className="grid grid-cols-[minmax(0,120px)_1fr] gap-3 px-3 py-2.5 text-sm"><dt className="text-gray-500 dark:text-slate-400">{k}</dt><dd className="text-gray-900 dark:text-slate-100 break-words">{v}</dd></div>)}</dl>}
              {ingredients && <DetailBlock title="Ingredients" text={ingredients} />}
              {nutritionalInformation && <DetailBlock title="Nutritional information" text={nutritionalInformation} />}
              {allergenInformation && <DetailBlock title="Allergen information" text={allergenInformation} />}
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3">
            <div className="flex items-center gap-2 rounded-xl bg-emerald-100 px-2.5 py-2.5 dark:bg-emerald-950/40 sm:gap-3 sm:rounded-2xl sm:px-3.5 sm:py-4">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/80 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300 sm:h-11 sm:w-11">
                <svg className="h-4 w-4 sm:h-7 sm:w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/></svg>
              </div>
              <div className="min-w-0">
                <p className="line-clamp-2 text-[11px] font-bold leading-tight text-emerald-950 dark:text-emerald-50 sm:text-sm">Easy Return or Replacement</p>
                <p className="mt-0.5 line-clamp-1 text-[10px] leading-snug text-emerald-800/80 dark:text-emerald-200/80 sm:text-[11px]">Quick &amp; hassle-free</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-amber-100 px-2.5 py-2.5 dark:bg-amber-950/40 sm:gap-3 sm:rounded-2xl sm:px-3.5 sm:py-4">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/80 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300 sm:h-11 sm:w-11">
                <svg className="h-4 w-4 sm:h-7 sm:w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/></svg>
              </div>
              <div className="min-w-0">
                <p className="line-clamp-2 text-[11px] font-bold leading-tight text-amber-950 dark:text-amber-50 sm:text-sm">From Trusted Local Shop</p>
                <p className="mt-0.5 line-clamp-1 text-[10px] leading-snug text-amber-800/80 dark:text-amber-200/80 sm:text-[11px]">Nearby You.</p>
              </div>
            </div>
          </div>
        </div>
    </>
  );

  if (variant === 'page') {
    return <div className="pb-[4.75rem]">{content}{bottomBar}</div>;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>
      {bottomBar}
    </div>
  );
}
