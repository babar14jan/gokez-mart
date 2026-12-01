import { useEffect, useState, useMemo } from 'react';
import { Package, Plus, Search, Loader2, X, Pencil, Trash2, Camera, Upload, FileSpreadsheet, Download, RotateCcw, FolderOpen } from 'lucide-react';
import { categoriesApi, catalogApi, productsApi } from '../services/api';
import * as XLSX from 'xlsx';
import CategoryIcon from '../components/CategoryIcon';
import SmartImage from '../components/SmartImage';
import { useAuthStore } from '../store/authStore';
import PageSkeleton from '../components/PageSkeleton';

interface ProductImageVariant { assetId?: string; smallUrl?: string; thumbnailUrl: string; largeUrl: string; }

interface CatalogDetails {
  sourceKey?: string | null; targetItem?: string | null; tier?: string | null;
  selectedBrand?: string | null; productName?: string | null; category?: string | null; subCategory?: string | null;
  categoryId?: string | null; subcategoryId?: string | null; variant?: string | null; mrp?: number | null;
  showcaseDescription?: string | null; fullDescription?: string | null;
  disclaimer?: string | null; brand?: string | null; soldBy?: string | null; countryOfOrigin?: string | null;
  manufacturerName?: string | null; manufacturerAddress?: string | null; articleId?: string | null; shelfLife?: string | null;
  vegNonVeg?: string | null; foodType?: 'veg' | 'non_veg' | 'egg' | 'na' | null; dimensions?: string | null;
  netWeight?: string | null; quantityValue?: number | null; quantityUnit?: string | null; netQuantity?: string | null;
  unit?: string | null; barcode?: string | null; ingredients?: string | null; nutritionalInformation?: string | null;
  allergenInformation?: string | null; approvalStatus?: string | null; duplicateReviewStatus?: string | null;
  notes?: string | null;
}

interface CatalogProduct {
  id: string;
  productCode: string;
  name: string;
  localName: string | null;
  searchAliases: string[];
  description: string | null;
  photoUrl: string | null;
  photos?: string[];
  photoVariants?: ProductImageVariant[];
  categoryId: string | null;
  categoryName: string | null;
  categoryIcon: string | null;
  subcategoryId?: string | null;
  foodType?: 'veg' | 'non_veg' | 'egg' | 'na' | null;
  catalogDetails?: CatalogDetails | null;
}

interface Category { id: string; name: string; slug?: string; icon: string; productPrefix?: string | null; categoryCode?: string | null; }
interface Subcategory { id: string; categoryId: string; name: string; slug?: string; subcategoryCode?: string | null; }

const inp = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400';

const PRODUCT_COLUMNS = [
  { key: 'name', label: 'Product Name *' },
  { key: 'localName', label: 'Local Name' },
  { key: 'searchAliases', label: 'Search aliases (hidden from customers)' },
  { key: 'category', label: 'Category' },
  { key: 'foodType', label: 'Veg/Non-Veg (veg/non_veg/egg/na)' },
  { key: 'description', label: 'Description' },
  { key: 'photoPath', label: 'Photo path (optional)' },
] as const;

const FIELD_LABELS = PRODUCT_COLUMNS.reduce((labels, column) => ({ ...labels, [column.key]: column.label }), {} as Record<(typeof PRODUCT_COLUMNS)[number]['key'], string>);

const MASTER_TEMPLATE_HEADERS = [
  'target_item', 'tier', 'selected_brand', 'product_name', 'category', 'sub_category', 'variant',
  'mrp', 'showcase_description',
  'full_description', 'disclaimer', 'brand', 'sold_by', 'country_of_origin', 'manufacturer_name',
  'manufacturer_address', 'article_id', 'shelf_life', 'veg_nonveg', 'dimensions', 'net_weight',
  'main_image_filename', 'image_filenames', 'image_folder', 'main_image_path',
  'all_image_paths', 'scrape_status',
];

const MASTER_TEMPLATE_SAMPLE = [
  'Milk 500 ml', 'Tier A', 'Amul', 'Amul Taaza Toned Milk 500 ml', 'Dairy, Bread & Eggs', 'Dairy', '500 ml',
  '40', 'Fresh toned milk for everyday use',
  'Amul Taaza Toned Milk is fresh, pure and nutritious milk with a rich, creamy taste.', '', 'Amul', '', 'India', 'Amul', '', '', '180 days', 'Veg', '', '500 ml',
  'milk-500ml.jpg', 'milk-500ml.jpg', 'Products/sample-milk', 'Products/sample-milk/milk-500ml.jpg',
  'Products/sample-milk/milk-500ml.jpg', 'Success',
];

const EXCEL_PREVIEW_COLUMNS = [
  { key: 'name', label: 'Product Name *' },
  { key: 'category', label: 'Category *' },
  { key: 'subCategory', label: 'Sub Category' },
  { key: 'brand', label: 'Brand' },
  { key: 'variant', label: 'Variant / Pack Size' },
  { key: 'mrp', label: 'MRP' },
  { key: 'foodType', label: 'Veg / Non-Veg' },
  { key: 'description', label: 'Full Product Description' },
  { key: 'photoPath', label: 'Main Image Path' },
] as const;

const normalizeExcelHeader = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normalizeMatchText = (value: unknown) => String(value ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '');
const slugifyLabel = (value: string) => String(value ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const MATCH_STOP_WORDS = new Set(['and', 'the', 'of', 'for', 'with']);
const makeUniqueSlug = (value: string, used: Set<string>) => {
  const base = slugifyLabel(value) || 'item';
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) candidate = `${base}-${suffix++}`;
  used.add(candidate);
  return candidate;
};
const makeUniqueShortCode = (value: string, used: Set<string>, maxLength = 3) => {
  const words = slugifyLabel(value).split('-').filter(word => word && !MATCH_STOP_WORDS.has(word));
  let base = words.map(word => word[0]).join('').toUpperCase();
  if (base.length < 3) base = words.join('').toUpperCase();
  base = (base || 'CAT').slice(0, maxLength);
  if (!used.has(base)) { used.add(base); return base; }
  for (let index = 0; index < 26; index++) {
    const candidate = `${base.slice(0, Math.max(0, maxLength - 1))}${String.fromCharCode(65 + index)}`;
    if (!used.has(candidate)) { used.add(candidate); return candidate; }
  }
  let index = 0;
  while (used.has(`C${index.toString(36).toUpperCase()}`)) index++;
  const fallback = `C${index.toString(36).toUpperCase()}`.slice(0, maxLength);
  used.add(fallback);
  return fallback;
};

const EXCEL_FIELD_HEADERS: Record<string, string[]> = {
  name: ['productname', 'product', 'name'],
  localName: ['localname', 'local', 'hindi'],
  searchAliases: ['searchaliases', 'searchaliaseshiddenfromcustomers', 'alias', 'search'],
  category: ['category', 'categories', 'categoryname', 'categoryoptional', 'catagory', 'catgeory', 'cat'],
  foodType: ['foodtype', 'vegnonveg', 'vegnonvegvegnonvegeggna', 'veg', 'food'],
  description: ['description'],
  targetItem: ['targetitem'],
  tier: ['tier'],
  selectedBrand: ['selectedbrand'],
  brand: ['brand'],
  subCategory: ['subcategory', 'subcategories', 'subcategoryname', 'subcategoryoptional', 'subcat'],
  variant: ['variantpacksize', 'variant', 'packsize'],
  mrp: ['mrp'],
  showcaseDescription: ['productshowcasedescription', 'showcasedescription'],
  fullDescription: ['fullproductdescription', 'fulldescription'],
  disclaimer: ['disclaimer'],
  soldBy: ['soldby'],
  countryOfOrigin: ['countryoforigin'],
  manufacturerName: ['manufacturername'],
  manufacturerAddress: ['manufactureraddress'],
  articleId: ['articleid'],
  shelfLife: ['shelflife'],
  dimensions: ['dimensions'],
  netWeight: ['netweight'],
  quantityValue: ['quantityvalue'],
  quantityUnit: ['quantityunit'],
  netQuantity: ['netquantity', 'netweightnetquantity'],
  unit: ['unit'],
  barcode: ['barcode', 'barcodeean'],
  ingredients: ['ingredients'],
  nutritionalInformation: ['nutritionalinformation'],
  allergenInformation: ['allergeninformation'],
  approvalStatus: ['approvalstatus'],
  mainImageFilename: ['mainimagefilename'],
  imageFilenames: ['imagefilenames'],
  imageFolder: ['imagefolder'],
  mainImagePath: ['mainimagepath', 'photopath', 'photopathoptional'],
  allImagePaths: ['allimagepaths', 'galleryimageurls', 'photopaths'],
  scrapeStatus: ['scrapestatus'],
  photoPath: ['mainimagepath', 'photopath', 'photopathoptional', 'mainimagefilename'],
};

const POSITIONAL_EXCEL_FIELDS = ['name', 'localName', 'searchAliases', 'category', 'foodType', 'description', 'photoPath'];

interface ProductFields {
  name: string; localName: string; searchAliases: string; description: string; categoryId: string; subcategoryId: string;
  foodType: '' | 'veg' | 'non_veg' | 'egg' | 'na';
  targetItem: string; tier: string; selectedBrand: string; brand: string; subCategory: string;
  variant: string; mrp: string;
  showcaseDescription: string; fullDescription: string; disclaimer: string; soldBy: string;
  countryOfOrigin: string; manufacturerName: string; manufacturerAddress: string; articleId: string;
  shelfLife: string; dimensions: string; netWeight: string; quantityValue: string; quantityUnit: string;
  netQuantity: string; unit: string; barcode: string; ingredients: string; nutritionalInformation: string;
  allergenInformation: string; approvalStatus: string; notes: string;
  mainImageFilename: string; imageFilenames: string; imageFolder: string;
  mainImagePath: string; allImagePaths: string; scrapeStatus: string;
}

interface ProductPhotoData { photoUrl?: string; photos?: string[]; photoVariants?: ProductImageVariant[]; imageAssetIds?: string[]; }
type ProductSource = { kind: 'single'; photos: ProductPhotoData } | { kind: 'image'; file: File } | { kind: 'excel'; photos?: ProductPhotoData };

const parseSearchAliases = (value: string) => value.split(',').map(alias => alias.trim()).filter(Boolean);
const asText = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const asNumStr = (v: unknown) => (v === undefined || v === null || v === '' ? '' : String(v));
const toNum = (v: string) => { const n = Number(String(v).replace(/,/g,'').trim()); return Number.isFinite(n) ? n : undefined; };
const normalizeFoodType = (value: unknown): ProductFields['foodType'] => {
  const key = String(value ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (['veg', 'vegetarian', 'green'].includes(key)) return 'veg';
  if (['nonveg', 'nonvegetarian', 'red'].includes(key)) return 'non_veg';
  if (['egg', 'eggetarian', 'brown'].includes(key)) return 'egg';
  if (['na', 'notapplicable', 'none'].includes(key)) return 'na';
  return 'veg';
};
const normalizeLocalImagePath = (value: unknown) => String(value ?? '').replace(/\\/g, '/').replace(/^\.?\//, '').trim().toLowerCase();
const splitImagePathList = (value: string) => String(value || '').split(/[;,\n\r|]/).map(item => item.trim()).filter(Boolean);

const excelRowImagePaths = (row: Pick<ProductFields, 'mainImagePath' | 'allImagePaths' | 'imageFolder' | 'imageFilenames' | 'mainImageFilename'>) => {
  const folder = String(row.imageFolder || '').replace(/\\/g, '/').replace(/\/$/, '').trim();
  const withFolder = (name: string) => name.includes('/') || !folder ? name : `${folder}/${name}`;
  const paths = [
    ...splitImagePathList(row.mainImagePath),
    ...splitImagePathList(row.mainImageFilename).map(withFolder),
    ...splitImagePathList(row.allImagePaths),
    ...splitImagePathList(row.imageFilenames).map(withFolder),
  ].filter(path => path && !/^https?:\/\//i.test(path));
  const seen = new Set<string>();
  return paths.filter(path => {
    const key = normalizeLocalImagePath(path);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const buildExcelImageIndex = (files: File[]) => {
  const byPath = new Map<string, File>();
  const bySuffix = new Map<string, File | null>();
  const byName = new Map<string, File[]>();
  for (const file of files) {
    const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const path = normalizeLocalImagePath(relativePath);
    byPath.set(path, file);
    const parts = path.split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const suffix = parts.slice(i).join('/');
      const existing = bySuffix.get(suffix);
      bySuffix.set(suffix, existing === undefined || existing === file ? file : null);
    }
    const name = parts[parts.length - 1] || path;
    byName.set(name, [...(byName.get(name) || []), file]);
  }
  return { byPath, bySuffix, byName };
};

const matchExcelImages = (paths: string[], index: ReturnType<typeof buildExcelImageIndex>) => {
  const matched: File[] = [];
  const used = new Set<File>();
  const lookup = (key: string): File | undefined => index.byPath.get(key) || index.bySuffix.get(key) || undefined;
  for (const path of paths) {
    const wanted = normalizeLocalImagePath(path);
    if (!wanted) continue;
    let file = lookup(wanted);
    let tail = wanted;
    while (!file && tail.includes('/')) {
      tail = tail.split('/').slice(1).join('/');
      file = lookup(tail);
    }
    if (!file) {
      const name = wanted.split('/').pop() || wanted;
      const candidates = index.byName.get(name) || [];
      if (candidates.length === 1) file = candidates[0];
    }
    if (file && !used.has(file)) {
      used.add(file);
      matched.push(file);
    }
  }
  return matched;
};

const normalizeFolderKey = (value: unknown) => normalizeMatchText(value);

const buildProductFolderIndex = (files: File[]) => {
  const byParent = new Map<string, File[]>();
  for (const file of files) {
    const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const parts = String(relativePath).replace(/\\/g, '/').split('/').filter(Boolean);
    const parent = parts.length > 1 ? parts[parts.length - 2] : '';
    const key = normalizeFolderKey(parent);
    if (!key) continue;
    byParent.set(key, [...(byParent.get(key) || []), file]);
  }
  return byParent;
};

const matchProductFolderFiles = (row: { name?: string; targetItem?: string }, files: File[]) => {
  if (!files.length) return [];
  const index = buildProductFolderIndex(files);
  const keys = [row.name, row.targetItem].map(value => normalizeFolderKey(value)).filter(Boolean);
  let matchedKey: string | null = null;
  for (const key of keys) {
    if (index.has(key)) { matchedKey = key; break; }
  }
  if (!matchedKey) {
    for (const key of keys) {
      if (!key || key.length < 3) continue;
      for (const parent of index.keys()) {
        if (parent.length < 3) continue;
        if (parent === key || parent.includes(key) || key.includes(parent)) {
          matchedKey = parent;
          break;
        }
      }
      if (matchedKey) break;
    }
  }
  if (!matchedKey) return [];
  return [...(index.get(matchedKey) || [])].sort((a, b) => a.name.localeCompare(b.name));
};

const emptyProductFields = (categoryId = ''): ProductFields => ({
  name: '', localName: '', searchAliases: '', description: '', categoryId, subcategoryId: '', foodType: '',
  targetItem: '', tier: '', selectedBrand: '', brand: '', subCategory: '', variant: '', mrp: '',
  showcaseDescription: '', fullDescription: '', disclaimer: '',
  soldBy: '', countryOfOrigin: '', manufacturerName: '', manufacturerAddress: '', articleId: '', shelfLife: '',
  dimensions: '', netWeight: '', quantityValue: '', quantityUnit: '', netQuantity: '', unit: '', barcode: '',
  ingredients: '', nutritionalInformation: '', allergenInformation: '', approvalStatus: '', notes: '',
  mainImageFilename: '', imageFilenames: '', imageFolder: '', mainImagePath: '',
  allImagePaths: '', scrapeStatus: '',
});

const productFieldsFromCatalog = (p: CatalogProduct): ProductFields => {
  const d = p.catalogDetails || {};
  return {
    name: p.name, localName: p.localName || '', searchAliases: (p.searchAliases || []).join(', '),
    description: p.description || '', categoryId: p.categoryId || '', subcategoryId: asText(p.subcategoryId || d.subcategoryId), foodType: p.foodType || (d.foodType as any) || '',
    targetItem: asText(d.targetItem), tier: asText(d.tier), selectedBrand: asText(d.selectedBrand), brand: asText(d.brand),
    subCategory: asText(d.subCategory), variant: asText(d.variant), mrp: asNumStr(d.mrp),
    showcaseDescription: asText(d.showcaseDescription), fullDescription: asText(d.fullDescription), disclaimer: asText(d.disclaimer),
    soldBy: asText(d.soldBy), countryOfOrigin: asText(d.countryOfOrigin), manufacturerName: asText(d.manufacturerName),
    manufacturerAddress: asText(d.manufacturerAddress), articleId: asText(d.articleId), shelfLife: asText(d.shelfLife),
    dimensions: asText(d.dimensions), netWeight: asText(d.netWeight), quantityValue: asNumStr(d.quantityValue),
    quantityUnit: asText(d.quantityUnit), netQuantity: asText(d.netQuantity), unit: asText(d.unit), barcode: asText(d.barcode),
    ingredients: asText(d.ingredients), nutritionalInformation: asText(d.nutritionalInformation),
    allergenInformation: asText(d.allergenInformation), approvalStatus: asText(d.approvalStatus), notes: asText(d.notes),
    mainImageFilename: '', imageFilenames: '',
    imageFolder: '', mainImagePath: '', allImagePaths: '',
    scrapeStatus: '',
  };
};

const validateProductFields = (fields: ProductFields, requireCategory = false) => {
  if (!fields.name.trim()) return 'Product Name required';
  if (requireCategory && !fields.categoryId) return 'Category required';
  return '';
};

const buildCatalogDetails = (fields: ProductFields, categoryName?: string) => {
  const d: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined && v !== '') d[k] = v; };
  const sourceKey = (fields.articleId.trim() || fields.name.trim()).replace(/\s+/g, ' ').toLowerCase();
  if (sourceKey) d.sourceKey = sourceKey;
  set('productName', fields.name.trim() || undefined); set('category', categoryName || undefined);
  set('categoryId', fields.categoryId || undefined); set('subcategoryId', fields.subcategoryId || undefined);
  set('targetItem', fields.targetItem.trim() || undefined); set('tier', fields.tier.trim() || undefined);
  set('selectedBrand', fields.selectedBrand.trim() || undefined); set('brand', fields.brand.trim() || undefined);
  set('subCategory', fields.subCategory.trim() || undefined); set('variant', fields.variant.trim() || undefined);
  set('mrp', toNum(fields.mrp));
  set('showcaseDescription', fields.showcaseDescription.trim() || undefined);
  set('fullDescription', fields.fullDescription.trim() || undefined); set('disclaimer', fields.disclaimer.trim() || undefined);
  set('soldBy', fields.soldBy.trim() || undefined); set('countryOfOrigin', fields.countryOfOrigin.trim() || undefined);
  set('manufacturerName', fields.manufacturerName.trim() || undefined); set('manufacturerAddress', fields.manufacturerAddress.trim() || undefined);
  set('articleId', fields.articleId.trim() || undefined); set('shelfLife', fields.shelfLife.trim() || undefined);
  set('dimensions', fields.dimensions.trim() || undefined); set('netWeight', fields.netWeight.trim() || undefined);
  set('quantityValue', toNum(fields.quantityValue)); set('quantityUnit', fields.quantityUnit.trim() || undefined);
  set('netQuantity', fields.netQuantity.trim() || undefined); set('unit', fields.unit.trim() || undefined);
  set('barcode', fields.barcode.trim() || undefined); set('ingredients', fields.ingredients.trim() || undefined);
  set('nutritionalInformation', fields.nutritionalInformation.trim() || undefined);
  set('allergenInformation', fields.allergenInformation.trim() || undefined);
  set('approvalStatus', fields.approvalStatus.trim() || undefined); set('notes', fields.notes.trim() || undefined);
  if (fields.foodType) { d.foodType = fields.foodType; d.vegNonVeg = fields.foodType; }
  return d;
};

const buildCatalogPayload = (fields: ProductFields, source: ProductSource, _uploadedPhotos?: ProductPhotoData, categoryName?: string) => {
  const common = {
    name: fields.name.trim(), localName: fields.localName.trim() || undefined,
    searchAliases: parseSearchAliases(fields.searchAliases), description: fields.description.trim() || undefined,
    categoryId: fields.categoryId || undefined, subcategoryId: fields.subcategoryId || undefined,
    foodType: fields.foodType || undefined, catalogDetails: buildCatalogDetails(fields, categoryName),
  };
  if (source.kind === 'single') return { ...common, ...source.photos };
  if (source.kind === 'excel') return { ...common, ...(source.photos || {}) };
  return common;
};

const persistCatalogProduct = async (fields: ProductFields, source: ProductSource, editingId?: string, categoryOptions: Category[] = []) => {
  const categoryName = categoryOptions.find(category => category.id === fields.categoryId)?.name;
  if (source.kind === 'image') {
    const uploadRes = await productsApi.uploadPhoto(source.file, undefined, 'product');
    const upload = uploadRes.data.data;
    const photoUrl = upload.url;
    const uploadedPhotos = { photoUrl, photos: [photoUrl], photoVariants: [upload.photoVariants], imageAssetIds: [upload.photoVariants.assetId] };
    const payload = { ...buildCatalogPayload(fields, source, uploadedPhotos, categoryName), ...uploadedPhotos };
    return editingId ? catalogApi.update(editingId, payload) : catalogApi.create(payload);
  }
  const payload = buildCatalogPayload(fields, source, undefined, categoryName);
  return editingId ? catalogApi.update(editingId, payload) : catalogApi.create(payload);
};

export default function CatalogPage() {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState('all');

  const [editorMode, setEditorMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editing, setEditing] = useState<CatalogProduct | null>(null);
  const [form, setForm] = useState<ProductFields>(emptyProductFields());
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoVariants, setPhotoVariants] = useState<ProductImageVariant[]>([]);
  const [primaryPhoto, setPrimaryPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [storageResult, setStorageResult] = useState<any>(null);

  // Bulk image upload state
  interface BulkUploadItem extends ProductFields { file: File; preview: string; status: 'pending' | 'uploading' | 'done' | 'error'; error?: string; }
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [bulkItems, setBulkItems] = useState<BulkUploadItem[]>([]);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(0);

  // Excel upload state
  interface ExcelRow extends ProductFields { categoryRaw: string; photoPath: string; status: 'pending' | 'uploading' | 'done' | 'error'; error?: string; }
  const [showExcelUpload, setShowExcelUpload] = useState(false);
  const [excelRows, setExcelRows] = useState<ExcelRow[]>([]);
  const [excelUploading, setExcelUploading] = useState(false);
  const [excelProgress, setExcelProgress] = useState(0);
  const [excelDetectedColumns, setExcelDetectedColumns] = useState<string[]>([]);
  const [excelImageFiles, setExcelImageFiles] = useState<File[]>([]);
  const [excelImageRoot, setExcelImageRoot] = useState('');
  const excelImageIndex = useMemo(() => buildExcelImageIndex(excelImageFiles), [excelImageFiles]);
  const excelMatchedImageCount = useMemo(() => excelRows.reduce((count, row) => {
    const pathFiles = matchExcelImages(excelRowImagePaths(row), excelImageIndex);
    const files = pathFiles.length
      ? pathFiles
      : (excelImageFiles.length ? matchProductFolderFiles(row, excelImageFiles) : []);
    return count + files.length;
  }, 0), [excelRows, excelImageFiles, excelImageIndex]);

  const findCategory = (raw: string, list = categories) => {
    const value = raw.trim();
    if (!value) return null;
    return list.find(cat => cat.id === value
      || normalizeMatchText(cat.name) === normalizeMatchText(value)
      || normalizeMatchText(cat.slug) === normalizeMatchText(value)) || null;
  };

  const findSubcategory = (raw: string, categoryId: string, list = subcategories) => {
    const value = raw.trim();
    if (!value) return null;
    return list.find(sub => (!categoryId || sub.categoryId === categoryId)
      && (sub.id === value
        || normalizeMatchText(sub.name) === normalizeMatchText(value)
        || normalizeMatchText(sub.slug) === normalizeMatchText(value))) || null;
  };

  const resolveCategory = (raw: string) => findCategory(raw)?.id || '';

  const ensureCategory = async (raw: string, list: Category[]) => {
    const existing = findCategory(raw, list);
    if (existing) return existing;
    const name = raw.replace(/\s+/g, ' ').trim();
    if (!name) return null;
    const usedSlugs = new Set(list.map(cat => cat.slug || '').filter(Boolean));
    const usedPrefixes = new Set(list.map(cat => cat.productPrefix || '').filter(Boolean));
    const slug = makeUniqueSlug(name, usedSlugs);
    const productPrefix = makeUniqueShortCode(name, usedPrefixes, 4);
    try {
      const res = await categoriesApi.create({
        name,
        slug,
        productPrefix,
        categoryCode: productPrefix,
        sortOrder: 100,
      });
      const created = res.data.data as Category;
      list.push(created);
      setCategories([...list]);
      return created;
    } catch {
      try {
        const res = await categoriesApi.getAll({ fresh: true });
        const fresh = (res.data.data || []) as Category[];
        list.splice(0, list.length, ...fresh);
        setCategories([...list]);
        return findCategory(raw, list);
      } catch {
        return null;
      }
    }
  };

  const ensureSubcategory = async (raw: string, category: Category | null, list: Subcategory[]) => {
    if (!category || !raw.trim()) return null;
    const existing = findSubcategory(raw, category.id, list);
    if (existing) return existing;
    const name = raw.replace(/\s+/g, ' ').trim();
    const usedSlugs = new Set(list.filter(sub => sub.categoryId === category.id).map(sub => sub.slug || '').filter(Boolean));
    const usedCodes = new Set(list.filter(sub => sub.categoryId === category.id).map(sub => sub.subcategoryCode || '').filter(Boolean));
    try {
      const res = await catalogApi.createSubcategory({
        categoryId: category.id,
        name,
        slug: makeUniqueSlug(name, usedSlugs),
        subcategoryCode: makeUniqueShortCode(name, usedCodes, 4),
        displayOrder: 100,
      });
      const created = res.data.data as Subcategory;
      list.push(created);
      setSubcategories([...list]);
      return created;
    } catch {
      try {
        const res = await catalogApi.getSubcategories(undefined, { fresh: true });
        const fresh = (res.data.data || []) as Subcategory[];
        list.splice(0, list.length, ...fresh);
        setSubcategories([...list]);
        return findSubcategory(raw, category.id, list);
      } catch {
        return null;
      }
    }
  };

  const recomputeRowError = (row: ExcelRow): ExcelRow => {
    const rawCat = row.categoryRaw.trim();
    const categoryId = row.categoryId || resolveCategory(rawCat);
    const scrapeStatus = row.scrapeStatus.trim();
    const error = /^(no approved match|error)$/i.test(scrapeStatus)
      ? `Skipped: ${scrapeStatus}`
      : !row.name.trim()
        ? 'Product Name required'
        : !rawCat && !row.categoryId
          ? 'Category required'
          : !categoryId
            ? `Category not found: "${rawCat}" (${categories.length} loaded)`
            : validateProductFields({ ...row, categoryId }, true);
    return { ...row, categoryId, error: error || undefined, status: error ? 'error' : 'pending' };
  };

  const recomputeBulkItem = (item: BulkUploadItem): BulkUploadItem => {
    const error = validateProductFields(item) || undefined;
    return { ...item, error, status: error ? 'error' : 'pending' };
  };

  const handleDownloadTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([MASTER_TEMPLATE_HEADERS, MASTER_TEMPLATE_SAMPLE]);
    ws['!cols'] = MASTER_TEMPLATE_HEADERS.map(header => ({ wch: Math.min(Math.max(header.length + 2, 12), 36) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Master Catalogue');
    XLSX.writeFile(wb, 'master-catalogue-template.xlsx');
  };

  const handleExcelFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const result = ev.target?.result;
        if (!result) return;
        const wb = isCsv
          ? XLSX.read(result as string, { type: 'string' })
          : XLSX.read(new Uint8Array(result as ArrayBuffer), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
        if (!rows.length) { alert('Empty file'); return; }
        const first = rows[0].map((c: any) => normalizeExcelHeader(c));
        const hasHeader = first.some(c => c.includes('product') || c.includes('name') || c.includes('category') || c.includes('description') || c.includes('alias') || c.includes('local') || c.includes('hindi'));
        const header = hasHeader ? first : [];
        const dataRows = hasHeader ? rows.slice(1) : rows;
        const detected: Record<string, number> = {};
        if (header.length) {
          const usedHeaderIndexes = new Set<number>();
          const entries = Object.entries(EXCEL_FIELD_HEADERS);
          for (const [field, candidates] of entries) {
            const index = candidates.reduce((found, candidate) => (found >= 0 ? found : header.indexOf(candidate)), -1);
            if (index >= 0 && !usedHeaderIndexes.has(index)) {
              detected[field] = index;
              usedHeaderIndexes.add(index);
            }
          }
          for (const [field, candidates] of entries) {
            if (detected[field] !== undefined) continue;
            const index = header.findIndex((value, columnIndex) => !usedHeaderIndexes.has(columnIndex)
              && !(field === 'category' && value.includes('subcategory'))
              && candidates.some(candidate => value.includes(candidate)));
            if (index >= 0) {
              detected[field] = index;
              usedHeaderIndexes.add(index);
            }
          }
          if (header[0] === 'targetitem' && header[3] === 'productname' && header.length >= 6
            && detected.category === undefined && detected.subCategory === undefined
            && detected.variant === undefined && detected.mrp === undefined) {
            detected.category = 4; usedHeaderIndexes.add(4);
            detected.subCategory = 5; usedHeaderIndexes.add(5);
          }
        } else {
          POSITIONAL_EXCEL_FIELDS.forEach((field, index) => { detected[field] = index; });
        }
        if (detected.category === undefined && detected.subCategory === undefined
          && header.includes('producturl') && header.includes('imagecount') && header.includes('imagedownloadstatus')) {
          alert('This is the old scraper workbook. It has no Category / Sub Category columns. Upload Catalog_Targeted_Scraper/Catalogue_Images/Master_Catalogue.xlsx instead.');
          return;
        }
        const get = (row: any[], i: number) => (i >= 0 ? String(row[i] ?? '').trim() : '');
        const getField = (row: any[], field: string) => {
          const index = detected[field];
          return index === undefined ? '' : get(row, index);
        };
        const parsed: ExcelRow[] = [];
        const nextCategories = [...categories];
        const nextSubcategories = [...subcategories];
        for (const r of dataRows) {
          if (!Array.isArray(r) || !r.some((c: any) => String(c).trim() !== '')) continue;
          const rawCat = getField(r, 'category');
          const rawSub = getField(r, 'subCategory');
          const category = rawCat ? await ensureCategory(rawCat, nextCategories) : null;
          const subcategory = rawSub ? await ensureSubcategory(rawSub, category, nextSubcategories) : null;
          const foodRaw = getField(r, 'foodType').toLowerCase().replace(/[^a-z_]/g, '');
          const foodType = normalizeFoodType(foodRaw) as ProductFields['foodType'];
          const fullDescription = getField(r, 'fullDescription');
          const showcaseDescription = getField(r, 'showcaseDescription');
          const row: ExcelRow = {
            ...emptyProductFields(category?.id || ''),
            name: getField(r, 'name'),
            localName: getField(r, 'localName'),
            searchAliases: getField(r, 'searchAliases'),
            categoryRaw: rawCat,
            categoryId: category?.id || '',
            subcategoryId: subcategory?.id || '',
            foodType,
            description: fullDescription || showcaseDescription || getField(r, 'description'),
            targetItem: getField(r, 'targetItem'),
            tier: getField(r, 'tier'),
            selectedBrand: getField(r, 'selectedBrand'),
            brand: getField(r, 'brand'),
            subCategory: rawSub,
            variant: getField(r, 'variant'),
            mrp: getField(r, 'mrp'),
            showcaseDescription,
            fullDescription,
            disclaimer: getField(r, 'disclaimer'),
            soldBy: getField(r, 'soldBy'),
            countryOfOrigin: getField(r, 'countryOfOrigin'),
            manufacturerName: getField(r, 'manufacturerName'),
            manufacturerAddress: getField(r, 'manufacturerAddress'),
            articleId: getField(r, 'articleId'),
            shelfLife: getField(r, 'shelfLife'),
            dimensions: getField(r, 'dimensions'),
            netWeight: getField(r, 'netWeight'),
            quantityValue: getField(r, 'quantityValue'),
            quantityUnit: getField(r, 'quantityUnit'),
            netQuantity: getField(r, 'netQuantity'),
            unit: getField(r, 'unit'),
            barcode: getField(r, 'barcode'),
            ingredients: getField(r, 'ingredients'),
            nutritionalInformation: getField(r, 'nutritionalInformation'),
            allergenInformation: getField(r, 'allergenInformation'),
            approvalStatus: getField(r, 'approvalStatus'),
            notes: '',
            mainImageFilename: getField(r, 'mainImageFilename'),
            imageFilenames: getField(r, 'imageFilenames'),
            imageFolder: getField(r, 'imageFolder'),
            mainImagePath: getField(r, 'mainImagePath') || getField(r, 'photoPath'),
            allImagePaths: getField(r, 'allImagePaths'),
            scrapeStatus: getField(r, 'scrapeStatus'),
            photoPath: getField(r, 'mainImagePath') || getField(r, 'photoPath'),
            status: 'pending',
          };
          parsed.push(recomputeRowError(row));
        }
        if (!parsed.length) { alert('No data rows found'); return; }
        setExcelRows(parsed);
        setExcelDetectedColumns(hasHeader
          ? [...new Set(Object.values(detected).map(index => String(rows[0][index] ?? '').trim()).filter(Boolean))]
          : []);
        setShowExcelUpload(true);
      } catch (err) {
        if (file.name.toLowerCase().endsWith('.numbers')) {
          alert('Apple Numbers (.numbers) files are not supported directly. In Numbers, use File > Export To > Excel or CSV, then upload the exported file.');
        } else {
          alert('Failed to read file. Please use .xlsx, .xls, or .csv format.');
        }
      }
    };
    if (isCsv) reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  };

  const handleExcelImagesSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter(file => /\.(jpe?g|png|webp)$/i.test(file.name));
    e.target.value = '';
    setExcelImageFiles(files);
    const firstPath = (files[0] as File & { webkitRelativePath?: string } | undefined)?.webkitRelativePath || '';
    setExcelImageRoot(firstPath.includes('/') ? firstPath.split('/')[0] : '');
  };

  const uploadExcelRowImages = async (row: ExcelRow): Promise<ProductPhotoData | undefined> => {
    if (!excelImageFiles.length) return undefined;
    let files = matchExcelImages(excelRowImagePaths(row), excelImageIndex);
    if (!files.length && excelImageFiles.length) {
      files = matchProductFolderFiles(row, excelImageFiles);
    }
    files = files.slice(0, 12);
    if (!files.length) return undefined;
    const photos: string[] = [];
    const photoVariants: ProductImageVariant[] = [];
    const imageAssetIds: string[] = [];
    for (const file of files) {
      const uploadRes = await productsApi.uploadPhoto(file, undefined, 'product');
      const upload = uploadRes.data.data;
      photos.push(upload.url);
      photoVariants.push(upload.photoVariants);
      if (upload.photoVariants?.assetId) imageAssetIds.push(upload.photoVariants.assetId);
      // Throttle uploads to avoid storage rate limits (Hostinger 429).
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    return { photoUrl: photos[0], photos, photoVariants, imageAssetIds };
  };

  const handleExcelUpload = async () => {
    const pending = excelRows.filter(i => i.status === 'pending' && !i.error);
    if (!pending.length) return;
    setExcelUploading(true);
    setExcelProgress(0);
    let done = 0;
    for (let idx = 0; idx < excelRows.length; idx++) {
      const item = excelRows[idx];
      if (item.status !== 'pending' || item.error) { done++; setExcelProgress(Math.round((done / excelRows.length) * 100)); continue; }
      setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, status: 'uploading' } : r));
      try {
        const photos = await uploadExcelRowImages(item);
        await persistCatalogProduct(item, { kind: 'excel', photos }, undefined, categories);
        setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, status: 'done' } : r));
      } catch (e: any) {
        setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, status: 'error', error: e?.response?.data?.error || 'Failed' } : r));
      }
      done++;
      setExcelProgress(Math.round((done / excelRows.length) * 100));
    }
    setExcelUploading(false);
    await load();
  };

  const closeExcelUpload = () => {
    setShowExcelUpload(false);
    setExcelRows([]);
    setExcelProgress(0);
    setExcelDetectedColumns([]);
    setExcelImageFiles([]);
    setExcelImageRoot('');
  };

  const handleBulkFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const items: BulkUploadItem[] = files.map(file => recomputeBulkItem({
      ...emptyProductFields(),
      file,
      name: file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
      preview: URL.createObjectURL(file),
      status: 'pending',
    }));
    setBulkItems(prev => [...prev, ...items]);
    e.target.value = '';
  };

  const handleBulkUpload = async () => {
    const pending = bulkItems.filter(i => i.status === 'pending' && !i.error);
    if (!pending.length) return;
    setBulkUploading(true);
    setBulkProgress(0);
    let done = 0;
    for (const item of pending) {
      setBulkItems(prev => prev.map(i => i.file === item.file ? { ...i, status: 'uploading' } : i));
      try {
        await persistCatalogProduct(item, { kind: 'image', file: item.file }, undefined, categories);
        setBulkItems(prev => prev.map(i => i.file === item.file ? { ...i, status: 'done' } : i));
      } catch (e: any) {
        setBulkItems(prev => prev.map(i => i.file === item.file ? { ...i, status: 'error', error: e?.response?.data?.error || 'Upload failed' } : i));
      }
      done++;
      setBulkProgress(Math.round((done / pending.length) * 100));
    }
    setBulkUploading(false);
    await load();
  };

  const load = async () => {
    try {
      const [catRes, prodRes, subRes] = await Promise.all([
        categoriesApi.getAll(),
        catalogApi.getAll(),
        catalogApi.getSubcategories().catch(() => ({ data: { data: [] } })),
      ]);
      setCategories(catRes.data.data || []);
      setProducts(prodRes.data.data || []);
      setSubcategories(subRes.data.data || []);
    } catch {} finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => products.filter(p => {
    const matchCat = activeCat === 'all' || p.categoryId === activeCat;
    const query = search.trim().toLowerCase();
    const matchSearch = !query || p.productCode.toLowerCase().includes(query) || p.name.toLowerCase().includes(query) || (p.localName || '').toLowerCase().includes(query)
      || (p.searchAliases ?? []).some(alias => alias.toLowerCase().includes(query));
    return matchCat && matchSearch;
  }), [products, activeCat, search]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyProductFields(categories[0]?.id || ''), foodType: 'veg' });
    setPhotos([]); setPhotoVariants([]); setPrimaryPhoto(null);
    setEditorMode('create');
  };

  const openEdit = (p: CatalogProduct) => {
    setEditing(p);
    const initialPhotos = p.photos?.length ? p.photos : p.photoUrl ? [p.photoUrl] : [];
    setPhotos(initialPhotos);
    setPhotoVariants(p.photoVariants?.length ? p.photoVariants : initialPhotos.map(url => ({ thumbnailUrl: url, largeUrl: url })));
    setPrimaryPhoto(initialPhotos[0] || null);
    setForm(productFieldsFromCatalog(p));
    setEditorMode('edit');
  };

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    let failure: string | null = null;
    // `photos` is the value captured at selection time; decrement a local
    // budget so a multi-file pick cannot exceed the 4-photo cap.
    let slots = Math.max(0, 4 - photos.length);
    for (const file of files) {
      if (slots <= 0) break;
      try {
        const uploadRes = await productsApi.uploadPhoto(file, undefined, 'product');
        const upload = uploadRes.data.data;
        const url = upload.url;
        setPhotos(prev => [...prev, url]);
        setPhotoVariants(prev => [...prev, upload.photoVariants]);
        setPrimaryPhoto(current => current || url);
        slots--;
      } catch (err: any) {
        failure ||= err?.response?.data?.error || 'Upload failed';
      }
    }
    if (failure) alert(failure);
  };

  const handleRemovePhoto = (url: string) => {
    setPhotos(prev => {
      const next = prev.filter(photo => photo !== url);
      if (next.length && primaryPhoto === url) setPrimaryPhoto(next[0]);
      if (!next.length) setPrimaryPhoto(null);
      return next;
    });
    setPhotoVariants(prev => prev.filter(variant => variant.largeUrl !== url));
  };

  const handleSave = async () => {
    if (validateProductFields(form)) return;
    setSaving(true);
    try {
      const photosToSave = photos.length ? photos : (editing?.photoUrl ? [editing.photoUrl] : []);
      const orderedPhotos = primaryPhoto
        ? [primaryPhoto, ...photosToSave.filter(photo => photo !== primaryPhoto)]
        : photosToSave;
      const orderedVariants = orderedPhotos.map(url =>
        photoVariants.find(variant => variant.largeUrl === url) || { thumbnailUrl: url, largeUrl: url }
      );
      await persistCatalogProduct(form, {
        kind: 'single',
        photos: {
          photoUrl: orderedPhotos[0] || undefined,
          photos: orderedPhotos,
          photoVariants: orderedVariants,
          imageAssetIds: orderedVariants.flatMap(variant => variant.assetId ? [variant.assetId] : []),
        },
      }, editing?.id, categories);
      setEditorMode('list');
      setEditing(null);
      await load();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Failed to save');
    } finally { setSaving(false); }
  };

  const handleDelete = async (id: string) => {
    setDeleting(true);
    try {
      await catalogApi.delete(id);
      setConfirmDeleteId(null);
      await load();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Failed to delete');
    } finally { setDeleting(false); }
  };

  const isSuperAdmin = useAuthStore(s => s.isSuperAdmin());
  const pendingBulkCount = bulkItems.filter(i => i.status === 'pending' && !i.error).length;

  const handleCleanStorage = async (dryRun: boolean) => {
    setCleaningStorage(true);
    try {
      const res = await productsApi.cleanStorage(dryRun);
      setStorageResult(res.data.data);
      if (!dryRun) await load();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Storage cleanup failed');
    } finally {
      setCleaningStorage(false);
    }
  };

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-4">
      {editorMode === 'list' && (<>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 text-gray-600 dark:text-slate-400 text-xs font-semibold rounded-xl transition-colors cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Bulk Images
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={e => { handleBulkFileSelect(e); setShowBulkUpload(true); }} />
          </label>
          <label className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:border-emerald-400 hover:text-emerald-600 text-gray-600 dark:text-slate-400 text-xs font-semibold rounded-xl transition-colors cursor-pointer">
            <FileSpreadsheet className="w-3.5 h-3.5" /> Upload Excel
            <input type="file" accept=".xlsx,.xls,.csv,.numbers" className="hidden" onChange={handleExcelFileSelect} />
          </label>
          <button onClick={handleDownloadTemplate}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:border-gray-400 text-gray-600 dark:text-slate-400 text-xs font-semibold rounded-xl transition-colors">
            <Download className="w-3.5 h-3.5" /> Template
          </button>
          {isSuperAdmin && (
            <button onClick={() => handleCleanStorage(true)} disabled={cleaningStorage}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:border-red-400 hover:text-red-600 text-gray-600 dark:text-slate-400 text-xs font-semibold rounded-xl transition-colors disabled:opacity-50">
              {cleaningStorage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Clean Storage
            </button>
          )}
          <button onClick={openCreate} className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm">
            <Plus className="w-3.5 h-3.5" /> Add Product
          </button>
        </div>
      </div>

      {storageResult && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Storage Cleanup {storageResult.dryRun ? '(Dry Run)' : ''}</h3>
            <div className="text-xs text-gray-600 dark:text-slate-300 space-y-1">
              <p>Preserved assets: {storageResult.preservedAssets}</p>
              <p>Orphaned assets: {storageResult.orphanedAssets}</p>
              <p>Local files scanned: {storageResult.scannedLocalFiles}; unused: {storageResult.pendingLocalFiles}</p>
              <p>Supabase files scanned: {storageResult.scannedSupabaseFiles}; unused: {storageResult.pendingSupabaseFiles}</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setStorageResult(null)} className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 rounded-xl">Close</button>
              {storageResult.dryRun && (storageResult.pendingLocalFiles > 0 || storageResult.pendingSupabaseFiles > 0) && (
                <button onClick={() => handleCleanStorage(false)} disabled={cleaningStorage}
                  className="flex-1 py-2.5 text-sm font-semibold text-white bg-red-500 rounded-xl disabled:opacity-50">
                  {cleaningStorage ? 'Cleaning...' : 'Clean Now'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
        <input type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search by name or code..." className={`${inp} pl-9`} />
        {search && <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2"><X className="w-4 h-4 text-gray-500" /></button>}
      </div>

      {/* Category tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        <button onClick={() => setActiveCat('all')}
          className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${activeCat === 'all' ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-400 border border-gray-200 dark:border-slate-700'}`}>
          All
        </button>
        {categories.map(cat => (
          <button key={cat.id} onClick={() => setActiveCat(cat.id)}
            className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${activeCat === cat.id ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-400 border border-gray-200 dark:border-slate-700'}`}>
            <CategoryIcon icon={cat.icon} name={cat.name} className="w-4 h-4 object-contain" />{cat.name}
          </button>
        ))}
      </div>

      <p className="text-xs text-gray-500">{filtered.length} product{filtered.length !== 1 ? 's' : ''}</p>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          <Package className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">{search || activeCat !== 'all' ? 'No products match.' : 'No products in catalog yet.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
          {filtered.map(p => (
            <div key={p.id} className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 overflow-hidden shadow-sm flex flex-col">
              <div className="relative aspect-square bg-gray-50 dark:bg-slate-700">
                <SmartImage
                  src={p.photoUrl}
                  alt={p.name}
                  className="h-full w-full"
                  imgClassName="object-cover"
                  fallback={<div className="w-full h-full flex items-center justify-center text-3xl">🥦</div>}
                />
                {p.foodType && p.foodType !== 'na' && (
                  <span className="absolute right-1.5 top-1.5 text-sm leading-none" title={p.foodType}>{p.foodType === 'veg' ? '🟢' : p.foodType === 'egg' ? '🟤' : '🔴'}</span>
                )}
                {p.categoryName && (
                  <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[9px] font-bold bg-black/50 text-white px-1.5 py-0.5 rounded-md">
                    <CategoryIcon icon={p.categoryIcon || ''} name={p.categoryName} className="w-3 h-3 object-contain" />
                    {p.categoryName}
                  </span>
                )}
              </div>
              <div className="p-2 flex flex-col flex-1">
                <p className="text-xs font-semibold text-gray-900 dark:text-white line-clamp-2 leading-tight">
                  {p.foodType && p.foodType !== 'na' && <span className="mr-1">{p.foodType === 'veg' ? '🟢' : p.foodType === 'egg' ? '🟤' : '🔴'}</span>}
                  {p.name}
                </p>
                <p className="mt-0.5 text-[10px] font-medium tabular-nums text-indigo-600 dark:text-indigo-300">{p.productCode}</p>
                {p.localName && <p className="text-[10px] text-gray-500 mt-0.5 line-clamp-1">{p.localName}</p>}
                {p.description && <p className="mt-1 text-[10px] leading-snug text-gray-500 dark:text-slate-400 line-clamp-2">{p.description}</p>}
                <div className="mt-auto pt-2 flex gap-1.5">
                  <button onClick={() => openEdit(p)}
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors">
                    <Pencil className="w-3 h-3" /> Edit
                  </button>
                  <button onClick={() => setConfirmDeleteId(p.id)}
                    className="flex items-center justify-center px-2 py-1.5 text-[10px] text-red-500 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      </>)}

      {editorMode !== 'list' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button onClick={() => { setEditorMode('list'); setEditing(null); }} className="px-3 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800">Back</button>
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">{editing ? 'Edit Catalog Product' : 'Add Catalog Product'}</p>
                {editing && <p className="text-[11px] text-gray-500 font-mono">{editing.productCode}</p>}
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setEditorMode('list'); setEditing(null); }} className="px-3 py-2 text-xs font-semibold rounded-xl bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200">Cancel</button>
              <button onClick={handleSave} disabled={saving || !!validateProductFields(form)} className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 text-white disabled:opacity-50 flex items-center gap-2">
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{saving ? 'Saving...' : editing ? 'Save Changes' : 'Add to Catalog'}
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 p-5 space-y-5">
            <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-5">
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Photos</p>
                {primaryPhoto ? (
                  <div className="relative w-full aspect-square max-w-[320px] mx-auto">
                    <img src={primaryPhoto} alt={form.name} className="w-full h-full rounded-2xl object-cover border border-gray-200 dark:border-slate-600" />
                    <button type="button" onClick={() => handleRemovePhoto(primaryPhoto)} className="absolute top-2 left-2 w-7 h-7 bg-red-500 rounded-full flex items-center justify-center shadow-md" aria-label="Remove primary photo"><X className="w-4 h-4 text-white" /></button>
                  </div>
                ) : (
                  <label className="w-full aspect-square max-w-[320px] mx-auto rounded-2xl bg-gray-100 dark:bg-slate-700 border-2 border-dashed border-gray-300 dark:border-slate-500 flex flex-col items-center justify-center gap-1 cursor-pointer">
                    <Camera className="w-7 h-7 text-gray-500" /><span className="text-xs text-gray-500">Add photo</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleAddPhotos} />
                  </label>
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
                  <Upload className="h-3.5 w-3.5" /> Add photos
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleAddPhotos} />
                </label>
                {photos.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {photos.map(photo => (
                      <button key={photo} type="button" onClick={() => setPrimaryPhoto(photo)} className={`relative w-16 h-16 rounded-xl overflow-hidden border-2 flex-shrink-0 ${primaryPhoto === photo ? 'border-emerald-500' : 'border-gray-200 dark:border-slate-600'}`}>
                        <img src={photo} alt="" className="h-full w-full object-cover" />
                        {primaryPhoto === photo && <span className="absolute inset-x-0 bottom-0 bg-emerald-500/90 text-[9px] font-bold text-white text-center">PRIMARY</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Basic Info</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Product Name *"><input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={inp} /></Field>
                  <Field label="Local Name"><input value={form.localName} onChange={e => setForm(f => ({ ...f, localName: e.target.value }))} className={inp} maxLength={30} /></Field>
                  <Field label="Search Aliases (hidden)"><input value={form.searchAliases} onChange={e => setForm(f => ({ ...f, searchAliases: e.target.value }))} className={inp} /></Field>
                  <Field label="Category"><select value={form.categoryId} onChange={e => {
                    const categoryId = e.target.value;
                    setForm(f => ({ ...f, categoryId, subcategoryId: findSubcategory(f.subCategory, categoryId)?.id || '' }));
                  }} className={inp}><option value="">Uncategorised</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                  <Field label="Subcategory / Sub Category"><input list="catalog-subcategory-options" value={form.subCategory} onChange={e => {
                    const subCategory = e.target.value;
                    setForm(f => ({ ...f, subCategory, subcategoryId: findSubcategory(subCategory, f.categoryId)?.id || '' }));
                  }} className={inp} />
                    <datalist id="catalog-subcategory-options">{subcategories.filter(sub => !form.categoryId || sub.categoryId === form.categoryId).map(sub => <option key={sub.id} value={sub.name} />)}</datalist>
                  </Field>
                  <Field label="Food Type"><select value={form.foodType} onChange={e => setForm(f => ({ ...f, foodType: e.target.value as ProductFields['foodType'] }))} className={inp}><option value="veg">Veg (default)</option><option value="non_veg">Non-Veg</option><option value="egg">Egg</option><option value="na">N/A</option></select></Field>
                </div>
                <Field label="Short Description"><textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} className={`${inp} resize-none`} rows={2} /></Field>
              </div>
            </div>

            <Section title="Master Catalog Details">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                <Field label="Target Item"><input value={form.targetItem} onChange={e => setForm(f => ({ ...f, targetItem: e.target.value }))} className={inp} /></Field>
                <Field label="Tier"><input value={form.tier} onChange={e => setForm(f => ({ ...f, tier: e.target.value }))} className={inp} /></Field>
                <Field label="Selected Brand"><input value={form.selectedBrand} onChange={e => setForm(f => ({ ...f, selectedBrand: e.target.value }))} className={inp} /></Field>
                <Field label="Brand"><input value={form.brand} onChange={e => setForm(f => ({ ...f, brand: e.target.value }))} className={inp} /></Field>
                <Field label="Variant / Pack Size"><input value={form.variant} onChange={e => setForm(f => ({ ...f, variant: e.target.value }))} className={inp} /></Field>
                <Field label="Unit"><input value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))} className={inp} /></Field>
                <Field label="MRP"><input value={form.mrp} onChange={e => setForm(f => ({ ...f, mrp: e.target.value }))} className={inp} inputMode="decimal" /></Field>
                <Field label="Approval Status"><input value={form.approvalStatus} onChange={e => setForm(f => ({ ...f, approvalStatus: e.target.value }))} className={inp} /></Field>
                <Field label="Quantity Value"><input value={form.quantityValue} onChange={e => setForm(f => ({ ...f, quantityValue: e.target.value }))} className={inp} inputMode="decimal" /></Field>
                <Field label="Quantity Unit"><input value={form.quantityUnit} onChange={e => setForm(f => ({ ...f, quantityUnit: e.target.value }))} className={inp} /></Field>
                <Field label="Net Quantity"><input value={form.netQuantity} onChange={e => setForm(f => ({ ...f, netQuantity: e.target.value }))} className={inp} /></Field>
                <Field label="Net Weight"><input value={form.netWeight} onChange={e => setForm(f => ({ ...f, netWeight: e.target.value }))} className={inp} /></Field>
                <Field label="Dimensions"><input value={form.dimensions} onChange={e => setForm(f => ({ ...f, dimensions: e.target.value }))} className={inp} /></Field>
                <Field label="Barcode / EAN"><input value={form.barcode} onChange={e => setForm(f => ({ ...f, barcode: e.target.value }))} className={inp} /></Field>
                <Field label="Article ID"><input value={form.articleId} onChange={e => setForm(f => ({ ...f, articleId: e.target.value }))} className={inp} /></Field>
                <Field label="Shelf Life"><input value={form.shelfLife} onChange={e => setForm(f => ({ ...f, shelfLife: e.target.value }))} className={inp} /></Field>
                <Field label="Country of Origin"><input value={form.countryOfOrigin} onChange={e => setForm(f => ({ ...f, countryOfOrigin: e.target.value }))} className={inp} /></Field>
                <Field label="Sold By"><input value={form.soldBy} onChange={e => setForm(f => ({ ...f, soldBy: e.target.value }))} className={inp} /></Field>
                <Field label="Manufacturer Name"><input value={form.manufacturerName} onChange={e => setForm(f => ({ ...f, manufacturerName: e.target.value }))} className={inp} /></Field>
                <Field label="Manufacturer Address"><input value={form.manufacturerAddress} onChange={e => setForm(f => ({ ...f, manufacturerAddress: e.target.value }))} className={inp} /></Field>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                <Field label="Showcase Description"><textarea value={form.showcaseDescription} onChange={e => setForm(f => ({ ...f, showcaseDescription: e.target.value }))} className={`${inp} resize-none`} rows={3} /></Field>
                <Field label="Full Description"><textarea value={form.fullDescription} onChange={e => setForm(f => ({ ...f, fullDescription: e.target.value }))} className={`${inp} resize-none`} rows={3} /></Field>
                <Field label="Ingredients"><textarea value={form.ingredients} onChange={e => setForm(f => ({ ...f, ingredients: e.target.value }))} className={`${inp} resize-none`} rows={3} /></Field>
                <Field label="Nutritional Information"><textarea value={form.nutritionalInformation} onChange={e => setForm(f => ({ ...f, nutritionalInformation: e.target.value }))} className={`${inp} resize-none`} rows={3} /></Field>
                <Field label="Allergen Information"><textarea value={form.allergenInformation} onChange={e => setForm(f => ({ ...f, allergenInformation: e.target.value }))} className={`${inp} resize-none`} rows={3} /></Field>
                <Field label="Disclaimer / Notes"><textarea value={form.disclaimer} onChange={e => setForm(f => ({ ...f, disclaimer: e.target.value }))} className={`${inp} resize-none`} rows={3} /></Field>
              </div>
              <Field label="Internal Notes"><textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} className={`${inp} resize-none`} rows={2} /></Field>
            </Section>
          </div>
        </div>
      )}

      {/* Confirm delete */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-sm p-5">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Remove from Catalog?</p>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">Cannot delete if already used in a store.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setConfirmDeleteId(null)} disabled={deleting} className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 rounded-xl">Cancel</button>
              <button onClick={() => handleDelete(confirmDeleteId)} disabled={deleting}
                className="flex-1 py-2.5 text-sm font-semibold text-white bg-red-500 rounded-xl hover:bg-red-600 disabled:opacity-50 flex items-center justify-center gap-2">
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Upload Modal ── */}
      {showBulkUpload && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => !bulkUploading && setShowBulkUpload(false)} />
          <div className="relative bg-white dark:bg-slate-800 w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85vh]">

            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700 flex-shrink-0">
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Bulk Upload from Images</p>
                <p className="text-xs text-gray-500 mt-0.5">Same fields as Add Product. Filename becomes the product name.</p>
              </div>
              {!bulkUploading && (
                <button onClick={() => { setShowBulkUpload(false); setBulkItems([]); setBulkProgress(0); }}
                  className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-700">
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              )}
            </div>

            {/* Add more images */}
            {!bulkUploading && (
              <div className="px-5 pt-3 flex-shrink-0">
                <label className="flex items-center justify-center gap-2 w-full py-2.5 border-2 border-dashed border-gray-200 dark:border-slate-600 rounded-xl text-xs font-semibold text-gray-500 hover:border-emerald-400 hover:text-emerald-600 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" /> Add more images
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleBulkFileSelect} />
                </label>
              </div>
            )}

            {/* Progress bar */}
            {bulkUploading && (
              <div className="px-5 pt-3 flex-shrink-0">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-semibold text-gray-700 dark:text-slate-300">Uploading...</p>
                  <p className="text-xs text-gray-500">{bulkProgress}%</p>
                </div>
                <div className="w-full h-2 bg-gray-100 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full transition-all duration-300" style={{ width: `${bulkProgress}%` }} />
                </div>
              </div>
            )}

            {/* Items list */}
            <div className="overflow-y-auto flex-1 p-4 space-y-2">
              {bulkItems.length === 0 ? (
                <div className="text-center py-10 text-gray-500">
                  <Upload className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">Select images to upload</p>
                </div>
              ) : bulkItems.map((item, idx) => (
                <div key={idx} className={`p-3 rounded-xl border transition-all ${
                  item.status === 'done' ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/10'
                  : item.status === 'error' ? 'border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/10'
                  : item.status === 'uploading' ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-900/10'
                  : 'border-gray-100 dark:border-slate-700 bg-gray-50 dark:bg-slate-700/50'
                }`}>
                  <div className="flex items-start gap-3">
                    <img src={item.preview} alt={item.name} className="w-14 h-14 rounded-xl object-cover flex-shrink-0" />
                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-gray-500 dark:text-slate-400 mb-1">{FIELD_LABELS.name}</label>
                        <input type="text" value={item.name} disabled={bulkUploading} placeholder="e.g. Fresh Tomatoes"
                          onChange={e => setBulkItems(prev => prev.map((bi, i) => i === idx ? recomputeBulkItem({ ...bi, name: e.target.value }) : bi))}
                          className="w-full px-2 py-1 text-xs border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-gray-500 dark:text-slate-400 mb-1">{FIELD_LABELS.localName}</label>
                        <input type="text" value={item.localName} disabled={bulkUploading} maxLength={30} placeholder="e.g. Tamatar"
                          onChange={e => setBulkItems(prev => prev.map((bi, i) => i === idx ? recomputeBulkItem({ ...bi, localName: e.target.value }) : bi))}
                          className="w-full px-2 py-1 text-xs border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-gray-500 dark:text-slate-400 mb-1">{FIELD_LABELS.searchAliases}</label>
                        <input type="text" value={item.searchAliases} disabled={bulkUploading} placeholder="e.g. Piyaj, Peeyaz"
                          onChange={e => setBulkItems(prev => prev.map((bi, i) => i === idx ? recomputeBulkItem({ ...bi, searchAliases: e.target.value }) : bi))}
                          className="w-full px-2 py-1 text-xs border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-gray-500 dark:text-slate-400 mb-1">{FIELD_LABELS.category}</label>
                        <select value={item.categoryId} disabled={bulkUploading}
                          onChange={e => setBulkItems(prev => prev.map((bi, i) => i === idx ? recomputeBulkItem({ ...bi, categoryId: e.target.value }) : bi))}
                          className="w-full px-2 py-1 text-xs border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60">
                          <option value="">No category</option>
                          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-semibold text-gray-500 dark:text-slate-400 mb-1">{FIELD_LABELS.description}</label>
                        <textarea value={item.description} disabled={bulkUploading} rows={2} placeholder="Optional"
                          onChange={e => setBulkItems(prev => prev.map((bi, i) => i === idx ? recomputeBulkItem({ ...bi, description: e.target.value }) : bi))}
                          className="w-full px-2 py-1 text-xs border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60 resize-none" />
                      </div>
                    </div>
                    <div className="flex-shrink-0 w-6 text-center">
                      {item.status === 'done' && <span className="text-emerald-500 text-sm">✓</span>}
                      {item.status === 'error' && <span className="text-red-500 text-sm">✗</span>}
                      {item.status === 'error' && !bulkUploading && (
                        <button title="Retry" onClick={() => setBulkItems(prev => prev.map((bi, i) => i === idx ? recomputeBulkItem(bi) : bi))}>
                          <RotateCcw className="w-4 h-4 text-gray-400 hover:text-indigo-500" />
                        </button>
                      )}
                      {item.status === 'uploading' && <Loader2 className="w-4 h-4 text-indigo-500 animate-spin" />}
                      {item.status === 'pending' && !bulkUploading && (
                        <button onClick={() => setBulkItems(prev => prev.filter((_, i) => i !== idx))}>
                          <X className="w-4 h-4 text-gray-300 hover:text-red-400" />
                        </button>
                      )}
                    </div>
                  </div>
                  {item.error && <p className="mt-2 text-[10px] text-red-500">{item.error}</p>}
                </div>
              ))}
            </div>

            <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-700 flex-shrink-0 flex gap-3">
              {bulkItems.length > 0 && bulkItems.every(i => i.status === 'done') && !bulkUploading ? (
                <button onClick={() => { setShowBulkUpload(false); setBulkItems([]); setBulkProgress(0); }}
                  className="flex-1 py-2.5 text-sm font-semibold text-white bg-emerald-500 rounded-xl hover:bg-emerald-600 transition-colors">
                  Done
                </button>
              ) : (
                <>
                  <button onClick={() => { setShowBulkUpload(false); setBulkItems([]); }} disabled={bulkUploading}
                    className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 rounded-xl disabled:opacity-50">
                    Cancel
                  </button>
                  <button onClick={handleBulkUpload}
                    disabled={bulkUploading || pendingBulkCount === 0}
                    className="flex-1 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50 flex items-center justify-center gap-2 transition-colors">
                    {bulkUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {bulkUploading ? 'Uploading...' : `Upload ${pendingBulkCount} product${pendingBulkCount !== 1 ? 's' : ''}`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Excel Upload Modal ── */}
      {showExcelUpload && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => !excelUploading && closeExcelUpload()} />
          <div className="relative bg-white dark:bg-slate-800 w-full sm:max-w-3xl rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700 flex-shrink-0">
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">Bulk Upload from Excel</p>
                <p className="text-xs text-gray-500 mt-0.5">Upload Master_Catalogue.xlsx directly, or download the Master Catalogue template.</p>
                <p className="text-xs text-gray-500 mt-0.5">Product Name &amp; Category are required. Missing categories and subcategories are created automatically.</p>
                <p className="text-xs text-gray-500 mt-0.5">MRP is imported from the catalogue; selling price is set on the store product page.</p>
                {excelDetectedColumns.length > 0 && (
                  <p className="mt-1 line-clamp-2 text-[10px] text-emerald-600 dark:text-emerald-400" title={excelDetectedColumns.join(', ')}>
                    Detected columns: {excelDetectedColumns.join(', ')}
                  </p>
                )}
              </div>
              {!excelUploading && (
                <button onClick={closeExcelUpload}
                  className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-700">
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              )}
            </div>

            {!excelUploading && (
              <div className="px-5 pt-3 flex-shrink-0 space-y-1.5">
                <label className="flex items-center justify-center gap-2 w-full py-2.5 border-2 border-dashed border-gray-200 dark:border-slate-600 rounded-xl text-xs font-semibold text-gray-500 hover:border-emerald-400 hover:text-emerald-600 cursor-pointer transition-colors">
                  <FolderOpen className="w-4 h-4" />
                  {excelImageFiles.length
                    ? `${excelImageFiles.length} image files selected${excelImageRoot ? ` from ${excelImageRoot}` : ''}`
                    : 'Select product images folder (optional)'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden"
                    {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                    onChange={handleExcelImagesSelect} />
                </label>
                {excelImageFiles.length > 0 && (
                  <div className="flex items-center justify-between gap-2 text-[10px] text-gray-500">
                    <span>{excelMatchedImageCount > 0 ? `${excelMatchedImageCount} images match the Excel paths` : 'No image paths matched yet. Check Main Image Path / All Image Paths.'}</span>
                    <button type="button" onClick={() => { setExcelImageFiles([]); setExcelImageRoot(''); }} className="font-semibold text-red-500">Clear</button>
                  </div>
                )}
                <p className="text-[10px] text-gray-500">Matches Main Image Path, All Image Paths, Image Folder and Image Filenames. If those are empty, images are discovered from a subfolder named after the product. The selected root folder is ignored.</p>
              </div>
            )}

            {excelUploading && (
              <div className="px-5 pt-3 flex-shrink-0">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-semibold text-gray-700 dark:text-slate-300">Uploading...</p>
                  <p className="text-xs text-gray-500">{excelProgress}%</p>
                </div>
                <div className="w-full h-2 bg-gray-100 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full transition-all duration-300" style={{ width: `${excelProgress}%` }} />
                </div>
              </div>
            )}

            <div className="overflow-auto flex-1 p-4">
              <table className="w-full min-w-[1320px] text-xs">
                <thead>
                  <tr className="text-left text-gray-500 dark:text-slate-400">
                    {EXCEL_PREVIEW_COLUMNS.map(column => (
                      <th key={column.key} className="pb-2 pr-2">{column.label}</th>
                    ))}
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {excelRows.map((row, idx) => (
                    <tr key={idx} className={`border-t border-gray-100 dark:border-slate-700 ${row.status === 'done' ? 'bg-emerald-50 dark:bg-emerald-900/10' : row.status === 'error' ? 'bg-red-50 dark:bg-red-900/10' : ''}`}>
                      <td className="py-2 pr-2">
                        <input type="text" value={row.name} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? recomputeRowError({ ...r, name: e.target.value }) : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60" />
                      </td>
                      <td className="py-2 pr-2">
                        <select value={row.categoryId} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => {
                            if (i !== idx) return r;
                            const categoryId = e.target.value;
                            const categoryRaw = categoryId ? (categories.find(c => c.id === categoryId)?.name || r.categoryRaw) : '';
                            return recomputeRowError({ ...r, categoryId, categoryRaw, subcategoryId: findSubcategory(r.subCategory, categoryId)?.id || '' });
                          }))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60">
                          <option value="">Select</option>
                          {categories.map(c => <option key={c.id} value={c.id}>{c.name}{c.slug ? ` (${c.slug})` : ''}</option>)}
                        </select>
                        {row.error && <p className="text-[10px] text-red-500 mt-0.5">{row.error}</p>}
                      </td>
                      <td className="py-2 pr-2">
                        <input type="text" list={`excel-subcategories-${idx}`} value={row.subCategory} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => {
                            if (i !== idx) return r;
                            const subCategory = e.target.value;
                            return { ...r, subCategory, subcategoryId: findSubcategory(subCategory, r.categoryId)?.id || '' };
                          }))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60" />
                        <datalist id={`excel-subcategories-${idx}`}>{subcategories.filter(sub => !row.categoryId || sub.categoryId === row.categoryId).map(sub => <option key={sub.id} value={sub.name} />)}</datalist>
                      </td>
                      <td className="py-2 pr-2">
                        <input type="text" value={row.brand} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, brand: e.target.value } : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60" />
                      </td>
                      <td className="py-2 pr-2">
                        <input type="text" value={row.variant} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, variant: e.target.value } : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60" />
                      </td>
                      <td className="py-2 pr-2">
                        <input type="text" value={row.mrp} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, mrp: e.target.value } : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60" />
                      </td>
                      <td className="py-2 pr-2">
                        <select value={row.foodType || ''} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, foodType: e.target.value as ProductFields['foodType'] } : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60">
                          <option value="">Select</option>
                          <option value="veg">Veg</option>
                          <option value="non_veg">Non-Veg</option>
                          <option value="egg">Egg</option>
                          <option value="na">NA</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2">
                        <input type="text" value={row.description} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, description: e.target.value, fullDescription: e.target.value } : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60" />
                      </td>
                      <td className="py-2 pr-2">
                        <input type="text" value={row.photoPath} disabled={excelUploading}
                          onChange={e => setExcelRows(prev => prev.map((r, i) => i === idx ? { ...r, photoPath: e.target.value, mainImagePath: e.target.value } : r))}
                          className="w-full px-2 py-1 border border-gray-200 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white disabled:opacity-60"
                          placeholder="Products/.../image.jpg" />
                      </td>
                      <td className="py-2 text-center">
                        {row.status === 'done' && <span className="text-emerald-500">✓</span>}
                        {row.status === 'error' && <span className="text-red-500">✗</span>}
                        {row.status === 'error' && !excelUploading && (
                          <button title="Retry" onClick={() => setExcelRows(prev => prev.map((r, i) => i === idx ? recomputeRowError(r) : r))}>
                            <RotateCcw className="w-4 h-4 text-gray-400 hover:text-indigo-500" />
                          </button>
                        )}
                        {row.status === 'uploading' && <Loader2 className="w-4 h-4 text-indigo-500 animate-spin" />}
                        {row.status === 'pending' && !excelUploading && (
                          <button onClick={() => setExcelRows(prev => prev.filter((_, i) => i !== idx))}>
                            <X className="w-4 h-4 text-gray-300 hover:text-red-400" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {excelRows.length === 0 && (
                <div className="text-center py-10 text-gray-500 text-sm">No rows</div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-700 flex-shrink-0 flex gap-3">
              {excelRows.length > 0 && excelRows.every(i => i.status === 'done') && !excelUploading ? (
                <button onClick={closeExcelUpload}
                  className="flex-1 py-2.5 text-sm font-semibold text-white bg-emerald-500 rounded-xl hover:bg-emerald-600 transition-colors">
                  Done
                </button>
              ) : (
                <>
                  <button onClick={closeExcelUpload} disabled={excelUploading}
                    className="flex-1 py-2.5 text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 rounded-xl disabled:opacity-50">
                    Cancel
                  </button>
                  <button onClick={handleExcelUpload}
                    disabled={excelUploading || excelRows.filter(i => i.status === 'pending' && !i.error).length === 0}
                    className="flex-1 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50 flex items-center justify-center gap-2 transition-colors">
                    {excelUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {excelUploading ? 'Uploading...' : `Upload ${excelRows.filter(i => i.status === 'pending' && !i.error).length} product${excelRows.filter(i => i.status === 'pending' && !i.error).length !== 1 ? 's' : ''}`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}


function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="block text-xs font-medium text-gray-700 dark:text-slate-300 mb-1.5">{label}</span>{children}</label>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="border-t border-gray-100 dark:border-slate-700 pt-5"><p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-4">{title}</p>{children}</section>;
}
