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
  tone?: 'green' | 'purple';
}

export default function CartQuantityControl({ quantity, onAdd, onDecrease, variant, disabled = false, hint, tone = 'green' }: CartQuantityControlProps) {
  const handle = (action: () => void) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (disabled) return;
    action();
  };

  if (variant === 'card') {
    const isPurple = tone === 'purple';
    return (
      <div
        className={`flex items-center overflow-hidden rounded-lg transition-[width] duration-200 ease-out ${disabled ? 'opacity-40' : ''} ${
          quantity === 0
            ? (isPurple ? 'h-[30px] w-[72px] border-2 border-purple-600 bg-purple-600' : 'h-[30px] w-[72px] border-2 border-gokez-600 bg-white')
            : (isPurple ? 'h-[30px] w-[88px] border border-purple-600 bg-purple-600 p-0.5' : 'h-[30px] w-[88px] border border-gokez-700 bg-gradient-to-r from-gokez-700 via-gokez-500 to-gokez-700 p-0.5')
        }`}
      >
        {quantity === 0 ? (
          <button type="button" onClick={handle(onAdd)} disabled={disabled} className={`flex h-full w-full flex-col items-center justify-center gap-0.5 transition-colors active:scale-[0.98] ${isPurple ? 'text-white hover:bg-purple-700' : 'text-gokez-700 hover:bg-gokez-50'}`} aria-label="Add to cart">
            <span className="text-[11px] font-extrabold leading-none tracking-wide">ADD</span>
            {hint && <span className={`text-[8px] font-semibold leading-none ${isPurple ? 'text-purple-100' : 'text-black'}`}>{hint}</span>}
          </button>
        ) : (
          <>
            <button type="button" onClick={handle(onDecrease)} disabled={disabled} className={`flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-white transition-colors ${isPurple ? 'hover:bg-purple-700 active:bg-purple-800' : 'hover:bg-gokez-700 active:bg-gokez-800'}`} aria-label="Remove one from cart">
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-0 flex-1 text-center text-xs font-extrabold tabular-nums text-white" aria-live="polite">{quantity}</span>
            <button type="button" onClick={handle(onAdd)} disabled={disabled} className={`flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-white transition-colors ${isPurple ? 'hover:bg-purple-700 active:bg-purple-800' : 'hover:bg-gokez-700 active:bg-gokez-800'}`} aria-label="Add one more to cart">
              <Plus className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    );
  }

  if (quantity === 0) {
    const isPurple = tone === 'purple';
    return (
      <button type="button" onClick={handle(onAdd)} disabled={disabled} className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border-2 px-3 text-sm font-extrabold tracking-wide transition-colors disabled:opacity-40 ${isPurple ? 'border-purple-600 bg-purple-600 text-white hover:bg-purple-700' : 'border-gokez-600 bg-white text-gokez-700 hover:bg-gokez-50'}`} aria-label="Add to cart">
        ADD
      </button>
    );
  }

  const isPurple = tone === 'purple';
  return (
    <div className={`flex h-10 w-full items-center justify-between rounded-xl border p-0.5 ${disabled ? 'opacity-40' : ''} ${isPurple ? 'border-purple-600 bg-purple-600' : 'border-gokez-700 bg-gradient-to-r from-gokez-700 to-gokez-800'}`}>
      <button type="button" onClick={handle(onDecrease)} disabled={disabled} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white transition-colors ${isPurple ? 'hover:bg-purple-700 active:bg-purple-800' : 'hover:bg-gokez-800 active:bg-gokez-900'}`} aria-label="Remove one from cart">
        <Minus className="h-4 w-4" strokeWidth={2.5} />
      </button>
      <span className="text-sm font-extrabold tabular-nums text-white" aria-live="polite">{quantity}</span>
      <button type="button" onClick={handle(onAdd)} disabled={disabled} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white transition-colors ${isPurple ? 'hover:bg-purple-700 active:bg-purple-800' : 'hover:bg-gokez-800 active:bg-gokez-900'}`} aria-label="Add one more to cart">
        <Plus className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}