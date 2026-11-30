import { useEffect, useRef, useState } from 'react';
import type { Product } from '../services/api';
import ProductDetailContent from './ProductDetailContent';

interface Props { product: Product; onClose: () => void }

export default function ProductDetailSheet({ product, onClose }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef(0);

  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);

  const handleTouchStart = (e: React.TouchEvent) => { if (e.touches.length !== 1) return; startYRef.current = e.touches[0].clientY; setDragging(true); };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (!dragging) return;
    const scroller = scrollRef.current;
    if (scroller && scroller.scrollTop > 0) return;
    const delta = e.touches[0].clientY - startYRef.current;
    if (delta > 0) { setDragY(delta); e.preventDefault(); }
  };
  const handleTouchEnd = () => { if (!dragging) return; setDragging(false); if (dragY > 80) onClose(); else setDragY(0); };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`${product.name} details`} onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm" />
      <div
        ref={sheetRef}
        className="relative flex h-[100dvh] sm:h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-none sm:rounded-3xl bg-white shadow-2xl dark:bg-slate-800 transition-transform"
        style={{ transform: dragY > 0 ? `translateY(${dragY}px)` : undefined }}
        onClick={e => e.stopPropagation()}
      >
        <ProductDetailContent
          product={product}
          variant="sheet"
          onClose={onClose}
          scrollRef={scrollRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        />
      </div>
    </div>
  );
}
