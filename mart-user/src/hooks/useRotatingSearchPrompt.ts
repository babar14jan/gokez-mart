import { useEffect, useMemo, useState } from 'react';
import type { Category, Product } from '../services/api';

const ROTATION_MS = 2800;
// Keep the animated prompt short enough for the mobile search bar. Long product
// names are never cut mid-word; they fall back to the product's category.
const MAX_PRODUCT_PROMPT_LENGTH = 24;

const NET_WEIGHT_PATTERN = /\bnet\s*(?:wt|weight)\b\s*:?/gi;
const PACK_OF_PATTERN = /\b(?:pack|packs|packet|packets|combo|set|bundle)\s*(?:of\s*)?\d+\b/gi;
const MEASURE_PATTERN = /(?:\b\d+(?:\.\d+)?\s*(?:x|×)\s*)?\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|mg|l|ltr|ltrs|litre|litres|liter|liters|ml|pcs|pc|piece|pieces|pack|packs|packet|packets|dozen|doz|oz|lb|lbs)\b\.?/gi;
const EMPTY_BRACKETS_PATTERN = /[([{]\s*[)\]}]/g;
const LEADING_SEPARATOR_PATTERN = /^[\s\-–—,:;]+/;
const TRAILING_SEPARATOR_PATTERN = /[\s\-–—,:;]+$/;

/** Remove pack sizes and weights from a product name without cutting words. */
export function searchPromptName(value: string | null | undefined): string {
  return (value || '')
    .replace(NET_WEIGHT_PATTERN, ' ')
    .replace(PACK_OF_PATTERN, ' ')
    .replace(MEASURE_PATTERN, ' ')
    .replace(EMPTY_BRACKETS_PATTERN, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(LEADING_SEPARATOR_PATTERN, '')
    .replace(TRAILING_SEPARATOR_PATTERN, '')
    .trim();
}

export function useRotatingSearchPrompt(products: Product[], categories: Category[] = []): string {
  const namesJson = useMemo(() => {
    const categoryNames = new Map(categories.map(category => [category.id, category.name?.trim()]));
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (value: string | undefined | null) => {
      const prompt = value?.trim();
      const key = prompt?.toLocaleLowerCase();
      if (!prompt || !key || seen.has(key)) return;
      seen.add(key);
      list.push(prompt);
    };

    for (const product of products) {
      for (const value of [product.name, product.localName]) {
        const prompt = searchPromptName(value);
        if (!prompt || /[(),+]/.test(prompt)) continue;
        if (prompt.length <= MAX_PRODUCT_PROMPT_LENGTH) {
          add(prompt);
        } else {
          add(categoryNames.get(product.categoryId));
        }
      }
    }
    return JSON.stringify(list);
  }, [products, categories]);
  const names = useMemo(() => JSON.parse(namesJson) as string[], [namesJson]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
    if (names.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex(current => (current + 1) % names.length);
    }, ROTATION_MS);
    return () => window.clearInterval(timer);
  }, [names]);

  if (!names.length) return 'Search products...';
  return `Search for "${names[index % names.length]}"`;
}
