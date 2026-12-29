import { useState } from 'react';
import { Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { carouselApi, homeSectionsApi } from '../services/api';
import SmartImage from '../components/SmartImage';

interface Props {
  storeId: string;
  sections: any[];
  products: any[];
  reload: () => Promise<void>;
}

const inp = "w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40";

interface BannerForm {
  title: string;
  subtitle: string;
  isEnabled: boolean;
  showOnHome: boolean;
  showViewAll: boolean;
  showTitleInBanner: boolean;
  imageUrl: string;
  featuredProductId: string;
  buttonText: string;
  href: string;
}

const emptyForm = (): BannerForm => ({
  title: 'On demand',
  subtitle: '',
  isEnabled: true,
  showOnHome: false,
  showViewAll: true,
  showTitleInBanner: true,
  imageUrl: '',
  featuredProductId: '',
  buttonText: 'Shop now',
  href: '',
});

const formFromSection = (section: any): BannerForm => {
  const cfg = section.config || {};
  return {
    title: section.title || 'On demand',
    subtitle: section.subtitle || '',
    isEnabled: section.isEnabled !== false,
    showOnHome: cfg.showOnHome === true || cfg.showOnHome === 'true',
    showViewAll: cfg.viewAllStyle !== 'none',
    showTitleInBanner: cfg.showTitleInBanner !== false,
    imageUrl: cfg.imageUrl || '',
    featuredProductId: cfg.productId || '',
    buttonText: cfg.buttonText || '',
    href: cfg.productId ? '' : (cfg.href || ''),
  };
};

export default function OnDemandManager({ storeId, sections, products, reload }: Props) {
  const ordered = [...sections].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<BannerForm>(emptyForm);
  const [uploading, setUploading] = useState(false);
  const [savingBanner, setSavingBanner] = useState(false);

  const setField = <K extends keyof BannerForm>(key: K, value: BannerForm[K]) =>
    setForm(previous => ({ ...previous, [key]: value }));

  const startNew = () => {
    setForm(emptyForm());
    setEditingId('new');
  };

  const startEdit = (section: any) => {
    setForm(formFromSection(section));
    setEditingId(section.id);
  };

  const uploadBanner = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const res: any = await carouselApi.uploadImage(file, 'banner');
      const url = res?.data?.data?.url || res?.data?.url || res?.data?.data?.photoUrl;
      if (url) setField('imageUrl', url);
      else alert('Upload failed');
    } catch (e: any) { alert(e?.response?.data?.error || 'Upload failed'); }
    finally { setUploading(false); }
  };

  const saveBanner = async () => {
    if (!form.title.trim()) { alert('A banner title is required'); return; }
    setSavingBanner(true);
    try {
      const data = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        isEnabled: form.isEnabled,
        layout: 'hero',
        badge: null,
        visibilityRule: 'always',
        config: {
          imageUrl: form.imageUrl.trim() || null,
          showTitleInBanner: form.showTitleInBanner,
          productId: form.featuredProductId || null,
          buttonText: form.buttonText.trim() || null,
          href: form.featuredProductId ? `/on-demand?product=${form.featuredProductId}` : (form.href.trim() || null),
          alt: form.title.trim(),
          showOnHome: form.showOnHome,
          viewAllStyle: form.showViewAll ? 'button' : 'none',
        },
      };
      if (editingId && editingId !== 'new') await homeSectionsApi.update(storeId, editingId, data);
      else await homeSectionsApi.create(storeId, { ...data, kind: 'on_demand' });
      setEditingId(null);
      await reload();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Failed to save banner');
    } finally { setSavingBanner(false); }
  };

  const deleteBanner = async (section: any) => {
    if (!window.confirm(`Delete the "${section.title}" on demand banner?`)) return;
    try {
      await homeSectionsApi.delete(storeId, section.id);
      if (editingId === section.id) setEditingId(null);
      await reload();
    } catch (e: any) { alert(e?.response?.data?.error || 'Failed to delete banner'); }
  };

  const toggleEnabled = async (section: any) => {
    try {
      await homeSectionsApi.update(storeId, section.id, { isEnabled: section.isEnabled === false });
      await reload();
    } catch (e: any) { alert(e?.response?.data?.error || 'Failed to update banner'); }
  };

  const featuredProduct = products.find((p: any) => p.id === form.featuredProductId);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40 px-4 py-3">
        <p className="text-xs text-amber-900 dark:text-amber-200">
          On demand — create multiple banners for on demand items. When there are two or more, they show as a slider on the On demand page and on the Home page (if enabled). Set delivery times for On demand category products on the Products page.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500 dark:text-slate-400">{ordered.length} banner{ordered.length !== 1 ? 's' : ''} · shown as a slider when multiple</p>
        <button onClick={startNew}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm">
          <Plus className="w-3.5 h-3.5" /> Add banner
        </button>
      </div>

      {editingId !== null && (
        <div className="rounded-2xl bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-bold text-gray-900 dark:text-white">{editingId === 'new' ? 'New on demand banner' : 'Edit on demand banner'}</p>
            <button type="button" onClick={() => setEditingId(null)} className="text-xs font-semibold text-gray-400 hover:text-gray-600 dark:hover:text-slate-200">Cancel</button>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-slate-300">
            <input type="checkbox" checked={form.isEnabled} onChange={e => setField('isEnabled', e.target.checked)} />
            Visible
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-purple-100 dark:border-purple-900/40 bg-purple-50/50 dark:bg-purple-950/20 px-3 py-2.5 text-xs text-purple-900 dark:text-purple-200 cursor-pointer">
            <input type="checkbox" checked={form.showOnHome} onChange={e => setField('showOnHome', e.target.checked)} className="accent-purple-600" />
            <span>Also show this banner on the Home page <span className="text-purple-700/70 dark:text-purple-300/70">(Shop now still opens the same product in On demand)</span></span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-emerald-100 dark:border-emerald-900/40 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 cursor-pointer">
            <input type="checkbox" checked={form.showViewAll} onChange={e => setField('showViewAll', e.target.checked)} className="accent-emerald-600" />
            <span>Show &ldquo;View all&rdquo; button on the banner slider</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-purple-100 dark:border-purple-900/40 bg-purple-50/50 dark:bg-purple-950/20 px-3 py-2.5 text-xs text-purple-900 dark:text-purple-200 cursor-pointer">
            <input type="checkbox" checked={form.showTitleInBanner} onChange={e => setField('showTitleInBanner', e.target.checked)} className="accent-purple-600" />
            <span>Show the banner title as text (title stays required)</span>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="on-demand-title" className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Title</label><input id="on-demand-title" value={form.title} onChange={e => setField('title', e.target.value)} className={inp} /></div>
            <div><label htmlFor="on-demand-subtitle" className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Subtitle</label><input id="on-demand-subtitle" value={form.subtitle} onChange={e => setField('subtitle', e.target.value)} className={inp} /></div>
          </div>
          <div>
            <label htmlFor="on-demand-image" className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Banner image</label>
            <input id="on-demand-image" value={form.imageUrl} onChange={e => setField('imageUrl', e.target.value)} className={inp} placeholder="Paste image URL..." />
            <label className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-600 text-xs font-semibold text-gray-700 dark:text-slate-300 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700">
              <Upload className="w-3.5 h-3.5" /> {uploading ? 'Uploading...' : 'Upload image'}
              <input type="file" accept="image/*" className="hidden" disabled={uploading} onChange={e => { uploadBanner(e.target.files?.[0] || null); e.target.value = ''; }} />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-3 sm:col-span-1">
              <label htmlFor="on-demand-featured-product" className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Featured product</label>
              <select id="on-demand-featured-product" value={form.featuredProductId} onChange={e => setField('featuredProductId', e.target.value)} className={inp}>
                <option value="">None</option>
                {products.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="on-demand-button-text" className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Button text</label>
              <input id="on-demand-button-text" value={form.buttonText} onChange={e => setField('buttonText', e.target.value)} className={inp} placeholder="Shop now" />
            </div>
            <div>
              <label htmlFor="on-demand-shop-link" className="block text-[11px] font-semibold text-gray-600 dark:text-slate-400 mb-1">Shop now link</label>
              <select id="on-demand-shop-link" value={form.href} onChange={e => setField('href', e.target.value)} className={inp} disabled={Boolean(form.featuredProductId)}>
                <option value="">Featured product (On demand)</option>
                {products.map((p: any) => <option key={p.id} value={`/on-demand?product=${p.id}`}>{p.name}</option>)}
              </select>
            </div>
          </div>
          {(form.imageUrl || featuredProduct) && (
            <div className="relative rounded-xl overflow-hidden border border-gray-100 dark:border-slate-700 bg-gray-100 dark:bg-slate-700 h-32">
              <SmartImage src={form.imageUrl || featuredProduct?.photoUrl} className="w-full h-full" imgClassName="object-cover" fallback={<div className="w-full h-full" />} />
              <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/60 to-transparent">
                {form.showTitleInBanner && <p className="text-sm font-bold text-white">{form.title || 'On demand'}</p>}
                {form.subtitle && <p className="text-[11px] text-white/90">{form.subtitle}</p>}
              </div>
            </div>
          )}
          <button onClick={saveBanner} disabled={savingBanner} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold rounded-xl">
            {savingBanner ? 'Saving...' : editingId === 'new' ? 'Create banner' : 'Save banner'}
          </button>
        </div>
      )}

      {ordered.length === 0 && editingId === null ? (
        <div className="rounded-2xl bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 p-8 text-center">
          <p className="text-sm text-gray-500 dark:text-slate-400">No on demand banners yet.</p>
          <button onClick={startNew} className="mt-3 text-sm text-amber-600 font-semibold">Create your first banner</button>
        </div>
      ) : (
        <div className="space-y-2">
          {ordered.map((section: any, index: number) => {
            const cfg = section.config || {};
            const product = cfg.productId ? products.find((p: any) => p.id === cfg.productId) : null;
            const image = cfg.imageUrl || product?.photoUrl || null;
            return (
              <div key={section.id} className="rounded-2xl bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 p-3 flex items-center gap-3 shadow-sm">
                <div className="h-14 w-24 flex-shrink-0 overflow-hidden rounded-xl bg-gray-100 dark:bg-slate-700">
                  {image ? <SmartImage src={image} className="w-full h-full" imgClassName="object-cover" fallback={<div className="w-full h-full" />} /> : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-bold text-gray-900 dark:text-white">{section.title}</p>
                    <span className="rounded-full bg-gray-100 dark:bg-slate-700 px-2 py-0.5 text-[10px] font-semibold text-gray-500 dark:text-slate-300">#{index + 1}</span>
                  </div>
                  {section.subtitle && <p className="truncate text-[11px] text-gray-400">{section.subtitle}</p>}
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                    <span className={section.isEnabled === false ? 'text-red-500' : 'text-emerald-600'}>{section.isEnabled === false ? 'Hidden' : 'Visible'}</span>
                    {cfg.showOnHome === true && <span className="text-purple-600 dark:text-purple-300">On Home</span>}
                    {cfg.viewAllStyle !== 'none' && <span className="text-emerald-600">View all</span>}
                    {product && <span className="text-gray-400">{product.name}</span>}
                  </div>
                </div>
                <div className="flex flex-shrink-0 items-center gap-1">
                  <button type="button" onClick={() => toggleEnabled(section)} title={section.isEnabled === false ? 'Show banner' : 'Hide banner'} className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-gray-500 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700">
                    {section.isEnabled === false ? 'Show' : 'Hide'}
                  </button>
                  <button type="button" onClick={() => startEdit(section)} title="Edit banner" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => deleteBanner(section)} title="Delete banner" className="rounded-lg p-1.5 text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
