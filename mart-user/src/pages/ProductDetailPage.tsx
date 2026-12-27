import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { storeApi, type Product } from '../services/api';
import ProductDetailContent from '../components/ProductDetailContent';

export default function ProductDetailPage({ productId, onBack }: { productId: string; onBack: () => void }) {
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    storeApi.getProduct(productId, undefined, { fresh: true })
      .then(res => { if (!cancelled) setProduct(res.data.data || null); })
      .catch(() => { if (!cancelled) setError('Could not load product.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [productId]);

  if (loading) return <div className="flex min-h-[40vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-gokez-600" /></div>;
  if (error || !product) return <div className="p-6 text-center"><p className="text-sm text-gray-600 dark:text-slate-300">{error || 'Product not found.'}</p><button onClick={onBack} className="mt-3 text-sm font-semibold text-gokez-700">Go back</button></div>;

  const isOnDemand = Boolean(product.isOnDemand)
    || /(^|[-_\s])on[-_\s]?demand($|[-_\s])/i.test(`${product.categorySlug || ''} ${product.categoryName || ''}`);

  return (
    <div className="bg-white dark:bg-slate-800 min-h-full">
      <ProductDetailContent product={product} variant="page" cartMode={isOnDemand ? 'on_demand' : 'regular'} onClose={onBack} />
    </div>
  );
}
