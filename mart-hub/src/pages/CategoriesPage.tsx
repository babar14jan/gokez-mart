import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Pencil, Trash2, X, Loader2, Tag, Upload, GripVertical, ChevronDown, ChevronRight } from 'lucide-react';
import { categoriesApi, productsApi, catalogApi } from '../services/api';
import ConfirmDialog from '../components/ConfirmDialog';
import { useToast, ToastContainer } from '../hooks/useToast';
import PageSkeleton from '../components/PageSkeleton';

interface Category { id: string; name: string; slug: string; productPrefix: string; categoryCode: string | null; icon: string; sortOrder: number; isActive: boolean; isVisible: boolean; displayOrder: number | null; productCount: number; }
interface Subcategory { id: string; categoryId: string; categoryName?: string; name: string; subcategoryCode: string; slug: string; displayOrder: number; isActive: boolean; }

const inp = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400';

// Slugs are stable keys used in links and Home/Fresh settings, so they must be
// lowercase words joined by single hyphens. Underscores, spaces and uppercase
// are rejected to keep every reference unambiguous.
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function CategoryIcon({ icon }: { icon: string }) {
  const isUrl = icon?.startsWith('/') || icon?.startsWith('http');
  if (isUrl) return <img src={icon} alt="" className="w-8 h-8 object-contain rounded-lg" />;
  return <span className="text-2xl">{icon || '📦'}</span>;
}

export default function CategoriesPage() {
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const { toasts, show: showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState({ name: '', slug: '', productPrefix: '', categoryCode: '', icon: '', sortOrder: '0', displayOrder: '0', isVisible: true });
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [showSubModal, setShowSubModal] = useState(false);
  const [editingSub, setEditingSub] = useState<Subcategory | null>(null);
  const [subForm, setSubForm] = useState({ name: '', categoryId: '', subcategoryCode: '', slug: '', displayOrder: '0', isActive: true });
  const [subSaving, setSubSaving] = useState(false);
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);
  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const [arranging, setArranging] = useState(false);
  const [categoryOrderDraft, setCategoryOrderDraft] = useState<Record<string, string>>({});
  const [subcategoryOrderDraft, setSubcategoryOrderDraft] = useState<Record<string, string>>({});

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = async () => {
    try {
      const catRes = await categoriesApi.getAll();
      setCategories(catRes.data.data || []);
    } catch (e: any) {
      showToast(e?.response?.data?.error || 'Failed to load categories', 'error');
    }
    try {
      const subRes = await catalogApi.getSubcategories({ activeOnly: false });
      setSubcategories(subRes.data.data || []);
    } catch (e: any) {
      setSubcategories([]);
      showToast(e?.response?.data?.error || 'Failed to load subcategories', 'error');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', slug: '', productPrefix: '', categoryCode: '', icon: '', sortOrder: '0', displayOrder: '0', isVisible: true });
    setIconPreview(null);
    setShowModal(true);
  };

  const openEdit = (c: Category) => {
    setEditing(c);
    setForm({
      name: c.name, slug: c.slug.toLowerCase(), productPrefix: c.productPrefix, categoryCode: c.categoryCode || '',
      icon: c.icon || '', sortOrder: String(c.sortOrder), displayOrder: String(c.displayOrder ?? c.sortOrder), isVisible: c.isVisible,
    });
    const isUrl = c.icon?.startsWith('/') || c.icon?.startsWith('http');
    setIconPreview(isUrl ? c.icon : null);
    setShowModal(true);
  };

  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const res = await productsApi.uploadPhoto(file, 160, undefined, 'category');
      const url = res.data.data.url;
      setForm(f => ({ ...f, icon: url }));
      setIconPreview(url);
    } catch (e: any) { alert(e?.response?.data?.error || 'Upload failed'); } finally { setUploading(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const data = {
        ...form,
        slug: form.slug.trim().toLowerCase(),
        categoryCode: form.categoryCode.trim().toUpperCase() || null,
        sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
        displayOrder: Number.parseInt(form.displayOrder, 10) || 0,
      };
      if (editing) await categoriesApi.update(editing.id, data);
      else await categoriesApi.create(data);
      setShowModal(false); await load();
    } catch (e: any) { alert(e?.response?.data?.error || 'Failed to save'); } finally { setSaving(false); }
  };

  const handleDelete = async (id: string) => {
    await categoriesApi.delete(id);
    setConfirmDeleteId(null);
    showToast('Category deleted');
    await load();
  };

  const startArrange = () => {
    setCategoryOrderDraft(Object.fromEntries(categories.map(category => [category.id, String(category.sortOrder)])));
    setSubcategoryOrderDraft(Object.fromEntries(subcategories.map(subcategory => [subcategory.id, String(subcategory.displayOrder)])));
    setArranging(true);
  };
  const cancelArrange = () => setArranging(false);
  const saveArrange = async () => {
    try {
      await Promise.all([
        ...categories.map(category => {
          const value = Number.parseInt(categoryOrderDraft[category.id] ?? '', 10);
          if (!Number.isFinite(value) || value < 1 || value === category.sortOrder) return null;
          return categoriesApi.update(category.id, { sortOrder: value });
        }),
        ...subcategories.map(subcategory => {
          const value = Number.parseInt(subcategoryOrderDraft[subcategory.id] ?? '', 10);
          if (!Number.isFinite(value) || value < 1 || value === subcategory.displayOrder) return null;
          return catalogApi.updateSubcategory(subcategory.id, { displayOrder: value });
        }),
      ].filter(Boolean) as Promise<any>[]);
      setArranging(false);
      await load();
      showToast('Order saved');
    } catch (e: any) { showToast(e?.response?.data?.error || 'Failed to save order', 'error'); }
  };

  const openSubCreate = (categoryId?: string) => {
    setEditingSub(null);
    setSubForm({ name: '', categoryId: categoryId || categories[0]?.id || '', subcategoryCode: '', slug: '', displayOrder: '0', isActive: true });
    setShowSubModal(true);
  };

  const openSubEdit = (s: Subcategory) => {
    setEditingSub(s);
    setSubForm({ name: s.name, categoryId: s.categoryId, subcategoryCode: s.subcategoryCode, slug: s.slug, displayOrder: String(s.displayOrder), isActive: s.isActive });
    setShowSubModal(true);
  };

  const handleSaveSub = async () => {
    setSubSaving(true);
    try {
      const payload = { ...subForm, subcategoryCode: subForm.subcategoryCode.trim().toUpperCase(), slug: subForm.slug.trim().toLowerCase(), displayOrder: Number.parseInt(subForm.displayOrder, 10) || 0 };
      if (editingSub) await catalogApi.updateSubcategory(editingSub.id, payload);
      else await catalogApi.createSubcategory(payload);
      setShowSubModal(false); await load(); showToast(editingSub ? 'Subcategory updated' : 'Subcategory added');
    } catch (e: any) { alert(e?.response?.data?.error || 'Failed to save subcategory'); } finally { setSubSaving(false); }
  };

  const handleDeleteSub = async (id: string) => {
    await catalogApi.deleteSubcategory(id);
    setConfirmDeleteSubId(null);
    showToast('Subcategory deleted');
    await load();
  };

  const slugValue = form.slug.trim().toLowerCase();
  const slugFormatValid = !slugValue || SLUG_RE.test(slugValue);
  const slugTaken = Boolean(slugValue) && categories.some(
    c => c.slug.toLowerCase() === slugValue && c.id !== editing?.id
  );
  const slugError = !slugValue
    ? ''
    : !slugFormatValid
      ? 'Use lowercase letters, numbers and single hyphens only — e.g. leafy-greens.'
      : slugTaken
        ? 'This slug is already used by another category.'
        : '';
  const canSave = Boolean(form.name.trim()) && Boolean(slugValue)
    && slugFormatValid && !slugTaken
    && /^[A-Z]{2,6}$/.test(form.productPrefix)
    && (!form.categoryCode.trim() || /^[A-Z]{2,6}$/.test(form.categoryCode.trim().toUpperCase()));

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-gray-900 dark:text-white">Categories</h1>
        <div className="flex gap-2">
          {arranging ? (
            <>
              <button onClick={saveArrange} className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500 text-white text-sm font-semibold rounded-xl hover:bg-emerald-600 transition-colors">Save Order</button>
              <button onClick={cancelArrange} className="flex items-center gap-1.5 px-3 py-2 bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 text-sm font-semibold rounded-xl hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors">Cancel</button>
            </>
          ) : (
            <button onClick={startArrange} className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 transition-colors">Arrange Order</button>
          )}
          <button onClick={() => openSubCreate()} className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 transition-colors">
            <Plus className="w-4 h-4" /> Add Subcategory
          </button>
          <button onClick={openCreate} className="flex items-center gap-1.5 px-4 py-2 bg-emerald-500 text-white text-sm font-semibold rounded-xl hover:bg-emerald-600 transition-colors">
            <Plus className="w-4 h-4" /> Add Category
          </button>
        </div>
      </div>
      <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 px-4 py-3">
        <p className="text-xs text-emerald-800 dark:text-emerald-300">Use Arrange to mix Manual, Top 15, Top 15 discounted and Below ₹30 in priority order. Earlier modes win shared products; the same order appears in category grids and the Fresh page.</p>
      </div>
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
        {categories.length === 0 ? (
          <div className="text-center py-16 text-gray-500 dark:text-slate-400"><Tag className="w-10 h-10 mx-auto mb-3 opacity-30" /><p className="text-sm">No categories yet.</p></div>
        ) : (
          <div className="divide-y divide-gray-50 dark:divide-slate-700">
            {categories.map(c => (
              <div key={c.id} className="px-4 py-3 space-y-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 flex items-center justify-center flex-shrink-0"><CategoryIcon icon={c.icon} /></div>
                  <button type="button" onClick={() => setExpandedCategoryId(current => current === c.id ? null : c.id)} className="flex-1 min-w-0 text-left">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">{expandedCategoryId === c.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}{c.name}</p>
                    <p className="text-xs text-gray-500 dark:text-slate-400">{c.productCount} products · {c.productPrefix}{c.categoryCode ? ` · ${c.categoryCode}` : ''} · /{c.slug} · order {c.displayOrder ?? c.sortOrder}{c.isVisible ? '' : ' · hidden'}</p>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => openSubCreate(c.id)} title="Add subcategory" className="p-1.5 rounded-lg text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"><Plus className="w-4 h-4" /></button>
                    <button onClick={() => navigate(`/products?category=${encodeURIComponent(c.id)}&arrange=1`)} title="Arrange product order" className="p-1.5 rounded-lg text-gray-500 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"><GripVertical className="w-4 h-4" /></button>
                    {arranging ? (
                      <input type="number" min="1" value={categoryOrderDraft[c.id] ?? String(c.sortOrder)} onChange={e => setCategoryOrderDraft(prev => ({ ...prev, [c.id]: e.target.value }))} className="w-14 px-1 py-1 text-xs border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white" title="Category order" />
                    ) : (
                      <span className="w-14 text-center text-xs font-semibold text-gray-500 dark:text-slate-400">{c.sortOrder}</span>
                    )}
                    <button onClick={() => openEdit(c)} className="p-1.5 rounded-lg text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"><Pencil className="w-4 h-4" /></button>
                    <button onClick={() => setConfirmDeleteId(c.id)} className="p-1.5 rounded-lg text-gray-500 hover:text-red-500 hover:bg-red-50 transition-colors"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
                {expandedCategoryId === c.id && (
                <div className="pl-13 space-y-1">
                  {subcategories.filter(s => s.categoryId === c.id).map(s => (
                    <div key={s.id} className="flex items-center gap-2 rounded-lg bg-gray-50 dark:bg-slate-700/40 px-3 py-1.5 text-xs">
                      <span className="flex-1 min-w-0 truncate text-gray-700 dark:text-slate-200">{s.name} <span className="font-mono text-[10px] text-indigo-500">{s.subcategoryCode}</span>{s.isActive ? '' : ' · inactive'}</span>
                      {arranging ? (
                        <input type="number" min="1" value={subcategoryOrderDraft[s.id] ?? String(s.displayOrder)} onChange={e => setSubcategoryOrderDraft(prev => ({ ...prev, [s.id]: e.target.value }))} className="w-12 px-1 py-0.5 text-[10px] border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white" title="Subcategory order" />
                      ) : (
                        <span className="w-12 text-center text-[10px] font-semibold text-gray-500 dark:text-slate-400">{s.displayOrder}</span>
                      )}
                      <button onClick={() => openSubEdit(s)} className="p-1 rounded text-gray-400 hover:text-indigo-600"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setConfirmDeleteSubId(s.id)} className="p-1 rounded text-gray-400 hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDeleteId && (
        <ConfirmDialog title="Delete Category" message="Are you sure? This cannot be undone." confirmLabel="Delete"
          onConfirm={async () => { await handleDelete(confirmDeleteId); }} onCancel={() => setConfirmDeleteId(null)} />
      )}
      {confirmDeleteSubId && (
        <ConfirmDialog title="Delete Subcategory" message="Are you sure? This cannot be undone." confirmLabel="Delete"
          onConfirm={async () => { await handleDeleteSub(confirmDeleteSubId); }} onCancel={() => setConfirmDeleteSubId(null)} />
      )}
      <ToastContainer toasts={toasts} />
      {showSubModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-sm">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white">{editingSub ? 'Edit Subcategory' : 'Add Subcategory'}</h2>
              <button onClick={() => setShowSubModal(false)} className="p-1.5 rounded-lg hover:bg-gray-100"><X className="w-4 h-4 text-gray-500" /></button>
            </div>
            <div className="p-5 space-y-3">
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Category *</label><select value={subForm.categoryId} onChange={e => setSubForm(f => ({ ...f, categoryId: e.target.value }))} className={inp}>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Name *</label><input value={subForm.name} onChange={e => setSubForm(f => ({ ...f, name: e.target.value }))} className={inp} /></div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Code *</label><input value={subForm.subcategoryCode} onChange={e => setSubForm(f => ({ ...f, subcategoryCode: e.target.value.toUpperCase() }))} className={inp} maxLength={12} /></div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Slug *</label><input value={subForm.slug} onChange={e => setSubForm(f => ({ ...f, slug: e.target.value.toLowerCase() }))} className={inp} /></div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Display Order</label><input type="number" value={subForm.displayOrder} onChange={e => setSubForm(f => ({ ...f, displayOrder: e.target.value }))} className={inp} /></div>
              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-slate-300"><input type="checkbox" checked={subForm.isActive} onChange={e => setSubForm(f => ({ ...f, isActive: e.target.checked }))} />Active</label>
            </div>
            <div className="px-5 py-4 border-t border-gray-100 flex gap-3">
              <button onClick={() => setShowSubModal(false)} className="flex-1 py-2.5 text-sm font-semibold text-gray-600 bg-gray-50 dark:bg-slate-700 rounded-xl">Cancel</button>
              <button onClick={handleSaveSub} disabled={subSaving || !subForm.name.trim() || !subForm.categoryId || !subForm.subcategoryCode.trim() || !subForm.slug.trim()} className="flex-1 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-xl disabled:opacity-50 flex items-center justify-center gap-2">{subSaving ? <><Loader2 className="w-4 h-4 animate-spin" />Saving...</> : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-sm max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700 flex-shrink-0">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white">{editing ? 'Edit Category' : 'Add Category'}</h2>
              <button onClick={() => setShowModal(false)} aria-label="Close" className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700"><X className="w-4 h-4 text-gray-500 dark:text-slate-400" /></button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Icon upload */}
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-2">Icon</label>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 flex items-center justify-center flex-shrink-0">
                    {iconPreview
                      ? <img src={iconPreview} alt="" className="w-10 h-10 object-contain" />
                      : <span className="text-2xl">{form.icon || '📦'}</span>
                    }
                  </div>
                  <div className="flex flex-col gap-2 flex-1">
                    <label className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-gray-600 dark:text-slate-300 bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-xl cursor-pointer hover:bg-gray-100 transition-colors w-fit">
                      {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      {uploading ? 'Uploading...' : 'Upload Image'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleIconUpload} disabled={uploading} />
                    </label>
                    <input type="text" value={form.icon} onChange={e => { setForm(f => ({ ...f, icon: e.target.value })); setIconPreview(null); }} className={inp} placeholder="or type emoji e.g. 🥦" />
                  </div>
                </div>
              </div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Name *</label><input type="text" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={inp} placeholder="e.g. Vegetables" /></div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Slug *</label>
                <input type="text" value={form.slug} onChange={e => setForm(f => ({ ...f, slug: e.target.value.toLowerCase() }))} className={`${inp} ${slugError ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20' : ''}`} placeholder="e.g. vegetables" />
                {/* Stable key: changing it breaks links and Home/Fresh tab references. */}
                {slugError ? (
                  <p className="mt-1 text-[11px] text-red-600">{slugError}</p>
                ) : (
                  <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">
                    Stable key used in category links and Home/Fresh settings; the display name can change freely. Lowercase letters, numbers and single hyphens only — e.g. <span className="font-medium">leafy-greens</span>. Changing the slug can break existing links.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Product Prefix *</label>
                <input type="text" value={form.productPrefix} onChange={e => setForm(f => ({ ...f, productPrefix: e.target.value.toUpperCase() }))} className={`${inp} ${editing && editing.productCount > 0 ? 'cursor-not-allowed bg-gray-100 dark:bg-slate-700/60' : ''}`} placeholder="e.g. VEG" maxLength={6} readOnly={Boolean(editing && editing.productCount > 0)} />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">Determines codes like VEG-000001 and cannot change once products exist.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Category Code</label>
                <input type="text" value={form.categoryCode} onChange={e => setForm(f => ({ ...f, categoryCode: e.target.value.toUpperCase() }))} className={inp} placeholder="e.g. VEG" maxLength={6} />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">Optional 2–6 letter code used for stable category references.</p>
              </div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Sort Order</label><input type="number" value={form.sortOrder} onChange={e => setForm(f => ({ ...f, sortOrder: e.target.value }))} className={inp} /></div>
              <div><label className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">Display Order</label><input type="number" value={form.displayOrder} onChange={e => setForm(f => ({ ...f, displayOrder: e.target.value }))} className={inp} /></div>
              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-slate-300">
                <input type="checkbox" checked={form.isVisible} onChange={e => setForm(f => ({ ...f, isVisible: e.target.checked }))} />
                Visible in customer category lists
              </label>
            </div>
            <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-700 flex gap-3 flex-shrink-0">
              <button onClick={() => setShowModal(false)} className="flex-1 py-2.5 text-sm font-semibold text-gray-600 bg-gray-50 dark:bg-slate-700 rounded-xl hover:bg-gray-100">Cancel</button>
              <button onClick={handleSave} disabled={saving || !canSave} className="flex-1 py-2.5 text-sm font-semibold text-white bg-emerald-500 rounded-xl hover:bg-emerald-600 disabled:opacity-50 flex items-center justify-center gap-2">
                {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</> : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
