import { useEffect } from 'react';
import type { Product } from '../services/api';
import ProductDetailContent from './ProductDetailContent';

interface Props { product: Product; onClose: () => void; cartMode?: 'regular' | 'on_demand' }

export default function ProductDetailSheet({ product, onClose, cartMode = 'regular' }: Props) {
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);

  return (
    <div className="app-viewport-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`${product.name} details`} onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm" />
      <div
        className="relative flex h-full sm:h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-none sm:rounded-3xl bg-white shadow-2xl dark:bg-slate-800"
        onClick={e => e.stopPropagation()}
      >
        <ProductDetailContent
          product={product}
          variant="sheet"
          cartMode={cartMode}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
