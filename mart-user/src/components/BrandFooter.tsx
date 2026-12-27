import { BRAND_NAME } from '../constants/brand';
import { useCartStore } from '../store/cartStore';
import { useOnDemandCartStore } from '../store/onDemandCartStore';

export default function BrandFooter() {
  const hasRegularCart = useCartStore((s) => s.totalItems() > 0);
  const hasOnDemandCart = useOnDemandCartStore((s) => s.items.length > 0);
  const hasCart = hasRegularCart || hasOnDemandCart;

  return (
    <footer className={`bg-[#F5F5F5] px-5 pt-8 dark:bg-slate-800/70 ${hasCart ? 'pb-[calc(10rem+env(safe-area-inset-bottom,0px))]' : 'pb-8'}`}>
      <div className="mx-auto max-w-4xl">
        <p className="max-w-none text-left text-[clamp(20px,6.6vw,28px)] font-extrabold leading-[1.15] tracking-[-0.02em] text-[#C9CDD3] sm:text-[34px] lg:text-[38px]">
          <span className="whitespace-nowrap" style={{ fontSize: 'calc(1em - 3pt)' }}>Your neighbourhood shops,</span>{' '}
          <span className="whitespace-nowrap">now delivering in minutes <span aria-hidden="true">💚</span></span>
        </p>

        <div className="mt-4 border-t border-[#C9CDD3]/40 pt-4 text-[#C9CDD3]">
          <p className="text-base font-bold leading-tight sm:text-lg">{BRAND_NAME}</p>
          <div aria-hidden="true" className="select-none">
            <br />
            <br />
            <br />
          </div>
        </div>
      </div>
    </footer>
  );
}
