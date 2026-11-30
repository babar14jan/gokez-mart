import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL
  || 'postgresql://postgres:postgres@localhost:5433/gokez_mart_test';
process.env.MART_JWT_SECRET = 'catalog-import-test-secret';
process.env.IMAGE_STORAGE_DRIVER = 'hostinger';

import { normalizeCatalogDetails } from '../src/services/catalogDetails.service';
import {
  catalogImageSource,
  catalogSourceKey,
  deriveCatalogDisplayName,
  imagePathsFromRow,
  matchUploadedImages,
  parseCatalogWorkbook,
  resolveCatalogCategoryId,
} from '../src/services/catalogImport.service';

describe('Master catalogue import', () => {
  test('parses the scraper workbook headers into canonical fields', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Target Item', 'Tier', 'Selected Brand', 'Product Name', 'Category', 'Sub Category', 'Variant / Pack Size', 'MRP', 'Selling Price', 'Discount', 'Rating Count', 'Full Product Description', 'Article ID', 'All Image Paths', 'Scrape Status'],
      ['Milk 500 ml', 'Tier A', 'Amul', 'Amul Taaza Milk 500 ml', 'Dairy', 'Toned Milk', '500 ml', '40', '38', '5% OFF', '27,535', 'Fresh milk', '491022104', 'Products/GM_001/milk_01.jpg; Products/GM_001/milk_02.jpg', 'Success'],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Master Catalogue');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const rows = parseCatalogWorkbook(buffer);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].values.productName, 'Amul Taaza Milk 500 ml');
    assert.equal(rows[0].values.category, 'Dairy');
    assert.equal(rows[0].values.subCategory, 'Toned Milk');
    assert.equal(rows[0].values.discountText, '5% OFF');
    assert.equal(rows[0].values.articleId, '491022104');
    assert.ok(rows[0].values.allImagePaths.includes('milk_02.jpg'));
  });

  test('parses workbooks that omit category and sub category columns', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Target Item', 'Product Name', 'Article ID', 'Scrape Status'],
      ['Milk 500 ml', 'Amul Taaza Milk 500 ml', '491022104', 'Success'],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Master Catalogue');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const rows = parseCatalogWorkbook(buffer);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].values.productName, 'Amul Taaza Milk 500 ml');
    assert.equal(rows[0].values.articleId, '491022104');
    assert.equal(rows[0].values.category, undefined);
    assert.equal(rows[0].values.subCategory, undefined);
  });

  test('normalises source numbers and keeps the raw discount text', () => {
    const details = normalizeCatalogDetails({
      category: 'Dairy', subCategory: 'Toned Milk',
      mrp: '40', sellingPrice: '38', discount: '5% OFF',
      rating: '3.7', ratingCount: '27,535', imageCount: '7', shelfLife: 'None',
      rawData: { anything: true },
    });
    assert.ok(details);
    assert.equal(details.category, 'Dairy');
    assert.equal(details.subCategory, 'Toned Milk');
    assert.equal(details.mrp, 40);
    assert.equal(details.sellingPrice, 38);
    assert.equal(details.discountText, '5% OFF');
    assert.equal(details.discountPercent, 5);
    assert.equal(details.rating, 3.7);
    assert.equal(details.ratingCount, 27535);
    assert.equal(details.imageCount, 7);
    assert.equal(details.shelfLife, null);
    assert.deepEqual(details.rawData, { anything: true });
  });

  test('keeps the store-facing name within the storefront limit', () => {
    const title = 'A very long master catalogue product title that must not overflow the product card layout';
    const name = deriveCatalogDisplayName(title, 'Milk 500 ml');
    assert.ok(name.length <= 40);
    assert.equal(name, 'A very long master catalogue product');
  });

  test('keeps development image storage local when a remote driver is configured', async () => {
    const { config } = await import('../src/config');
    assert.notEqual(config.env, 'production');
    assert.equal(config.imageStorage.driver, 'local');
  });

  test('matches scraper image paths to files from a directory upload', () => {
    const files = [
      { originalname: 'Catalogue/Products/GM_001_Milk/milk_01.jpg' },
      { originalname: 'Catalogue/Products/GM_001_Milk/milk_02.jpg' },
    ];
    const matches = matchUploadedImages([
      'Products/GM_001_Milk/milk_01.jpg',
      'Products/GM_001_Milk/milk_02.jpg',
      'Products/GM_001_Milk/missing.jpg',
    ], files);
    assert.deepEqual(matches, [0, 1, null]);
  });

  test('matches paths relative to the base folder without cross-folder fallbacks', () => {
    const files = [
      { originalname: 'products/A/milk.jpg' },
      { originalname: 'products/B/milk.jpg' },
      { originalname: 'products/B/curd.jpg' },
    ];
    const matches = matchUploadedImages([
      'Products/B/milk.jpg',
      'Products/B/curd.jpg',
      'Products/A/missing.jpg',
    ], files, 'products');
    assert.deepEqual(matches, [1, 2, null]);
  });

  test('matches every photo listed for one product subfolder', () => {
    const files = [
      { originalname: 'products/GM_001/milk_01.jpg' },
      { originalname: 'products/GM_001/milk_02.jpg' },
      { originalname: 'products/GM_001/milk_03.jpg' },
    ];
    const matches = matchUploadedImages([
      'Products/GM_001/milk_01.jpg',
      'Products/GM_001/milk_02.jpg',
      'Products/GM_001/milk_03.jpg',
    ], files, 'products');
    assert.deepEqual(matches, [0, 1, 2]);
  });

  test('derives target folder and file name from the source relative path', () => {
    assert.deepEqual(
      catalogImageSource('Products/GM_001 Milk/milk_01.jpg', 'products'),
      { folder: 'GM_001-Milk', baseName: 'milk_01' }
    );
  });

  test('builds image paths from image folder and filename columns', () => {
    assert.deepEqual(
      imagePathsFromRow({
        imageFolder: 'Products/GM_001',
        imageFilenames: 'milk_01.jpg; milk_02.jpg',
      }),
      ['Products/GM_001/milk_01.jpg', 'Products/GM_001/milk_02.jpg']
    );
  });

  test('resolves categories by name, mapping, or default', () => {
    const categories = [{ id: 'cat-1', name: 'Milk', slug: 'milk' }];
    assert.equal(resolveCatalogCategoryId('milk', categories, {}, null), 'cat-1');
    assert.equal(resolveCatalogCategoryId('Amul Milk 1 L', categories, { 'Amul Milk 1 L': 'cat-1' }, null), 'cat-1');
    assert.equal(resolveCatalogCategoryId('Dairy', categories, { Dairy: 'cat-1' }, null, 'Toned Milk'), 'cat-1');
    assert.equal(resolveCatalogCategoryId('Unknown', categories, { 'Toned Milk': 'cat-1' }, null, 'Toned Milk'), 'cat-1');
    assert.equal(resolveCatalogCategoryId('', categories, {}, 'cat-1'), 'cat-1');
    assert.equal(resolveCatalogCategoryId('Unknown', categories, {}, null), null);
    assert.equal(resolveCatalogCategoryId('', categories, { 'Milk 500 ml': 'cat-1' }, null, '', ['Milk 500 ml']), 'cat-1');
    assert.equal(resolveCatalogCategoryId('', categories, {}, 'cat-1', '', ['Milk 500 ml']), 'cat-1');
    assert.equal(resolveCatalogCategoryId('', categories, {}, null, '', ['milk']), null);
  });

  test('keeps category columns in both fresh-install and follow-up migrations', () => {
    const fresh = readFileSync(new URL('../src/database/migrations/155_catalog_product_details.sql', import.meta.url), 'utf8');
    const followUp = readFileSync(new URL('../src/database/migrations/156_catalog_product_details_categories.sql', import.meta.url), 'utf8');
    assert.match(fresh, /category\s+TEXT/);
    assert.match(fresh, /sub_category\s+TEXT/);
    assert.match(followUp, /ADD COLUMN IF NOT EXISTS category TEXT/);
    assert.match(followUp, /ADD COLUMN IF NOT EXISTS sub_category TEXT/);
  });

  test('seeds quick-commerce category names without the Daily Essentials catch-all', () => {
    const migration = readFileSync(new URL('../src/database/migrations/157_quick_commerce_categories.sql', import.meta.url), 'utf8');
    assert.match(migration, /Dairy, Bread & Eggs/);
    assert.match(migration, /'Grocery'/);
    assert.match(migration, /Spices & Masalas/);
    assert.match(migration, /Snacks & Beverages/);
    assert.match(migration, /product_prefix/);
    assert.doesNotMatch(migration, /Grocery & Staples/);
    assert.doesNotMatch(migration, /SELECT 'Daily Essentials'/);
  });

  test('builds stable source keys for import idempotency', () => {
    assert.equal(catalogSourceKey({ articleId: ' 491022104 ', productName: 'Amul Milk' }), '491022104');
    assert.equal(catalogSourceKey({ productUrl: ' HTTPS://Example.com/Product ', productName: 'Amul Milk' }), 'https://example.com/product');
    assert.equal(catalogSourceKey({ productName: '  Amul   Taaza   Milk  ' }), 'amul taaza milk');
    assert.equal(catalogSourceKey({}), null);
  });

  test('lists the main image before secondary images without duplicates', () => {
    assert.deepEqual(imagePathsFromRow({
      mainImagePath: 'Products/GM_001/milk_01.jpg',
      imageFilenames: 'milk_01.jpg; milk_02.jpg',
      allImagePaths: 'Products/GM_001/milk_01.jpg;Products/GM_001/milk_03.jpg',
      imageFolder: 'Products/GM_001',
    }), [
      'Products/GM_001/milk_01.jpg',
      'Products/GM_001/milk_03.jpg',
      'Products/GM_001/milk_02.jpg',
    ]);
  });

  test('canonical category and import idempotency migrations cover repaired fields', () => {
    const canonical = readFileSync(new URL('../src/database/migrations/158_canonical_catalog_categories.sql', import.meta.url), 'utf8');
    assert.match(canonical, /canonical_slug/);
    assert.match(canonical, /product_prefix/);
    assert.match(canonical, /mart_catalog_product_details/);
    assert.match(canonical, /mart_home_sections/);
    assert.match(canonical, /CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_categories_name_lower/);

    const sourceKey = readFileSync(new URL('../src/database/migrations/159_catalog_source_key.sql', import.meta.url), 'utf8');
    assert.match(sourceKey, /ADD COLUMN IF NOT EXISTS source_key TEXT/);
    assert.match(sourceKey, /CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_catalog_product_details_source_key/);
    assert.match(sourceKey, /idx_mart_products_catalog_lookup/);

    const idempotency = readFileSync(new URL('../src/database/migrations/160_catalog_import_idempotency.sql', import.meta.url), 'utf8');
    assert.match(idempotency, /mart_catalog_import_results/);
    assert.match(idempotency, /idempotency_key TEXT PRIMARY KEY/);
  });

  test('bulk add validates UUIDs and reports the actual inserted count', () => {
    const controller = readFileSync(new URL('../src/controllers/index.ts', import.meta.url), 'utf8');
    assert.match(controller, /productIds must be valid UUIDs/);
    assert.match(controller, /ON CONFLICT \(store_id, product_id\) DO NOTHING\s+RETURNING product_id/);
    assert.match(controller, /added: inserted\.rowCount/);
  });

  test('catalogue upload rejects an oversized total image payload', () => {
    const routes = readFileSync(new URL('../src/routes/index.ts', import.meta.url), 'utf8');
    assert.match(routes, /totalBytes > 200 \* 1024 \* 1024/);
  });
});
