import { useEffect, useState } from 'react';
import { Share } from 'lucide-react';
import { referralApi, type HomeSection } from '../services/api';
import { useCustomerAuthStore } from '../store/customerAuthStore';
import { buildReferralLink, normalizeReferralCode } from '../utils/referral';
import { openReferralLogin } from '../utils/referralLogin';

interface Props {
  section: HomeSection;
}

export default function ReferralBanner({ section }: Props) {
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
  const href = typeof cfg.href === 'string' ? cfg.href : '';
  const buttonLabel = cfg.buttonText || cfg.cta || (isReferral ? 'Share' : 'Shop now');

  const shareLink = buildReferralLink(code, window.location.origin);

  const openHref = () => {
    if (!href) return;
    if (href.startsWith('#')) { window.location.hash = href; window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
    if (href.startsWith('/')) { window.history.pushState({}, '', href); window.dispatchEvent(new PopStateEvent('popstate')); return; }
    if (/^(https?:|mailto:|tel:)/i.test(href)) window.location.assign(href);
  };

  const handleAction = async () => {
    if (!isReferral) { openHref(); return; }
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

  const showButton = isReferral ? (Boolean(code) || !isLoggedIn) : Boolean(buttonLabel && href);

  return (
    <section className="w-full">
      <div
        className="relative w-full overflow-hidden rounded-2xl"
        style={{ aspectRatio: (cfg.aspectRatio || '16/5').replace('/', ' / ') }}
      >
        {image ? (
          <img src={image} alt={section.title || (isReferral ? 'Refer and earn' : 'Promo banner')} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-r from-gokez-700 to-gokez-500" />
        )}
        <div className="absolute inset-0 flex items-center justify-between gap-2 pl-3 pr-2 sm:gap-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              {title && <p className="truncate text-sm font-bold text-white drop-shadow sm:text-base">{title}</p>}
              {isReferral && code && (
                <span className="shrink-0 rounded-full bg-amber-400 px-2.5 py-0.5 font-mono text-xs font-bold text-black">
                  {code}
                </span>
              )}
            </div>
            {subtitle && <p className="mt-0.5 truncate text-xs text-white/90 drop-shadow sm:text-sm">{subtitle}</p>}
            {notice && <p className="mt-1 truncate text-[11px] font-medium text-white/90 drop-shadow">{notice}</p>}
          </div>
          {showButton && (
            <button
              type="button"
              onClick={handleAction}
              className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-bold shadow transition-colors sm:gap-1 sm:rounded-lg sm:px-3 sm:py-1.5 sm:text-xs ${cfg.buttonColor === 'banner' ? 'bg-gokez-700 text-white hover:bg-gokez-800' : 'bg-white text-gokez-800 hover:bg-cream-50'}`}
            >
              {isReferral && <Share className="hidden h-3 w-3 min-[360px]:block sm:h-3.5 sm:w-3.5" aria-hidden="true" />}
              {isReferral && !isLoggedIn ? 'Login to share' : buttonLabel}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
