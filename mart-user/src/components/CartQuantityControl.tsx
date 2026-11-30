import { Minus, Plus } from 'lucide-react';

interface CartQuantityControlProps {
  quantity: number;
  onAdd: () => void;
  onDecrease: () => void;
  variant: 'card' | 'sheet';
  /** Freezes the control (used while an order is being placed). */
  disabled?: boolean;
  /** Small secondary line shown inside the card ADD button. */
  hint?: string;
}

export default function CartQuantityControl({ quantity, onAdd, onDecrease, variant, disabled = false, hint }: CartQuantityControlProps) {
  const handle = (action: () => void) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (disabled) return;
    action();
  };

  if (variant === 'card') {
    return (
      <div
        className={`flex items-center overflow-hidden rounded-lg transition-[width] duration-200 ease-out ${disabled ? 'opacity-40' : ''} ${
          quantity === 0
            ? 'h-[30px] w-[72px] border-2 border-gokez-600 bg-white'
            : 'h-[30px] w-[88px] border border-gokez-700 bg-gradient-to-r from-gokez-700 via-gokez-500 to-gokez-700 p-0.5'
        }`}
      >
        {quantity === 0 ? (
          <button type="button" onClick={handle(onAdd)} disabled={disabled} className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-gokez-700 transition-colors hover:bg-gokez-50 active:scale-[0.98]" aria-label="Add to cart">
            <span className="text-[11px] font-extrabold leading-none tracking-wide">ADD</span>
            {hint && <span className="text-[8px] font-semibold leading-none text-black">{hint}</span>}
          </button>
        ) : (
          <>
            <button type="button" onClick={handle(onDecrease)} disabled={disabled} className="flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-white transition-colors hover:bg-gokez-700 active:bg-gokez-800" aria-label="Remove one from cart">
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-0 flex-1 text-center text-xs font-extrabold tabular-nums text-white" aria-live="polite">{quantity}</span>
            <button type="button" onClick={handle(onAdd)} disabled={disabled} className="flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-white transition-colors hover:bg-gokez-700 active:bg-gokez-800" aria-label="Add one more to cart">
              <Plus className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    );
  }

  if (quantity === 0) {
    return (
      <button type="button" onClick={handle(onAdd)} disabled={disabled} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border-2 border-gokez-600 bg-white px-3 text-sm font-extrabold tracking-wide text-gokez-700 transition-colors hover:bg-gokez-50 disabled:opacity-40" aria-label="Add to cart">
        ADD
      </button>
    );
  }

  return (
    <div className={`flex h-10 w-full items-center justify-between rounded-xl border border-gokez-700 bg-gradient-to-r from-gokez-700 to-gokez-800 p-0.5 ${disabled ? 'opacity-40' : ''}`}>
      <button type="button" onClick={handle(onDecrease)} disabled={disabled} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white transition-colors hover:bg-gokez-800 active:bg-gokez-900" aria-label="Remove one from cart">
        <Minus className="h-4 w-4" strokeWidth={2.5} />
      </button>
      <span className="text-sm font-extrabold tabular-nums text-white" aria-live="polite">{quantity}</span>
      <button type="button" onClick={handle(onAdd)} disabled={disabled} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white transition-colors hover:bg-gokez-800 active:bg-gokez-900" aria-label="Add one more to cart">
        <Plus className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}