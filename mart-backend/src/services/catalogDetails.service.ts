import { query } from '../database/db';

/**
 * Scraper metadata for master-catalogue products.
 *
 * These are reference fields from the source site. They deliberately do not
 * touch store price/unit columns: pricing stays per store.
 */

export interface CatalogDetails {
  sourceKey?: string | null;
  sourceName?: string | null;
  targetItem?: string | null;
  tier?: string | null;
  selectedBrand?: string | null;
  productName?: string | null;
  category?: string | null;
  subCategory?: string | null;
  categoryId?: string | null;
  subcategoryId?: string | null;
  variant?: string | null;
  mrp?: number | null;
  sellingPrice?: number | null;
  referenceSellingPrice?: number | null;
  discountText?: string | null;
  discountPercent?: number | null;
  rating?: number | null;
  ratingCount?: number | null;
  showcaseDescription?: string | null;
  fullDescription?: string | null;
  disclaimer?: string | null;
  brand?: string | null;
  soldBy?: string | null;
  countryOfOrigin?: string | null;
  manufacturerName?: string | null;
  manufacturerAddress?: string | null;
  articleId?: string | null;
  shelfLife?: string | null;
  vegNonVeg?: string | null;
  foodType?: 'veg' | 'non_veg' | 'egg' | 'na' | null;
  dimensions?: string | null;
  netWeight?: string | null;
  quantityValue?: number | null;
  quantityUnit?: string | null;
  netQuantity?: string | null;
  unit?: string | null;
  barcode?: string | null;
  ingredients?: string | null;
  nutritionalInformation?: string | null;
  allergenInformation?: string | null;
  mainImageUrl?: string | null;
  galleryImageUrls?: string | null;
  approvalStatus?: string | null;
  duplicateReviewStatus?: string | null;
  duplicateDetails?: Record<string, unknown> | null;
  productUrl?: string | null;
  imageCount?: number | null;
  mainImageFilename?: string | null;
  imageFilenames?: string | null;
  imageFolder?: string | null;
  mainImagePath?: string | null;
  allImagePaths?: string | null;
  imageDownloadStatus?: string | null;
  scrapeStatus?: string | null;
  notes?: string | null;
  rawData?: Record<string, unknown> | null;
}

type FieldKind = 'text' | 'number' | 'json';
type Field = { key: keyof CatalogDetails; column: string; kind: FieldKind };

const FIELDS: Field[] = [
  { key: 'sourceKey', column: 'source_key', kind: 'text' },
  { key: 'sourceName', column: 'source_name', kind: 'text' },
  { key: 'targetItem', column: 'target_item', kind: 'text' },
  { key: 'tier', column: 'tier', kind: 'text' },
  { key: 'selectedBrand', column: 'selected_brand', kind: 'text' },
  { key: 'productName', column: 'product_name', kind: 'text' },
  { key: 'category', column: 'category', kind: 'text' },
  { key: 'subCategory', column: 'sub_category', kind: 'text' },
  { key: 'categoryId', column: 'category_id', kind: 'text' },
  { key: 'subcategoryId', column: 'subcategory_id', kind: 'text' },
  { key: 'variant', column: 'variant', kind: 'text' },
  { key: 'mrp', column: 'mrp', kind: 'number' },
  { key: 'sellingPrice', column: 'selling_price', kind: 'number' },
  { key: 'discountText', column: 'discount_text', kind: 'text' },
  { key: 'discountPercent', column: 'discount_percent', kind: 'number' },
  { key: 'rating', column: 'rating', kind: 'number' },
  { key: 'ratingCount', column: 'rating_count', kind: 'number' },
  { key: 'showcaseDescription', column: 'showcase_description', kind: 'text' },
  { key: 'fullDescription', column: 'full_description', kind: 'text' },
  { key: 'disclaimer', column: 'disclaimer', kind: 'text' },
  { key: 'brand', column: 'brand', kind: 'text' },
  { key: 'soldBy', column: 'sold_by', kind: 'text' },
  { key: 'countryOfOrigin', column: 'country_of_origin', kind: 'text' },
  { key: 'manufacturerName', column: 'manufacturer_name', kind: 'text' },
  { key: 'manufacturerAddress', column: 'manufacturer_address', kind: 'text' },
  { key: 'articleId', column: 'article_id', kind: 'text' },
  { key: 'shelfLife', column: 'shelf_life', kind: 'text' },
  { key: 'vegNonVeg', column: 'veg_nonveg', kind: 'text' },
  { key: 'foodType', column: 'food_type', kind: 'text' },
  { key: 'dimensions', column: 'dimensions', kind: 'text' },
  { key: 'netWeight', column: 'net_weight', kind: 'text' },
  { key: 'quantityValue', column: 'quantity_value', kind: 'number' },
  { key: 'quantityUnit', column: 'quantity_unit', kind: 'text' },
  { key: 'netQuantity', column: 'net_quantity', kind: 'text' },
  { key: 'unit', column: 'unit', kind: 'text' },
  { key: 'barcode', column: 'barcode', kind: 'text' },
  { key: 'ingredients', column: 'ingredients', kind: 'text' },
  { key: 'nutritionalInformation', column: 'nutritional_information', kind: 'text' },
  { key: 'allergenInformation', column: 'allergen_information', kind: 'text' },
  { key: 'mainImageUrl', column: 'main_image_url', kind: 'text' },
  { key: 'galleryImageUrls', column: 'gallery_image_urls', kind: 'text' },
  { key: 'approvalStatus', column: 'approval_status', kind: 'text' },
  { key: 'duplicateReviewStatus', column: 'duplicate_review_status', kind: 'text' },
  { key: 'duplicateDetails', column: 'duplicate_details', kind: 'json' },
  { key: 'productUrl', column: 'product_url', kind: 'text' },
  { key: 'imageCount', column: 'image_count', kind: 'number' },
  { key: 'mainImageFilename', column: 'main_image_filename', kind: 'text' },
  { key: 'imageFilenames', column: 'image_filenames', kind: 'text' },
  { key: 'imageFolder', column: 'image_folder', kind: 'text' },
  { key: 'mainImagePath', column: 'main_image_path', kind: 'text' },
  { key: 'allImagePaths', column: 'all_image_paths', kind: 'text' },
  { key: 'imageDownloadStatus', column: 'image_download_status', kind: 'text' },
  { key: 'scrapeStatus', column: 'scrape_status', kind: 'text' },
  { key: 'notes', column: 'notes', kind: 'text' },
];

const NULL_TEXT = new Set(['', 'none', 'n/a', 'na', '-', '--', 'null']);

function asText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim().replace(/\s+/g, ' ');
  return NULL_TEXT.has(text.toLowerCase()) ? null : text;
}

function asFoodType(value: unknown): 'veg' | 'non_veg' | 'egg' | 'na' | null {
  const text = asText(value);
  if (!text) return null;
  const key = text.toLowerCase().replace(/[^a-z]/g, '');
  if (['veg', 'vegetarian', 'green'].includes(key)) return 'veg';
  if (['nonveg', 'nonvegetarian', 'red'].includes(key)) return 'non_veg';
  if (['egg', 'eggetarian', 'brown'].includes(key)) return 'egg';
  if (['na', 'notapplicable', 'none'].includes(key)) return 'na';
  return null;
}

function asNumber(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/,/g, '').replace(/%/g, '').replace(/\s*(off|OFF)\s*/g, '');
  if (!cleaned || NULL_TEXT.has(cleaned.toLowerCase())) return null;
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function asJson(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || NULL_TEXT.has(trimmed.toLowerCase())) return null;
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function normalizeCatalogDetails(value: unknown): CatalogDetails | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const details: CatalogDetails = {};
  let filled = false;
  for (const field of FIELDS) {
    if (source[field.key] === undefined && !(field.key === 'foodType' && source.vegNonVeg !== undefined)) continue;
    const normalized = field.key === 'foodType'
      ? (asFoodType(source[field.key] ?? source.vegNonVeg) || 'veg')
      : field.kind === 'text'
        ? asText(source[field.key])
        : field.kind === 'json'
          ? asJson(source[field.key])
          : asNumber(source[field.key]);
    (details as Record<string, unknown>)[field.key] = normalized;
    if (normalized !== null) filled = true;
  }
  if (!details.foodType) { details.foodType = 'veg'; filled = true; }
  if (details.sellingPrice == null && source.referenceSellingPrice !== undefined) {
    details.sellingPrice = asNumber(source.referenceSellingPrice);
    if (details.sellingPrice !== null) filled = true;
  }
  // Accept the shorter "discount" alias used by some hand-written sheets.
  if (details.discountText === undefined && source.discount !== undefined) {
    details.discountText = asText(source.discount);
    if (details.discountText) filled = true;
  }
  if (details.discountPercent === undefined && details.discountText) {
    const parsed = asNumber(details.discountText);
    if (parsed !== null) details.discountPercent = parsed;
  }
  if (source.rawData && typeof source.rawData === 'object' && !Array.isArray(source.rawData)) {
    details.rawData = source.rawData as Record<string, unknown>;
    filled = true;
  }
  return filled ? details : null;
}

export async function upsertCatalogDetails(
  client: any,
  productId: string,
  details: CatalogDetails | null
): Promise<void> {
  if (!details) return;
  const columns: string[] = [];
  const insertColumns: string[] = [];
  const insertValues: string[] = [];
  const values: unknown[] = [productId];
  for (const field of FIELDS) {
    const value = (details as Record<string, unknown>)[field.key];
    if (value === undefined) continue;
    const storedValue = field.kind === 'json' ? JSON.stringify(value || {}) : value;
    values.push(storedValue);
    insertColumns.push(field.column);
    insertValues.push(`$${values.length}${field.kind === 'json' ? '::jsonb' : ''}`);
    columns.push(`${field.column} = $${values.length}${field.kind === 'json' ? '::jsonb' : ''}`);
  }
  if (details.rawData !== undefined) {
    values.push(JSON.stringify(details.rawData || {}));
    insertColumns.push('raw_data');
    insertValues.push(`$${values.length}::jsonb`);
    columns.push(`raw_data = $${values.length}::jsonb`);
  }
  if (!columns.length) return;
  columns.push('updated_at = NOW()');
  await client.query(
    `INSERT INTO mart_catalog_product_details (product_id, ${insertColumns.join(', ')})
     VALUES (${insertValues.join(', ')})
     ON CONFLICT (product_id) DO UPDATE SET ${columns.join(', ')}`,
    values
  );
}

export async function getCatalogDetailsMap(productIds: string[]): Promise<Map<string, CatalogDetails>> {
  if (!productIds.length) return new Map();
  const select = FIELDS.map(field => `d.${field.column} as "${field.key}"`).join(', ');
  const result = await query<CatalogDetails & { productId: string }>(
    `SELECT d.product_id as "productId", ${select}, d.raw_data as "rawData"
       FROM mart_catalog_product_details d
      WHERE d.product_id = ANY($1::uuid[])`,
    [productIds]
  );
  return new Map(result.rows.map(row => {
    const { productId, ...details } = row;
    return [productId, details];
  }));
}

export interface PublicCatalogDetails {
  brand?: string | null;
  variant?: string | null;
  netQuantity?: string | null;
  netWeight?: string | null;
  quantityValue?: number | null;
  quantityUnit?: string | null;
  unit?: string | null;
  shelfLife?: string | null;
  countryOfOrigin?: string | null;
  manufacturerName?: string | null;
  manufacturerAddress?: string | null;
  ingredients?: string | null;
  nutritionalInformation?: string | null;
  allergenInformation?: string | null;
  disclaimer?: string | null;
  showcaseDescription?: string | null;
  fullDescription?: string | null;
  foodType?: 'veg' | 'non_veg' | 'egg' | 'na' | null;
  mrp?: number | null;
  soldBy?: string | null;
  dimensions?: string | null;
}

export async function getPublicCatalogDetailsMap(productIds: string[]): Promise<Map<string, PublicCatalogDetails>> {
  const detailsMap = await getCatalogDetailsMap(productIds);
  const out = new Map<string, PublicCatalogDetails>();
  for (const [productId, d] of detailsMap) {
    const pub: PublicCatalogDetails = {
      brand: d.brand || null, variant: d.variant || null, netQuantity: d.netQuantity || null, netWeight: d.netWeight || null,
      quantityValue: d.quantityValue ?? null, quantityUnit: d.quantityUnit || null, unit: d.unit || null,
      shelfLife: d.shelfLife || null, countryOfOrigin: d.countryOfOrigin || null, manufacturerName: d.manufacturerName || null,
      manufacturerAddress: d.manufacturerAddress || null, ingredients: d.ingredients || null, nutritionalInformation: d.nutritionalInformation || null,
      allergenInformation: d.allergenInformation || null, disclaimer: d.disclaimer || null,
      showcaseDescription: d.showcaseDescription || null, fullDescription: d.fullDescription || null,
      foodType: d.foodType || null, mrp: d.mrp ?? null, soldBy: d.soldBy || null, dimensions: d.dimensions || null,
    };
    if (Object.values(pub).some(v => v !== null && v !== undefined && v !== '')) out.set(productId, pub);
  }
  return out;
}

export async function findCatalogProductBySource(source: {
  sourceKey?: string | null;
  articleId?: string | null;
  productUrl?: string | null;
  name?: string | null;
}): Promise<string | null> {
  if (source.sourceKey) {
    const result = await query<{ id: string }>(
      `SELECT p.id FROM mart_products p
         JOIN mart_catalog_product_details d ON d.product_id = p.id
        WHERE p.is_catalog = true AND p.is_bundle = false AND d.source_key = $1 LIMIT 1`,
      [source.sourceKey]
    );
    if (result.rows[0]) return result.rows[0].id;
  }
  if (source.articleId) {
    const result = await query<{ id: string }>(
      `SELECT p.id FROM mart_products p
         JOIN mart_catalog_product_details d ON d.product_id = p.id
        WHERE p.is_catalog = true AND p.is_bundle = false AND d.article_id = $1 LIMIT 1`,
      [source.articleId]
    );
    if (result.rows[0]) return result.rows[0].id;
  }
  if (source.productUrl) {
    const result = await query<{ id: string }>(
      `SELECT p.id FROM mart_products p
         JOIN mart_catalog_product_details d ON d.product_id = p.id
        WHERE p.is_catalog = true AND p.is_bundle = false AND d.product_url = $1 LIMIT 1`,
      [source.productUrl]
    );
    if (result.rows[0]) return result.rows[0].id;
  }
  if (source.name) {
    const result = await query<{ id: string }>(
      `SELECT id FROM mart_products
        WHERE is_catalog = true AND is_bundle = false AND name = $1 LIMIT 1`,
      [source.name]
    );
    if (result.rows[0]) return result.rows[0].id;
  }
  return null;
}
