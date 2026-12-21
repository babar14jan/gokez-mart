import { useEffect, useMemo, useState } from 'react';
import { Search, ShoppingCart, X } from 'lucide-react';
import type { Product } from '../services/api';
import ProductCard from './ProductCard';
import PageHeader from './PageHeader';
import { useCartStore } from '../store/cartStore';
import { useKeyboardDismiss } from '../utils/useKeyboardDismiss';

interface ComboSheetProps {
  title: string;
  products: Product[];
  itemNoun?: string;
  onClose: () => void;
  onOpenCart: () => void;
}

export default function ComboSheet({ title, products, itemNoun = 'combo', onClose, onOpenCart }: ComboSheetProps) {
  const itemNounPlural = itemNoun.endsWith('s') ? itemNoun : `${itemNoun}s`;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const totalItems = useCartStore(s => s.totalItems());
  const { ref: inputRef, dismiss, onKeyDown, onSurfaceClick } = useKeyboardDismiss();
  const chips = useMemo(() => {
    const names = Array.from(new Set(products.map(p => (p.categoryName || '').trim()).filter(Boolean)));
    const order = ['vegetable', 'fruit', 'mix'];
    names.sort((a, b) => {
      const ia = order.findIndex(o => a.toLowerCase().includes(o));
      const ib = order.findIndex(o => b.toLowerCase().includes(o));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
    return names.length > 1 ? ['All', ...names] : [];
  }, [products]);
  const query = search.trim().toLowerCase();
  const matches = products.filter(product => {
    if (filter !== 'All' && (product.categoryName || '').trim() !== filter) return false;
    if (!query) return true;
    return product.name.toLowerCase().includes(query) ||
      (product.localName ?? '').toLowerCase().includes(query) ||
      (product.searchAliases ?? []).some(alias => alias.toLowerCase().includes(query));
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title} onClick={onSurfaceClick}>
      <section className="absolute inset-0 flex flex-col overflow-hidden bg-white dark:bg-slate-900">
        <PageHeader
          title={title}
          onBack={onClose}
          backLabel="Back to home"
          position="static"
          backStyle="square"
          backSize="sm"
        />

        <div className="shrink-0 bg-white page-x py-2.5 dark:bg-slate-900">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 stroke-[2.5] text-slate-700 dark:text-slate-200" />
              <input ref={inputRef} type="text" inputMode="search" enterKeyHint="search" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={onKeyDown}
                placeholder={`Search ${itemNounPlural}...`}
                className="w-full rounded-xl border border-gray-300 bg-white py-2.5 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gokez-700/30 dark:border-slate-600 dark:bg-slate-700 dark:text-white dark:placeholder:text-slate-400 dark:focus:ring-gokez-700/40" />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label={`Clear ${itemNoun} search`}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full bg-gray-200 text-gray-600 transition-colors hover:bg-gray-300 dark:bg-slate-600 dark:text-slate-200 dark:hover:bg-slate-500">
                  <X className="h-3.5 w-3.5" strokeWidth={2.5} />
                </button>
              )}
            </div>

            {/* Cart — appears only once the shopper has added something; taps straight to checkout. */}
            {totalItems > 0 && (
              <button type="button" onClick={onOpenCart} aria-label={`View cart, ${totalItems} ${totalItems === 1 ? 'item' : 'items'}`}
                className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gokez-50 text-gokez-800 transition-colors hover:bg-gokez-100 dark:bg-slate-700 dark:text-gokez-300 dark:hover:bg-slate-600">
                <ShoppingCart className="h-5 w-5" />
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-gokez-700 px-1 text-[10px] font-bold text-white ring-2 ring-white dark:ring-slate-900">
                  {totalItems > 9 ? '9+' : totalItems}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="mx-auto min-h-0 w-full max-w-6xl flex-1 overflow-y-auto page-x py-3 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]" onScroll={dismiss}>
          {chips.length > 0 && (
            <div className="mb-3 flex gap-2 overflow-x-auto no-scrollbar">
              {chips.map(chip => (
                <button key={chip} type="button" onClick={() => setFilter(chip)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${filter === chip ? 'bg-gokez-700 text-white' : 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-200'}`}>
                  {chip}
                </button>
              ))}
            </div>
          )}
          {matches.length ? (
            <>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {matches.length} {matches.length === 1 ? itemNoun : itemNounPlural}
              </p>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
                {matches.map(product => <ProductCard key={product.id} product={product} />)}
              </div>
            </>
          ) : (
            <p className="py-16 text-center text-sm text-gray-500 dark:text-slate-400">No matching {itemNounPlural}</p>
          )}
        </div>
      </section>
    </div>
  );
}