import { useEffect, useState } from 'react';
import { Share } from 'lucide-react';
import { referralApi, type HomeSection, type Product } from '../services/api';
import { useCustomerAuthStore } from '../store/customerAuthStore';
import { buildReferralLink, normalizeReferralCode } from '../utils/referral';
import { openReferralLogin } from '../utils/referralLogin';

const PROMO_BACKGROUNDS: Record<string, { gradient: string; textColor: string; buttonBgColor: string; buttonTextColor: string }> = {
  gokez: { gradient: 'linear-gradient(120deg, #FFD34D 0%, #FF8A3D 100%)', textColor: '#1B2B1A', buttonBgColor: '#FFFFFF', buttonTextColor: '#1B2B1A' },
  forest: { gradient: 'linear-gradient(120deg, #1F7A4A 0%, #0E4B2E 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#14532D' },
  sunset: { gradient: 'linear-gradient(120deg, #FF6B35 0%, #C83E1D 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#9A3412' },
  berry: { gradient: 'linear-gradient(120deg, #6D28D9 0%, #DB2777 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#6B21A8' },
  ocean: { gradient: 'linear-gradient(120deg, #0EA5E9 0%, #1D4ED8 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFFFFF', buttonTextColor: '#1E40AF' },
  midnight: { gradient: 'linear-gradient(120deg, #1E293B 0%, #0F172A 100%)', textColor: '#FFFFFF', buttonBgColor: '#FFD34D', buttonTextColor: '#1B2B1A' },
  mint: { gradient: 'linear-gradient(120deg, #D1FAE5 0%, #6EE7B7 100%)', textColor: '#123524', buttonBgColor: '#FFFFFF', buttonTextColor: '#123524' },
  cream: { gradient: 'linear-gradient(120deg, #FFF7DD 0%, #FFE3A3 100%)', textColor: '#3B2A10', buttonBgColor: '#1F7A4A', buttonTextColor: '#FFFFFF' },
};

interface Props {
  section: HomeSection;
  products?: Product[];
}

export default function ReferralBanner({ section, products = [] }: Props) {
  const { isLoggedIn } = useCustomerAuthStore();
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const isReferral = (section.kind || (section as any).sectionKey) === 'referral_banner';

  useEffect(() => {
    if (!isReferral || !isLoggedIn) { setCode(''); return; }
    let cancelled = false;
    referralApi.getMe()
      .then((res: any) => {
        if (cancelled) return;
        setCode(normalizeReferralCode(res?.data?.data?.code));
      })
      .catch(() => { if (!cancelled) setCode(''); });
    return () => { cancelled = true; };
  }, [isReferral, isLoggedIn]);

  const cfg: any = section.config || {};
  const title = section.title || (isReferral ? 'Refer & Earn' : '');
  const subtitle = section.subtitle || (isReferral ? 'Refer a friend — both of you earn rewards' : '');
  const image = cfg.imageUrl || cfg.image_url || null;
  const buttonLabel = cfg.buttonText || cfg.cta || (isReferral ? 'Share' : 'Shop now');
  const featuredIds: string[] = (Array.isArray(cfg.featuredProductIds) && cfg.featuredProductIds.length
    ? cfg.featuredProductIds
    : (cfg.productId ? [cfg.productId] : [])).slice(0, 3);
  const firstFeaturedId = featuredIds[0] || '';
  const searchKeyword = typeof cfg.searchKeyword === 'string' ? cfg.searchKeyword.trim() : '';
  const featuredProducts = featuredIds
    .map((id: string) => products.find(product => product.id === id))
    .filter((product): product is Product => Boolean(product && product.photoUrl));
  const preset = PROMO_BACKGROUNDS[String(cfg.backgroundStyle || '')] || PROMO_BACKGROUNDS.gokez;
  const customGradient = cfg.backgroundFrom && cfg.backgroundTo
    ? `linear-gradient(120deg, ${cfg.backgroundFrom} 0%, ${cfg.backgroundTo} 100%)`
    : null;
  const background = cfg.backgroundStyle === 'custom' && customGradient ? customGradient : preset.gradient;
  const textColor = cfg.textColor || (image ? '#FFFFFF' : preset.textColor);
  const buttonBgColor = cfg.buttonBgColor || (cfg.buttonColor === 'banner' ? '#1F7A4A' : preset.buttonBgColor);
  const buttonTextColor = cfg.buttonTextColor || (cfg.buttonColor === 'banner' ? '#FFFFFF' : preset.buttonTextColor);

  const shareLink = buildReferralLink(code, window.location.origin);

  const openHref = (target: string) => {
    if (!target) return;
    if (target.startsWith('#')) { window.location.hash = target; window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
    if (target.startsWith('/')) { window.history.pushState({}, '', target); window.dispatchEvent(new PopStateEvent('popstate')); return; }
    if (/^(https?:|mailto:|tel:)/i.test(target)) window.location.assign(target);
  };

  const openFeatured = () => {
    if (firstFeaturedId) openHref(`/product/${firstFeaturedId}`);
  };

  const handleAction = async () => {
    if (!isReferral) {
      if (searchKeyword) {
        window.dispatchEvent(new CustomEvent('open-catalog-search', { detail: { query: searchKeyword } }));
        return;
      }
      openFeatured();
      return;
    }
    if (!isLoggedIn) { openReferralLogin('/'); return; }
    if (!shareLink) return;
    try {
      const nav = navigator as any;
      if (nav.share) { await nav.share({ title: 'Gokez Mart', text: subtitle || 'Join Gokez Mart and earn rewards.', url: shareLink }); return; }
      await navigator.clipboard.writeText(shareLink);
      setNotice('Link copied');
      window.setTimeout(() => setNotice(''), 2500);
    } catch {
      try { await navigator.clipboard.writeText(shareLink); setNotice('Link copied'); window.setTimeout(() => setNotice(''), 2500); } catch {}
    }
  };

  const rule = section.visibilityRule || 'always';
  if (rule === 'guests' && isLoggedIn) return null;
  if (rule === 'logged_in' && !isLoggedIn) return null;

  const showButton = isReferral ? (Boolean(code) || !isLoggedIn) : Boolean(buttonLabel && (searchKeyword || firstFeaturedId));
  const featuredSize = featuredProducts.length === 1
    ? 'h-20 w-20 sm:h-28 sm:w-28'
    : featuredProducts.length === 2
      ? 'h-14 w-14 sm:h-20 sm:w-20'
      : 'h-11 w-11 sm:h-16 sm:w-16';

  return (
    <section className="w-full">
      <div
        className="relative w-full overflow-hidden rounded-2xl"
        style={{ aspectRatio: (cfg.aspectRatio || '16/5').replace('/', ' / ') }}
      >
        {image ? (
          <img src={image} alt={section.title || (isReferral ? 'Refer and earn' : 'Promo banner')} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0" style={{ background }} />
        )}
        <div className="absolute inset-0 flex items-center justify-between gap-2 pl-3 pr-2 sm:gap-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              {title && <p className={isReferral ? 'truncate text-sm font-bold drop-shadow-sm sm:text-base' : 'line-clamp-2 text-sm font-bold leading-tight drop-shadow-sm sm:text-base'} style={{ color: textColor }}>{title}</p>}
              {isReferral && code && (
                <span className="shrink-0 rounded-full bg-amber-400 px-2.5 py-0.5 font-mono text-xs font-bold text-black">
                  {code}
                </span>
              )}
            </div>
            {subtitle && <p className={isReferral ? 'mt-0.5 truncate text-xs drop-shadow-sm sm:text-sm' : 'mt-0.5 line-clamp-2 text-xs leading-snug drop-shadow-sm sm:text-sm'} style={{ color: textColor, opacity: 0.9 }}>{subtitle}</p>}
            {notice && <p className="mt-1 truncate text-[11px] font-medium drop-shadow-sm" style={{ color: textColor, opacity: 0.9 }}>{notice}</p>}
            {!isReferral && showButton && (
              <button
                type="button"
                onClick={handleAction}
                className="mt-1.5 inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-bold shadow transition-opacity hover:opacity-90 sm:mt-2 sm:gap-1 sm:rounded-lg sm:px-3 sm:py-1.5 sm:text-xs"
                style={{ backgroundColor: buttonBgColor, color: buttonTextColor }}
              >
                {buttonLabel}
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {isReferral && showButton && (
              <button
                type="button"
                onClick={handleAction}
                className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-bold shadow transition-opacity hover:opacity-90 sm:gap-1 sm:rounded-lg sm:px-3 sm:py-1.5 sm:text-xs"
                style={{ backgroundColor: buttonBgColor, color: buttonTextColor }}
              >
                <Share className="hidden h-3 w-3 min-[360px]:block sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                {isReferral && !isLoggedIn ? 'Login to share' : buttonLabel}
              </button>
            )}
            {featuredProducts.length > 0 && (
              <button
                type="button"
                onClick={openFeatured}
                aria-label={`Shop ${featuredProducts[0]?.name || 'featured product'}`}
                className="flex shrink-0 items-center rounded-xl focus:outline-none focus:ring-2 focus:ring-white"
              >
                {[...featuredProducts].reverse().map((product, index) => (
                  <img
                    key={product.id}
                    src={product.photoUrl || ''}
                    alt={product.name}
                    className={`${featuredSize} rounded-lg border-2 border-white object-cover shadow-md ${index > 0 ? '-ml-3 sm:-ml-4' : ''}`}
                    style={{ zIndex: index + 1 }}
                  />
                ))}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
