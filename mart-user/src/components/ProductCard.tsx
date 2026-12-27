import { useState } from 'react';
import { Leaf } from 'lucide-react';
import type { Product } from '../services/api';
import { useCartStore } from '../store/cartStore';
import { useOnDemandCartStore } from '../store/onDemandCartStore';
import { productLabelParts } from '../utils/productLabel';
import { getDiscountedPrice, getLinePricing } from '../utils/productPricing';
import ProductDetailSheet from './ProductDetailSheet';
import CartQuantityControl from './CartQuantityControl';
import SmartImage from './SmartImage';
import { useFinePointer } from '../utils/useFinePointer';

interface ProductCardProps {
  product: Product;
  /** Freezes the ADD/qty control (used while an order is being placed). */
  disabled?: boolean;
  /** Called after the cart is updated from this card's ADD/+ control. */
  onAdd?: () => void;
  cartMode?: 'regular' | 'on_demand';
}

export { getDiscountedPrice };

export default function ProductCard({ product, disabled = false, onAdd, cartMode }: ProductCardProps) {
  const mode = cartMode || 'regular';
  const regular = useCartStore();
  const onDemand = useOnDemandCartStore();
  const { items, addItem, updateQty } = mode === 'on_demand' ? onDemand : regular;
  const [showDetail, setShowDetail] = useState(false);
  // Touch devices emulate :hover on tap and keep it until the next tap, which
  // made the card lift/zoom while pressing ADD and snap back on release — the
  // "shake"/"blink" feedback. Only apply hover motion where a real pointer can
  // hover; touch keeps the original press-to-scale feel.
  const finePointer = useFinePointer();

  const options = product.weightOptions?.length ? product.weightOptions : null;
  const optionLabels = options ? options.map(option => option.label) : null;
  const hasMultipleOptions = (options?.length ?? 0) > 1;
  const primaryOption = options?.find(option => option.label === product.unit) || null;
  const firstOption = primaryOption || options?.[0] || null;
  const baseOptionPrice = firstOption ? firstOption.price : product.price;
  const discountedPrice = getDiscountedPrice(product);
  const baseDiscount = firstOption
    ? (firstOption === primaryOption ? (firstOption.discountPercent ?? product.discountPercent ?? 0) : (firstOption.discountPercent ?? 0))
    : (product.discountPercent || 0);
  const savings = baseDiscount > 0 ? Math.round(baseOptionPrice - discountedPrice) : 0;
  const productCartItems = items.filter(i => i.productId === product.id && (!optionLabels || i.unit === product.unit || optionLabels.includes(i.unit)));
  const qty = productCartItems.reduce((sum, i) => sum + i.quantity, 0);
  const isOutOfStock = product.availabilityStatus === 'out_of_stock' || !product.isAvailable;
  const { primary: primaryName, secondary: secondaryName } = productLabelParts(product);
  const openDetail = () => setShowDetail(true);

  const handleAdd = () => {
    if (hasMultipleOptions) {
      if (qty > 0) {
        const entry = productCartItems.find(i => i.quantity > 0);
        if (entry) {
          const pricing = getLinePricing(product, entry.unit);
          addItem(product, entry.unit, pricing.price, pricing.mrp);
        }
        return;
      }
      setShowDetail(true);
      return;
    }
    const result = addItem(product, firstOption?.label || product.unit, discountedPrice, firstOption ? baseOptionPrice : undefined);
    if (result === 'added') onAdd?.();
  };

  const handleDecrease = () => {
    if (hasMultipleOptions) {
      const entry = productCartItems.find(i => i.quantity > 0);
      if (entry) updateQty(product.id, entry.unit, entry.quantity - 1);
      return;
    }
    updateQty(product.id, firstOption?.label || product.unit, qty - 1);
  };

  return (
    <>
      <div className={`group relative flex h-full flex-col overflow-hidden rounded-xl border border-cream-200 bg-white shadow-card transition-[transform,box-shadow] duration-200 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 ${finePointer ? 'hover:-translate-y-0.5 hover:shadow-lift' : ''}`}>
        <button
          type="button"
          onClick={openDetail}
          aria-label={`View ${product.name}`}
          className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gokez-500"
        />
        <div className="pointer-events-none relative z-10 aspect-square overflow-hidden bg-white dark:bg-slate-800">
          <SmartImage
            src={product.thumbnailUrl || product.photoVariants?.[0]?.thumbnailUrl || product.photoUrl}
            alt={product.name}
            className="h-full w-full"
            imgClassName={`object-cover ${finePointer ? 'transition-transform duration-300 group-hover:scale-[1.03]' : ''} ${isOutOfStock ? 'opacity-40' : ''}`}
            fallback={
              <div className="flex h-full w-full items-center justify-center bg-white text-gokez-300 dark:bg-slate-800 dark:text-slate-500">
                <Leaf className="h-8 w-8" aria-hidden="true" />
              </div>
            }
          />

          {(() => { const isProduce = /vegetable|fruit|fresh/i.test(product.categoryName || ''); const ft = product.foodType || ''; return !isProduce && (ft === 'veg' || ft === 'non_veg' || ft === 'egg'); })() && (
            <span className="absolute left-1.5 bottom-1.5 z-10 rounded bg-white/90 px-1 py-0.5 text-xs leading-none shadow-sm dark:bg-slate-900/90" title={product.foodType || ''} aria-label={product.foodType === 'veg' ? 'Veg' : product.foodType === 'egg' ? 'Egg' : 'Non-veg'}>
              {product.foodType === 'veg' ? '🟢' : product.foodType === 'egg' ? '🟤' : '🔴'}
            </span>
          )}
          <div className="absolute left-1.5 top-1.5 z-10 flex flex-col items-start gap-1">
            {savings > 0 && !isOutOfStock && (
              <span className="rounded-md border border-red-700/40 bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(127,29,29,0.35)]">
                {baseDiscount}% OFF
              </span>
            )}
          </div>

          {isOutOfStock && (
            <div className="absolute inset-0 flex items-end justify-center bg-white/65 p-2 dark:bg-slate-800/65">
              <span className="rounded-full bg-ink px-2.5 py-1 text-[10px] font-bold text-white">Out of stock</span>
            </div>
          )}

        </div>

        <div className="pointer-events-none relative flex flex-1 flex-col px-2 pb-2.5 pt-1.5 dark:bg-slate-800">
          {/* Straddles the image/text boundary so it breaks the divider line,
              nudged right and down from the old in-image corner. */}
          {!isOutOfStock && (
            <div className="pointer-events-auto absolute -top-[26px] right-0.5 z-20 flex flex-col items-end gap-0.5">
              <CartQuantityControl
                variant="card"
                quantity={qty}
                disabled={disabled}
                hint={hasMultipleOptions ? `${options!.length} options` : undefined}
                tone="green"
                onAdd={handleAdd}
                onDecrease={handleDecrease}
              />
            </div>
          )}
          <div className={`mb-0.5 ${secondaryName ? 'min-h-[2.6em]' : ''}`}>
            <p className={`${secondaryName ? 'line-clamp-2' : ''} text-[13px] font-semibold leading-[1.3] text-ink dark:text-white`}>{primaryName}</p>
            {secondaryName && <p className="truncate text-[11px] leading-4 text-gray-500 dark:text-slate-400">{secondaryName}</p>}
          </div>
          <p className="text-[11px] font-medium leading-none text-gray-500 dark:text-slate-400">
            {firstOption ? firstOption.label : product.unit}
          </p>
          <div className="mt-auto flex flex-wrap items-baseline gap-x-1.5 pt-1.5">
            <span className="text-base font-extrabold leading-none text-ink dark:text-white">₹{discountedPrice}</span>
            {savings > 0 && (
              <span className="text-[11px] font-semibold leading-none text-gray-400 line-through dark:text-slate-500">₹{baseOptionPrice}</span>
            )}
          </div>
          {product.isOnDemand && !!product.deliverInAmount && product.deliverInUnit && (
            <div className="mt-2 -mx-2 -mb-2.5 border-t border-purple-100 bg-purple-50 px-2 py-1.5 dark:border-purple-900/40 dark:bg-purple-900/20">
              <p className="text-center text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                Deliver in {product.deliverInAmount} {product.deliverInUnit}
              </p>
            </div>
          )}
        </div>
      </div>

      {showDetail && (
        <ProductDetailSheet
          key={product.id}
          product={product}
          cartMode={mode}
          onClose={() => setShowDetail(false)}
        />
      )}
    </>
  );
}
