import * as XLSX from 'xlsx';

export interface ParsedCatalogRow {
  rowNumber: number;
  values: Record<string, string>;
}

export interface ParsedCatalogWorkbook {
  products: ParsedCatalogRow[];
  categories: ParsedCatalogCategory[];
  subcategories: ParsedCatalogSubcategory[];
  imageAudits: ParsedCatalogImageAudit[];
  scrapeAudits: ParsedCatalogScrapeAudit[];
  warnings: string[];
}

export interface ParsedCatalogCategory {
  rowNumber: number;
  categoryId: string;
  categoryName: string;
  categoryDescription?: string;
  internalDatabaseId?: string;
  isActive: boolean;
  isVisible: boolean;
  displayOrder: number | null;
}

export interface ParsedCatalogSubcategory {
  rowNumber: number;
  subcategoryId: string;
  subcategoryName: string;
  categoryId: string;
  categoryName?: string;
  internalDatabaseId?: string;
  isActive: boolean;
  displayOrder: number | null;
}

export interface ParsedCatalogImageAudit {
  rowNumber: number;
  productId: string;
  sourceName: string;
  sourceProductId: string;
  sourceImageUrl: string;
  imageSequence: number | null;
  imageType: string;
  localImagePath: string;
  targetStoragePath?: string;
  finalGokezUrl?: string;
  downloadStatus?: string;
  uploadStatus?: string;
  errorDetails?: string;
  timestamp?: string;
}

export interface ParsedCatalogScrapeAudit {
  rowNumber: number;
  sourceName: string;
  targetItem?: string;
  sourceProductId?: string;
  sourceUrl?: string;
  productMatch?: string;
  status?: string;
  errorDetails?: string;
  attemptedAt?: string;
  completedAt?: string;
}

const HEADERS: Record<string, string> = {
  targetitem: 'targetItem',
  tier: 'tier',
  selectedbrand: 'selectedBrand',
  productname: 'productName',
  name: 'productName',
  category: 'category',
  categoryoptional: 'category',
  subcategory: 'subCategory',
  subcategoryoptional: 'subCategory',
  'variantpacksize': 'variant',
  variant: 'variant',
  packsize: 'variant',
  mrp: 'mrp',
  sellingprice: 'sellingPrice',
  price: 'sellingPrice',
  discount: 'discountText',
  discountrate: 'discountText',
  rating: 'rating',
  ratingcount: 'ratingCount',
  productshowcasedescription: 'showcaseDescription',
  description: 'showcaseDescription',
  showcasedescription: 'showcaseDescription',
  fullproductdescription: 'fullDescription',
  disclaimer: 'disclaimer',
  brand: 'brand',
  soldby: 'soldBy',
  countryoforigin: 'countryOfOrigin',
  manufacturername: 'manufacturerName',
  manufactureraddress: 'manufacturerAddress',
  articleid: 'articleId',
  shelflife: 'shelfLife',
  vegnonveg: 'foodType',
  veg: 'foodType',
  foodtype: 'foodType',
  food: 'foodType',
  dimensions: 'dimensions',
  netweight: 'netWeight',
  producturl: 'productUrl',
  imagecount: 'imageCount',
  mainimagefilename: 'mainImageFilename',
  imagefilenames: 'imageFilenames',
  imagefolder: 'imageFolder',
  mainimagepath: 'mainImagePath',
  allimagepaths: 'allImagePaths',
  imagedownloadstatus: 'imageDownloadStatus',
  scrapestatus: 'scrapeStatus',
  notes: 'notes',
};

const MASTER_HEADER_ORDER = [
  'targetItem', 'tier', 'selectedBrand', 'productName', 'category', 'subCategory', 'variant', 'mrp', 'sellingPrice', 'discountText',
  'rating', 'ratingCount', 'showcaseDescription', 'fullDescription', 'disclaimer', 'brand', 'soldBy',
  'countryOfOrigin', 'manufacturerName', 'manufacturerAddress', 'articleId', 'shelfLife', 'foodType', 'vegNonVeg',
  'dimensions', 'netWeight', 'productUrl', 'imageCount', 'mainImageFilename', 'imageFilenames',
  'imageFolder', 'mainImagePath', 'allImagePaths', 'imageDownloadStatus', 'scrapeStatus', 'notes',
];

const PRODUCT_MASTER_HEADERS: Array<[string, string]> = [
  ['Product ID', 'productCode'],
  ['Target Item', 'targetItem'],
  ['Tier', 'tier'],
  ['Product Name', 'productName'],
  ['Brand', 'brand'],
  ['Category ID', 'categoryId'],
  ['Category Name', 'categoryName'],
  ['Subcategory ID', 'subcategoryId'],
  ['Subcategory Name', 'subcategoryName'],
  ['Variant / Pack Size', 'variant'],
  ['Quantity Value', 'quantityValue'],
  ['Quantity Unit', 'quantityUnit'],
  ['Net Weight / Net Quantity', 'netQuantity'],
  ['Unit', 'unit'],
  ['MRP', 'mrp'],
  ['Reference Selling Price', 'sellingPrice'],
  ['Short Description', 'showcaseDescription'],
  ['Full Description', 'fullDescription'],
  ['Food Type', 'foodType'],
  ['Veg / Non-Veg', 'vegNonVeg'],
  ['Country of Origin', 'countryOfOrigin'],
  ['Manufacturer Name', 'manufacturerName'],
  ['Manufacturer Address', 'manufacturerAddress'],
  ['Shelf Life', 'shelfLife'],
  ['Barcode / EAN', 'barcode'],
  ['Ingredients', 'ingredients'],
  ['Nutritional Information', 'nutritionalInformation'],
  ['Allergen Information', 'allergenInformation'],
  ['Main Image URL', 'mainImageUrl'],
  ['Gallery Image URLs', 'galleryImageUrls'],
  ['Source Name', 'sourceName'],
  ['Source Product ID', 'sourceProductId'],
  ['Source URL', 'productUrl'],
  ['Approval Status', 'approvalStatus'],
];

const PRODUCT_HEADER_MAP: Record<string, string> = {};
for (const [label, key] of PRODUCT_MASTER_HEADERS) PRODUCT_HEADER_MAP[normalizeHeader(label)] = key;

const DETAILED_HEADER_MAP: Record<string, string> = { ...HEADERS, ...PRODUCT_HEADER_MAP };
const ROW_NUMBER_HEADERS = ['rownumber', 'sourcerownumber', 'sheetrow'];

type FieldType = 'string' | 'boolean' | 'integer';

interface FieldDefinition {
  key: string;
  label: string;
  names: string[];
  type: FieldType;
  required?: boolean;
}

const CATEGORY_FIELDS: FieldDefinition[] = [
  { key: 'categoryId', label: 'Category ID', names: ['categoryid', 'categorycode'], type: 'string', required: true },
  { key: 'categoryName', label: 'Category Name', names: ['categoryname', 'category'], type: 'string', required: true },
  { key: 'categoryDescription', label: 'Category Description', names: ['categorydescription', 'description'], type: 'string' },
  { key: 'internalDatabaseId', label: 'Internal Database ID', names: ['internaldatabaseid', 'databaseid', 'internalid'], type: 'string' },
  { key: 'isActive', label: 'Is Active', names: ['isactive', 'active'], type: 'boolean' },
  { key: 'isVisible', label: 'Is Visible', names: ['isvisible', 'visible'], type: 'boolean' },
  { key: 'displayOrder', label: 'Display Order', names: ['displayorder', 'sortorder'], type: 'integer' },
];

const SUBCATEGORY_FIELDS: FieldDefinition[] = [
  { key: 'subcategoryId', label: 'Subcategory ID', names: ['subcategoryid', 'subcategorycode'], type: 'string', required: true },
  { key: 'subcategoryName', label: 'Subcategory Name', names: ['subcategoryname', 'subcategory', 'name'], type: 'string', required: true },
  { key: 'categoryId', label: 'Category ID', names: ['categoryid', 'categorycode'], type: 'string', required: true },
  { key: 'categoryName', label: 'Category Name', names: ['categoryname', 'category'], type: 'string' },
  { key: 'internalDatabaseId', label: 'Internal Database ID', names: ['internaldatabaseid', 'databaseid', 'internalid'], type: 'string' },
  { key: 'isActive', label: 'Is Active', names: ['isactive', 'active'], type: 'boolean' },
  { key: 'displayOrder', label: 'Display Order', names: ['displayorder', 'sortorder'], type: 'integer' },
];

const IMAGE_AUDIT_FIELDS: FieldDefinition[] = [
  { key: 'productId', label: 'Product ID', names: ['productid', 'productcode'], type: 'string', required: true },
  { key: 'sourceName', label: 'Source Name', names: ['sourcename', 'source'], type: 'string', required: true },
  { key: 'sourceProductId', label: 'Source Product ID', names: ['sourceproductid', 'articleid'], type: 'string', required: true },
  { key: 'sourceImageUrl', label: 'Source Image URL', names: ['sourceimageurl', 'imageurl'], type: 'string', required: true },
  { key: 'imageSequence', label: 'Image Sequence', names: ['imagesequence', 'sequence'], type: 'integer', required: true },
  { key: 'imageType', label: 'Image Type', names: ['imagetype'], type: 'string', required: true },
  { key: 'localImagePath', label: 'Local Image Path', names: ['localimagepath', 'localpath'], type: 'string', required: true },
  { key: 'targetStoragePath', label: 'Target Storage Path', names: ['targetstoragepath', 'storagepath'], type: 'string' },
  { key: 'finalGokezUrl', label: 'Final Gokez URL', names: ['finalgokezurl', 'finalurl', 'gokezurl'], type: 'string' },
  { key: 'downloadStatus', label: 'Download Status', names: ['downloadstatus'], type: 'string' },
  { key: 'uploadStatus', label: 'Upload Status', names: ['uploadstatus'], type: 'string' },
  { key: 'errorDetails', label: 'Error Details', names: ['errordetails', 'error'], type: 'string' },
  { key: 'timestamp', label: 'Timestamp', names: ['timestamp', 'recordedat', 'createdat'], type: 'string' },
];

const SCRAPE_AUDIT_FIELDS: FieldDefinition[] = [
  { key: 'sourceName', label: 'Source Name', names: ['sourcename', 'source'], type: 'string', required: true },
  { key: 'targetItem', label: 'Target Item', names: ['targetitem'], type: 'string' },
  { key: 'sourceProductId', label: 'Source Product ID', names: ['sourceproductid', 'articleid'], type: 'string' },
  { key: 'sourceUrl', label: 'Source URL', names: ['sourceurl', 'producturl'], type: 'string' },
  { key: 'productMatch', label: 'Product Match', names: ['productmatch', 'matchedproductcode', 'matchedproduct', 'matchstatus'], type: 'string' },
  { key: 'status', label: 'Status', names: ['status', 'scrapestatus'], type: 'string' },
  { key: 'errorDetails', label: 'Error Details', names: ['errordetails', 'error'], type: 'string' },
  { key: 'attemptedAt', label: 'Attempted At', names: ['attemptedat'], type: 'string' },
  { key: 'completedAt', label: 'Completed At', names: ['completedat'], type: 'string' },
];

function normalizeHeader(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sheetToMatrix(sheet: XLSX.WorkSheet): unknown[][] {
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false }) as unknown[][];
}

function findSheet(workbook: XLSX.WorkBook, name: string): XLSX.WorkSheet | undefined {
  const normalized = normalizeHeader(name);
  const sheetName = workbook.SheetNames.find(candidate => normalizeHeader(candidate) === normalized);
  return sheetName ? workbook.Sheets[sheetName] : undefined;
}

function findHeaderIndex(matrix: unknown[][], expected: string[], minimumScore: number): number {
  const wanted = new Set(expected);
  let headerIndex = -1;
  let bestScore = 0;
  for (let index = 0; index < Math.min(10, matrix.length); index++) {
    const score = (matrix[index] || []).filter(cell => wanted.has(normalizeHeader(cell))).length;
    if (score > bestScore) { bestScore = score; headerIndex = index; }
  }
  return bestScore >= minimumScore ? headerIndex : -1;
}

function parseBoolean(value: unknown): boolean {
  const text = String(value ?? '').trim().toLowerCase();
  return text === 'true' || text === 'yes' || text === '1' || text === 'y' || text === 't';
}

function parseInteger(value: unknown): number | null {
  const text = String(value ?? '').trim().replace(/,/g, '');
  if (!text) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function splitPaths(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value.split(/[;,\n\r|]/).map(item => item.trim()).filter(Boolean);
}

function parseLegacyMatrix(matrix: unknown[][]): ParsedCatalogRow[] {
  let headerIndex = 0;
  let bestScore = 0;
  for (let index = 0; index < Math.min(5, matrix.length); index++) {
    const score = (matrix[index] || []).filter(cell => HEADERS[normalizeHeader(cell)]).length;
    if (score > bestScore) { bestScore = score; headerIndex = index; }
  }
  const rawHeader = (matrix[headerIndex] || []).map(normalizeHeader);
  const keys = bestScore >= 3
    ? rawHeader.map(header => HEADERS[header] || '')
    : MASTER_HEADER_ORDER;
  const dataStart = bestScore >= 3 ? headerIndex + 1 : headerIndex;

  const rows: ParsedCatalogRow[] = [];
  for (let index = dataStart; index < matrix.length; index++) {
    const cells = matrix[index] || [];
    if (!cells.some(cell => String(cell ?? '').trim())) continue;
    const values: Record<string, string> = {};
    keys.forEach((key, column) => {
      if (!key) return;
      const value = String(cells[column] ?? '').trim();
      if (!values[key]) values[key] = value;
    });
    rows.push({ rowNumber: index + 1, values });
  }
  return rows;
}

function parseProductSheet(sheet: XLSX.WorkSheet, warnings: string[]): ParsedCatalogRow[] {
  const matrix = sheetToMatrix(sheet);
  const expected = Object.keys(DETAILED_HEADER_MAP);
  const headerIndex = findHeaderIndex(matrix, expected, 2);
  if (headerIndex < 0) {
    warnings.push(`PRODUCT_MASTER: missing required columns: ${PRODUCT_MASTER_HEADERS.map(([label]) => label).join(', ')}`);
    return parseLegacyMatrix(matrix);
  }
  const rawHeader = (matrix[headerIndex] || []).map(normalizeHeader);
  const missing = PRODUCT_MASTER_HEADERS.filter(([label]) => !rawHeader.includes(normalizeHeader(label)));
  if (missing.length) {
    warnings.push(`PRODUCT_MASTER: missing columns: ${missing.map(([label]) => label).join(', ')}`);
  }

  const used = new Set<number>();
  const columns: Array<{ index: number; key: string }> = [];
  for (const [label, key] of PRODUCT_MASTER_HEADERS) {
    const index = rawHeader.indexOf(normalizeHeader(label));
    if (index >= 0 && !used.has(index)) {
      columns.push({ index, key });
      used.add(index);
    }
  }
  rawHeader.forEach((header, index) => {
    if (used.has(index) || !header) return;
    const key = HEADERS[header];
    if (!key) return;
    columns.push({ index, key });
    used.add(index);
  });

  const rows: ParsedCatalogRow[] = [];
  for (let index = headerIndex + 1; index < matrix.length; index++) {
    const cells = matrix[index] || [];
    if (!cells.some(cell => String(cell ?? '').trim())) continue;
    const values: Record<string, string> = {};
    for (const column of columns) {
      const value = String(cells[column.index] ?? '').trim();
      if (value && !values[column.key]) values[column.key] = value;
    }
    rows.push({ rowNumber: index + 1, values });
  }
  return rows;
}

function parseFieldSheet<T extends object>(
  sheet: XLSX.WorkSheet,
  label: string,
  fields: FieldDefinition[],
  warnings: string[]
): T[] {
  const matrix = sheetToMatrix(sheet);
  const expected = fields.flatMap(field => field.names);
  const headerIndex = findHeaderIndex(matrix, expected, 1);
  if (headerIndex < 0) {
    warnings.push(`${label}: missing expected columns: ${fields.map(field => field.label).join(', ')}`);
    return [];
  }
  const rawHeader = (matrix[headerIndex] || []).map(normalizeHeader);
  const missing = fields.filter(field =>
    field.required && !rawHeader.some(header => field.names.includes(header)));
  if (missing.length) {
    warnings.push(`${label}: missing required columns: ${missing.map(field => field.label).join(', ')}`);
  }

  const columns: Array<{ index: number; field: FieldDefinition }> = [];
  for (const field of fields) {
    for (const name of field.names) {
      const index = rawHeader.indexOf(name);
      if (index >= 0) {
        columns.push({ index, field });
        break;
      }
    }
  }
  const rowNumberIndex = rawHeader.findIndex(header => ROW_NUMBER_HEADERS.includes(header));

  const rows: T[] = [];
  for (let index = headerIndex + 1; index < matrix.length; index++) {
    const cells = matrix[index] || [];
    if (!cells.some(cell => String(cell ?? '').trim())) continue;
    const record: Record<string, unknown> = {};
    for (const field of fields) {
      if (field.type === 'boolean') record[field.key] = false;
      else if (field.type === 'integer') record[field.key] = null;
      else record[field.key] = field.required ? '' : undefined;
    }
    for (const column of columns) {
      const text = String(cells[column.index] ?? '').trim();
      if (column.field.type === 'boolean') record[column.field.key] = parseBoolean(text);
      else if (column.field.type === 'integer') record[column.field.key] = parseInteger(text);
      else record[column.field.key] = text || (column.field.required ? '' : undefined);
    }
    const explicitRowNumber = rowNumberIndex >= 0 ? parseInteger(cells[rowNumberIndex]) : null;
    record.rowNumber = explicitRowNumber ?? index + 1;
    rows.push(record as unknown as T);
  }
  return rows;
}

export function parseCatalogWorkbook(buffer: Buffer): ParsedCatalogRow[] {
  return parseCatalogWorkbookDetailed(buffer).products;
}

export function parseCatalogWorkbookDetailed(buffer: Buffer): ParsedCatalogWorkbook {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const warnings: string[] = [];
  const productSheet = findSheet(workbook, 'PRODUCT_MASTER');
  const products = productSheet
    ? parseProductSheet(productSheet, warnings)
    : (() => {
      warnings.push('Missing required sheet: PRODUCT_MASTER; using first sheet with legacy parsing');
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      return sheet ? parseLegacyMatrix(sheetToMatrix(sheet)) : [];
    })();

  const categoriesSheet = findSheet(workbook, 'CATEGORY_MASTER');
  const categories = categoriesSheet
    ? parseFieldSheet<ParsedCatalogCategory>(categoriesSheet, 'CATEGORY_MASTER', CATEGORY_FIELDS, warnings)
    : (warnings.push('Missing sheet: CATEGORY_MASTER'), []);

  const subcategoriesSheet = findSheet(workbook, 'SUBCATEGORY_MASTER');
  const subcategories = subcategoriesSheet
    ? parseFieldSheet<ParsedCatalogSubcategory>(subcategoriesSheet, 'SUBCATEGORY_MASTER', SUBCATEGORY_FIELDS, warnings)
    : (warnings.push('Missing sheet: SUBCATEGORY_MASTER'), []);

  const imageAuditSheet = findSheet(workbook, 'IMAGE_AUDIT');
  const imageAudits = imageAuditSheet
    ? parseFieldSheet<ParsedCatalogImageAudit>(imageAuditSheet, 'IMAGE_AUDIT', IMAGE_AUDIT_FIELDS, warnings)
    : (warnings.push('Missing sheet: IMAGE_AUDIT'), []);

  const scrapeAuditSheet = findSheet(workbook, 'SCRAPE_AUDIT');
  const scrapeAudits = scrapeAuditSheet
    ? parseFieldSheet<ParsedCatalogScrapeAudit>(scrapeAuditSheet, 'SCRAPE_AUDIT', SCRAPE_AUDIT_FIELDS, warnings)
    : (warnings.push('Missing sheet: SCRAPE_AUDIT'), []);

  return { products, categories, subcategories, imageAudits, scrapeAudits, warnings };
}

/** Storefront names are bounded, so keep the scraped title in the details table. */
export function deriveCatalogDisplayName(title: string, targetItem: string, maxLength = 40): string {
  const full = (title || targetItem || '').trim();
  if (full.length <= maxLength) return full;
  const cut = full.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > maxLength / 2 ? cut.slice(0, lastSpace) : cut).trim();
}

export function normalizeImagePath(value: string): string {
  return String(value || '').replace(/\\/g, '/').replace(/^\.?\//, '').trim().toLowerCase();
}

export function catalogSourceKey(source: {
  articleId?: string | null;
  productUrl?: string | null;
  productName?: string | null;
}): string | null {
  const raw = source.articleId || source.productUrl || source.productName;
  if (!raw) return null;
  return String(raw).trim().replace(/\s+/g, ' ').toLowerCase() || null;
}

export function relativeImagePath(value: string, baseFolder = ''): string {
  const raw = String(value || '').replace(/\\/g, '/').replace(/^\.?\//, '').trim();
  const base = String(baseFolder || '').replace(/\\/g, '/').replace(/^\.?\//, '').replace(/\/$/, '').trim();
  if (!base) return raw;
  const lowerRaw = raw.toLowerCase();
  const lowerBase = base.toLowerCase();
  if (lowerRaw === lowerBase) return '';
  if (lowerRaw.startsWith(`${lowerBase}/`)) return raw.slice(base.length + 1);
  return raw;
}

function sanitizeImageSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export function catalogImageSource(originalName: string, baseFolder = ''): { folder: string; baseName: string } {
  const segments = relativeImagePath(originalName, baseFolder).split('/').filter(Boolean);
  const filename = segments.pop() || 'product';
  const folder = segments.map(sanitizeImageSegment).filter(Boolean).join('/').slice(0, 240);
  const baseName = sanitizeImageSegment(filename.replace(/\.[^.]+$/, '')) || 'product';
  return { folder, baseName };
}

export function imagePathsFromRow(values: Record<string, string>): string[] {
  const folder = String(values.imageFolder || '').replace(/\\/g, '/').replace(/\/$/, '').trim();
  const withFolder = (name: string) => name.includes('/') || !folder ? name : `${folder}/${name}`;
  const main = [
    ...splitPaths(values.mainImageUrl),
    ...splitPaths(values.mainImagePath),
    ...splitPaths(values.mainImageFilename).map(withFolder),
  ];
  const listed = [
    ...splitPaths(values.galleryImageUrls),
    ...splitPaths(values.allImagePaths),
    ...splitPaths(values.imageFilenames).map(withFolder),
  ];
  const seen = new Set(main.map(normalizeImagePath));
  return [...main, ...listed.filter(path => {
    const key = normalizeImagePath(path);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  })];
}

export function matchUploadedImages(
  paths: string[],
  files: Array<{ originalname: string }>,
  baseFolder = ''
): Array<number | null> {
  const names = files.map(file => normalizeImagePath(relativeImagePath(file.originalname, baseFolder)));
  const used = new Set<number>();
  return paths.map(path => {
    const wanted = normalizeImagePath(relativeImagePath(path, baseFolder));
    if (!wanted) return null;
    let index = names.findIndex((name, position) => !used.has(position) && name === wanted);
    if (index < 0 && !baseFolder) {
      index = names.findIndex((name, position) => !used.has(position) && name.endsWith(`/${wanted}`));
    }
    if (index < 0) return null;
    used.add(index);
    return index;
  });
}

type CatalogLookupEntry = {
  id: string;
  name?: string;
  slug?: string;
  categoryId?: string;
  subcategoryId?: string;
  subcategoryCode?: string;
};

export function resolveCatalogCategoryId(
  raw: string,
  categories: Array<CatalogLookupEntry>,
  categoryMap: Record<string, string>,
  defaultCategoryId: string | null,
  subCategory = '',
  mappingTokens: string[] = []
): string | null {
  const find = (key: string) => categories.find(category =>
    !category.categoryId && (
      category.id === key
      || (category.name || '').toLowerCase() === key.toLowerCase()
      || (category.slug || '').toLowerCase() === key.toLowerCase()
    ));
  const findSubcategory = (key: string) => categories.find(category =>
    Boolean(category.categoryId) && (
      category.id === key
      || category.subcategoryId === key
      || category.subcategoryCode === key
      || (category.name || '').toLowerCase() === key.toLowerCase()
      || (category.slug || '').toLowerCase() === key.toLowerCase()
    ));
  const resolveOne = (value: string, allowDirect: boolean): string | null | undefined => {
    const key = value.trim();
    if (!key) return undefined;
    if (allowDirect) {
      const direct = find(key);
      if (direct) return direct.id;
      const subcategory = findSubcategory(key);
      if (subcategory) return subcategory.categoryId ?? null;
    }
    const mapped = categoryMap[key] || categoryMap[key.split(/\s+/)[0]];
    if (mapped) return find(mapped)?.id ?? findSubcategory(mapped)?.categoryId ?? null;
    return undefined;
  };
  const fromCategory = resolveOne(raw, true);
  if (fromCategory !== undefined) return fromCategory;
  const fromSubCategory = resolveOne(subCategory, true);
  if (fromSubCategory !== undefined) return fromSubCategory;
  for (const token of mappingTokens) {
    const fromToken = resolveOne(token, false);
    if (fromToken !== undefined) return fromToken;
  }
  return defaultCategoryId;
}
