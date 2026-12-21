import type { Product } from '../services/api';
import { productLabelParts } from '../utils/productLabel';
import { getDiscountedPrice } from '../utils/productPricing';

interface ComboRowCardProps {
  product: Product;
}

export default function ComboRowCard({ product }: ComboRowCardProps) {
  const { primary, secondary } = productLabelParts(product);
  const unit = product.weightOptions?.[0]?.label ?? product.unit;
  const price = getDiscountedPrice(product);
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold leading-[1.3] text-ink dark:text-white">{primary}</p>
        {secondary && <p className="truncate text-[11px] leading-4 text-gray-500 dark:text-slate-400">{secondary}</p>}
        <p className="text-[11px] leading-none text-gray-500 dark:text-slate-400">{unit}</p>
      </div>
      <div className="shrink-0 text-base font-extrabold leading-none text-ink dark:text-white">₹{price}</div>
    </div>
  );
}
