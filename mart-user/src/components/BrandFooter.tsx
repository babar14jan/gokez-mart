import { BRAND_NAME, BRAND_SLOGAN } from '../constants/brand';
import { useCartStore } from '../store/cartStore';

export default function BrandFooter() {
  const hasCart = useCartStore((s) => s.totalItems() > 0);

  return (
    <footer className={`mt-8 bg-[#F5F5F5] px-5 pt-8 dark:bg-slate-800/70 ${hasCart ? 'pb-[calc(10rem+env(safe-area-inset-bottom,0px))]' : 'pb-8'}`}>
      <div className="mx-auto max-w-4xl">
        <p className="max-w-[16ch] text-left text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] text-[#C9CDD3] sm:max-w-none sm:text-[34px] lg:text-[38px]">
          Delivered from your neighbourhood shops in minutes.{' '}
          <span aria-hidden="true">💚</span>
        </p>

        <div className="mt-4 border-t border-[#C9CDD3]/40 pt-4 text-[#C9CDD3]">
          <p className="text-base font-bold leading-tight sm:text-lg">{BRAND_NAME}</p>
          <p className="mt-0.5 text-[11px] font-medium sm:text-xs">{BRAND_SLOGAN}</p>
        </div>
      </div>
    </footer>
  );
}
