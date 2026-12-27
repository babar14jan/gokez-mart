import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Product } from '../services/api';
import { getLinePricing } from '../utils/productPricing';
import type { CartItem, AddItemResult } from './cartStore';

interface OnDemandCartState {
  items: CartItem[];
  addItem: (product: Product, unit?: string, price?: number, listPrice?: number) => AddItemResult;
  removeItem: (productId: string, unit: string) => void;
  updateQty: (productId: string, unit: string, qty: number) => void;
  reconcileWithCatalog: (products: Product[], enforceOutOfStock: boolean) => void;
  clearCart: () => void;
  totalItems: () => number;
  subtotal: () => number;
  itemSavings: () => number;
}

export const useOnDemandCartStore = create<OnDemandCartState>()(
  persist(
    (set, get) => ({
      items: [],

      addItem: (product, unit, price, listPrice) => {
        const u = unit || product.unit;
        const p = price ?? product.price;
        const basePrice = listPrice ?? product.price;
        const mrp = basePrice > p ? basePrice : p;
        set(state => {
          const items = state.items.filter(i => !(i.productId === product.id && i.unit !== u));
          const existing = items.find(i => i.productId === product.id && i.unit === u);
          if (existing) {
            return { items: items.map(i => i.productId === product.id && i.unit === u ? { ...i, quantity: i.quantity + 1, unavailable: existing.unavailable ?? false } : i) };
          }
          return { items: [...items, { productId: product.id, sourceStoreId: product.storeId, categoryId: product.categoryId, productName: product.name, unit: u, price: p, mrp, quantity: 1, unavailable: false, photoUrl: product.photoUrl, smallUrl: product.smallUrl || product.photoVariants?.[0]?.smallUrl || null, thumbnailUrl: product.thumbnailUrl || product.photoVariants?.[0]?.thumbnailUrl || null, isOnDemand: true, deliverInAmount: product.deliverInAmount ?? null, deliverInUnit: product.deliverInUnit ?? null }] };
        });
        return 'added';
      },

      removeItem: (productId, unit) => set(state => ({ items: state.items.filter(i => !(i.productId === productId && i.unit === unit)) })),

      updateQty: (productId, unit, qty) => set(state => ({
        items: qty <= 0
          ? state.items.filter(i => !(i.productId === productId && i.unit === unit))
          : state.items.map(i => i.productId === productId && i.unit === unit ? { ...i, quantity: qty } : i),
      })),

      reconcileWithCatalog: (products, enforceOutOfStock) => {
        const byId = new Map(products.map(product => [product.id, product]));
        set(state => {
          const items = state.items
            .map(item => {
              const product = byId.get(item.productId);
              if (!product) return { ...item, unavailable: true };
              if (!product.isOnDemand) return null;
              const pricing = getLinePricing(product, item.unit);
              const unavailable = !pricing.unitMatches || (enforceOutOfStock && (product.availabilityStatus === 'out_of_stock' || !product.isAvailable));
              return { ...item, price: pricing.price, mrp: pricing.mrp, unavailable, isOnDemand: true, deliverInAmount: product.deliverInAmount ?? null, deliverInUnit: product.deliverInUnit ?? null };
            })
            .filter(Boolean);
          return { items: items as CartItem[] };
        });
      },

      clearCart: () => set({ items: [] }),
      totalItems: () => get().items.filter(i => !i.unavailable).reduce((s, i) => s + i.quantity, 0),
      subtotal: () => get().items.filter(i => !i.unavailable).reduce((s, i) => s + i.price * i.quantity, 0),
      itemSavings: () => get().items.filter(i => !i.unavailable).reduce((s, i) => s + (Math.max(0, (i.mrp ?? i.price) - i.price) * i.quantity), 0),
    }),
    { name: 'gokez-on-demand-cart' }
  )
);
