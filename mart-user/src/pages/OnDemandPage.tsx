import { useEffect, useState } from 'react';
import { ChevronLeft, Search, ShoppingBag, ShoppingCart, ArrowRight, User } from 'lucide-react';
import type { HomeSection, Product, Subcategory } from '../services/api';
import ProductCard from '../components/ProductCard';
import ProductDetailSheet from '../components/ProductDetailSheet';
import { BannerSlider, openBannerHref, resolveOnDemandBannerHref } from '../components/HomeSections';
import { useOnDemandCartStore } from '../store/onDemandCartStore';

interface OnDemandPageProps {
  sections: HomeSection[];
  products: Product[];
  subcategories?: Subcategory[];
  zoneName?: string;
  onBack: () => void;
  onCheckout: () => void;
  onAccount: () => void;
  onSelectCategory: (slug: string) => void;
}

function leadHours(product: Product): number {
  if (!product.deliverInAmount) return Number.MAX_SAFE_INTEGER;
  return product.deliverInAmount * (product.deliverInUnit === 'days' ? 24 : 1);
}

export default function OnDemandPage({ sections, products, subcategories = [], zoneName, onBack, onCheckout, onAccount, onSelectCategory }: OnDemandPageProps) {
  const [query, setQuery] = useState('');
  const [activeSubcategoryId, setActiveSubcategoryId] = useState<string | 'all'>('all');
  const [detailProductId, setDetailProductId] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('product')
  );
  const cartItems = useOnDemandCartStore(s => s.items);
  const cartCount = cartItems.filter(i => !i.unavailable).reduce((s, i) => s + i.quantity, 0);
  const cartTotal = cartItems.filter(i => !i.unavailable).reduce((s, i) => s + i.price * i.quantity, 0);
  useEffect(() => {
    const sync = () => setDetailProductId(new URLSearchParams(window.location.search).get('product'));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const banners = sections
    .filter(section => section.isEnabled !== false)
    .map(section => {
      const cfg = section.config || {};
      const featuredProduct = cfg.productId ? products.find(p => p.id === cfg.productId) : undefined;
      const bannerImage = cfg.imageUrl || featuredProduct?.photoUrl || null;
      if (!bannerImage && !featuredProduct) return null;
      return {
        section,
        cfg,
        title: section.title || 'On demand',
        subtitle: section.subtitle || null,
        bannerImage,
        href: resolveOnDemandBannerHref(section) || (featuredProduct ? `/on-demand?product=${featuredProduct.id}` : null),
        buttonText: cfg.buttonText || cfg.cta || null,
      };
    })
    .filter(Boolean) as Array<{
      section: HomeSection;
      cfg: any;
      title: string;
      subtitle: string | null;
      bannerImage: string | null;
      href: string | null;
      buttonText: string | null;
    }>;

  const renderBanner = (banner: (typeof banners)[number]) => (
    <div className="relative w-full rounded-2xl overflow-hidden">
      {banner.bannerImage
        ? <img src={banner.bannerImage} alt={banner.cfg.alt || banner.title} loading="lazy" className="w-full h-44 sm:h-56 object-cover" />
        : <div className="h-44 w-full bg-gradient-to-r from-gokez-700 to-gokez-500 sm:h-56" />}
      {(banner.buttonText) && (
        <div className="absolute inset-0 flex flex-col justify-end p-4 bg-gradient-to-t from-black/60 to-transparent">
          {banner.cfg.showTitleInBanner !== false && banner.title && <p className="text-base font-bold text-white">{banner.title}</p>}
          {banner.subtitle && <p className="text-xs text-white/90 mt-0.5">{banner.subtitle}</p>}
          {banner.buttonText && banner.href && (
            <button type="button" onClick={(e: any) => { e.preventDefault(); e.stopPropagation(); openBannerHref(banner.href!, onSelectCategory); }} className="mt-2 self-start inline-flex items-center rounded-full border border-white/60 bg-white px-3.5 py-2 text-xs font-bold text-gokez-800 shadow-sm transition-colors hover:bg-cream-50">{banner.buttonText}</button>
          )}
          {banner.buttonText && !banner.href && (
            <span className="mt-2 self-start inline-flex items-center px-3 py-1.5 rounded-lg bg-white/90 text-gray-900 text-xs font-semibold border border-white/60 shadow-sm">{banner.buttonText}</span>
          )}
        </div>
      )}
    </div>
  );

  const onDemand = products
    .filter(p => p.availabilityStatus !== 'hidden')
    .sort((a, b) => leadHours(a) - leadHours(b) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
  const orderedSubcategories = [...subcategories]
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name));
  const effectiveSubcategoryId = activeSubcategoryId === 'all' || !orderedSubcategories.some(s => s.id === activeSubcategoryId)
    ? (orderedSubcategories[0]?.id ?? 'all')
    : activeSubcategoryId;
  const detailProduct = detailProductId
    ? products.find(p => p.id === detailProductId && p.availabilityStatus !== 'hidden')
    : undefined;
  const closeDetail = () => {
    setDetailProductId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('product');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  };
  const q = query.trim().toLowerCase();
  const visibleOnDemand = onDemand.filter(p => {
    if (effectiveSubcategoryId !== 'all' && p.subcategoryId && String(p.subcategoryId) !== effectiveSubcategoryId) return false;
    if (!q) return true;
    const name = String(p.name || '').toLowerCase();
    const local = String(p.localName || '').toLowerCase();
    return name.includes(q) || local.includes(q);
  });

  return (
    <div>
      <div className="ios-status-surface sticky top-0 z-20 bg-gradient-to-b from-purple-800 to-purple-400 pt-[env(safe-area-inset-top)] dark:bg-[#18191a] dark:bg-none">
        <div className="mx-auto flex min-h-[calc(2.75rem+env(safe-area-inset-top))] max-w-6xl items-center gap-2 page-x">
          <button onClick={onBack} className="ios-status-back subpage-back flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50" aria-label="Back">
            <ChevronLeft className="h-5 w-5" strokeWidth={2.5} />
          </button>
          <div className="ios-status-shift min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold leading-tight text-white sm:text-[15px]">On Demand delivery</p>
            {zoneName && <p className="truncate text-[12px] font-normal leading-tight text-purple-100 dark:text-slate-300">{zoneName}</p>}
          </div>
          <button type="button" onClick={onAccount} aria-label="Account" className="ios-status-shift inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 lg:px-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black shadow-sm ring-1 ring-black/5">
              <User className="h-6 w-6" fill="currentColor" />
            </span>
            <span className="hidden lg:inline">Account</span>
          </button>
          <button type="button" onClick={onCheckout} aria-label="Cart" className="relative hidden shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:inline-flex">
            <ShoppingCart className="h-4 w-4" />
            <span className="hidden lg:inline">Cart</span>
            {cartCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-purple-800 shadow-sm">
                {cartCount > 9 ? '9+' : cartCount}
              </span>
            )}
          </button>
        </div>
        <div className="ios-status-search mx-auto max-w-6xl page-x pb-1">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 stroke-[2.5] text-gray-900 dark:text-white" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search on demand delivery items"
              className="block w-full overflow-hidden whitespace-nowrap rounded-xl border border-gokez-400 bg-white py-2 pl-9 pr-3 text-[15px] leading-5 text-gray-700 shadow-sm placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-gokez-400 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200 dark:placeholder:text-slate-400 dark:focus:ring-gokez-700"
            />
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-6xl space-y-5 page-x pt-4">

      <div className="compact-tabs" role="tablist" aria-label="On demand subcategories">
        {orderedSubcategories.map(s => (
          <button key={s.id} type="button" role="tab" aria-selected={effectiveSubcategoryId === s.id} onClick={() => setActiveSubcategoryId(s.id)} className="compact-tab">{s.name}</button>
        ))}
      </div>

      {banners.length === 1 && renderBanner(banners[0])}
      {banners.length > 1 && (
        <BannerSlider count={banners.length}>
          {banners.map(banner => (
            <div key={banner.section.id} className="w-[88%] min-w-[88%] snap-start sm:w-[70%] sm:min-w-[70%]">
              {renderBanner(banner)}
            </div>
          ))}
        </BannerSlider>
      )}

      {visibleOnDemand.length === 0 ? (
        <div className="text-center py-20">
          <div className="text-5xl mb-3">⏳</div>
          <p className="text-base font-semibold text-gray-900 dark:text-white mb-1">No on-demand products yet</p>
          <p className="text-sm text-gray-500 dark:text-slate-400">Check back soon — new made-to-order items are added often.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
          {visibleOnDemand.map(p => <ProductCard key={p.id} product={p} cartMode="on_demand" />)}
        </div>
      )}
      </div>

      {cartCount > 0 && (
        <div className="fixed left-1/2 z-30 -translate-x-1/2 sm:hidden" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
          <button
            type="button"
            onClick={onCheckout}
            className="relative flex items-center justify-center gap-2.5 rounded-full border border-[#C084FC]/40 bg-[#7E22CE] px-5 py-2 text-white shadow-lg shadow-purple-900/30 ring-1 ring-inset ring-[#C084FC]/40 transition-all hover:bg-[#6B21A8] active:scale-95 whitespace-nowrap dark:bg-purple-700 dark:hover:bg-purple-600 dark:ring-purple-400/30"
          >
            <ShoppingBag className="w-5 h-5 flex-shrink-0" />
            <div className="flex flex-col items-center leading-tight">
              <span className="text-sm font-bold">On Demand Cart</span>
              <span className="text-xs font-semibold text-white/85">{cartCount} {cartCount === 1 ? 'item' : 'items'} · ₹{cartTotal.toFixed(0)}</span>
            </div>
            <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-white/15">
              <ArrowRight className="h-4 w-4 text-white" strokeWidth={2.5} />
            </span>
          </button>
        </div>
      )}

      {detailProduct && (
        <ProductDetailSheet
          key={detailProduct.id}
          product={detailProduct}
          cartMode="on_demand"
          onClose={closeDetail}
        />
      )}
    </div>
  );
}
