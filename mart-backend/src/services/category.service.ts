import { query } from '../database/db';
import { v4 as uuidv4 } from 'uuid';
import { badRequest, conflict } from '../utils/apiError';

export const PRODUCT_PREFIX_PATTERN = /^[A-Z]{2,6}$/;
export const CATEGORY_CODE_PATTERN = /^[A-Z]{3,5}$/;

// A category slug is a stable key used in links and Home/Fresh configs. Keep it
// to lowercase words joined by single hyphens so every reference is unambiguous.
export const CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeCategorySlug(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest('Category slug is required');
  }
  const slug = value.trim().toLowerCase();
  if (!CATEGORY_SLUG_PATTERN.test(slug)) {
    throw badRequest('Category slug must be lowercase letters, numbers and single hyphens (e.g. leafy-greens)');
  }
  return slug;
}

export function normalizeProductPrefix(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest('Product prefix is required');
  }
  const productPrefix = value.trim().toUpperCase();
  if (!PRODUCT_PREFIX_PATTERN.test(productPrefix)) {
    throw badRequest('Product prefix must be 2 to 6 letters');
  }
  return productPrefix;
}

export function normalizeCategoryCode(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest('Category code is required');
  }
  const categoryCode = value.trim().toUpperCase();
  if (!CATEGORY_CODE_PATTERN.test(categoryCode)) {
    throw badRequest('Category code must be 3 to 5 letters');
  }
  return categoryCode;
}

export interface MartCategory {
  id: string;
  name: string;
  slug: string;
  productPrefix: string;
  categoryCode: string | null;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
  isVisible: boolean;
  displayOrder: number | null;
  productCount?: number;
}

export class CategoryService {
  static async findAll(activeOnly = false): Promise<MartCategory[]> {
    const where = activeOnly ? `WHERE c.is_active = true` : '';
    const result = await query<MartCategory>(
      `SELECT c.id, c.name, c.slug, c.product_prefix as "productPrefix", c.category_code as "categoryCode",
              c.icon, c.sort_order as "sortOrder", c.is_active as "isActive",
              c.is_visible as "isVisible", c.display_order as "displayOrder",
              COUNT(DISTINCT p.id)::int as "productCount"
       FROM mart_categories c
       LEFT JOIN mart_products p ON p.category_id = c.id
       ${where}
       GROUP BY c.id
       ORDER BY c.sort_order ASC, c.name ASC`
    );
    return result.rows;
  }

  static async create(data: Partial<MartCategory>): Promise<MartCategory> {
    const id = uuidv4();
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!name) throw badRequest('Category name is required');
    const slug = normalizeCategorySlug(data.slug);
    const productPrefix = normalizeProductPrefix(data.productPrefix);
    const categoryCode = data.categoryCode === undefined || data.categoryCode === null
      || (typeof data.categoryCode === 'string' && !data.categoryCode.trim())
      ? null
      : normalizeCategoryCode(data.categoryCode);

    const existing = await query(`SELECT 1 FROM mart_categories WHERE LOWER(slug) = $1`, [slug]);
    if (existing.rows.length) throw conflict('Category slug is already used');
    const prefixDuplicate = await query(`SELECT 1 FROM mart_categories WHERE UPPER(product_prefix) = $1`, [productPrefix]);
    if (prefixDuplicate.rows.length) throw conflict('Product prefix is already used by another category');
    if (categoryCode) {
      const codeDuplicate = await query(`SELECT 1 FROM mart_categories WHERE UPPER(category_code) = $1`, [categoryCode]);
      if (codeDuplicate.rows.length) throw conflict('Category code is already used');
    }

    try {
      const result = await query<MartCategory>(
        `INSERT INTO mart_categories (id, name, slug, product_prefix, category_code, icon, sort_order, is_visible, display_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, name, slug, product_prefix as "productPrefix", category_code as "categoryCode", icon,
                 sort_order as "sortOrder", is_active as "isActive", is_visible as "isVisible", display_order as "displayOrder"`,
        [id, name, slug, productPrefix, categoryCode, data.icon || null, data.sortOrder || 0,
         data.isVisible !== false, data.displayOrder ?? data.sortOrder ?? 0]
      );
      return result.rows[0];
    } catch (err: any) {
      // The check above can lose a race; the unique constraint is the source of truth.
      if (err?.code === '23505') {
        if (String(err?.constraint || '').includes('category_code')) throw conflict('Category code is already used');
        if (String(err?.constraint || '').includes('product_prefix')) throw conflict('Product prefix is already used by another category');
        throw conflict('Category slug is already used');
      }
      throw err;
    }
  }

  static async update(id: string, data: Partial<MartCategory>): Promise<MartCategory | null> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;

    let slug: string | undefined;
    if (data.slug !== undefined) {
      slug = normalizeCategorySlug(data.slug);
      const duplicate = await query(`SELECT 1 FROM mart_categories WHERE LOWER(slug) = $1 AND id <> $2`, [slug, id]);
      if (duplicate.rows.length) throw conflict('Category slug is already used');
    }

    let categoryCode: string | null | undefined;
    if (data.categoryCode !== undefined) {
      categoryCode = data.categoryCode === null
        || (typeof data.categoryCode === 'string' && !data.categoryCode.trim())
        ? null
        : normalizeCategoryCode(data.categoryCode);
      if (categoryCode) {
        const codeDuplicate = await query(`SELECT 1 FROM mart_categories WHERE UPPER(category_code) = $1 AND id <> $2`, [categoryCode, id]);
        if (codeDuplicate.rows.length) throw conflict('Category code is already used');
      }
    }

    if (data.name !== undefined) { fields.push(`name = $${i++}`); params.push(data.name); }
    if (slug !== undefined) { fields.push(`slug = $${i++}`); params.push(slug); }
    if (categoryCode !== undefined) { fields.push(`category_code = $${i++}`); params.push(categoryCode); }
    if (data.productPrefix !== undefined) {
      const productPrefix = normalizeProductPrefix(data.productPrefix);
      const prefixDuplicate = await query(`SELECT 1 FROM mart_categories WHERE UPPER(product_prefix) = $1 AND id <> $2`, [productPrefix, id]);
      if (prefixDuplicate.rows.length) throw conflict('Product prefix is already used by another category');
      const existing = await query<{ productPrefix: string | null; count: string }>(
        `SELECT c.product_prefix as "productPrefix", COUNT(DISTINCT p.id)::TEXT as count
         FROM mart_categories c
         LEFT JOIN mart_products p ON p.category_id = c.id
         WHERE c.id = $1
         GROUP BY c.id`,
        [id]
      );
      const row = existing.rows[0];
      if (row && Number(row.count) > 0 && row.productPrefix !== productPrefix) {
        throw badRequest('Product prefix cannot change after products exist for this category');
      }
      fields.push(`product_prefix = $${i++}`);
      params.push(productPrefix);
    }
    if (data.icon !== undefined) { fields.push(`icon = $${i++}`); params.push(data.icon); }
    if (data.sortOrder !== undefined) { fields.push(`sort_order = $${i++}`); params.push(data.sortOrder); }
    if (data.isActive !== undefined) { fields.push(`is_active = $${i++}`); params.push(data.isActive); }
    if (data.isVisible !== undefined) { fields.push(`is_visible = $${i++}`); params.push(data.isVisible); }
    if (data.displayOrder !== undefined) { fields.push(`display_order = $${i++}`); params.push(data.displayOrder); }

    if (!fields.length) return null;
    fields.push(`updated_at = NOW()`);
    params.push(id);

    try {
      const result = await query<MartCategory>(
        `UPDATE mart_categories SET ${fields.join(', ')} WHERE id = $${i}
         RETURNING id, name, slug, product_prefix as "productPrefix", category_code as "categoryCode", icon,
                 sort_order as "sortOrder", is_active as "isActive", is_visible as "isVisible", display_order as "displayOrder"`,
        params
      );
      return result.rows[0] || null;
    } catch (err: any) {
      // A concurrent update can pass the duplicate check; the unique index wins.
      if (err?.code === '23505') {
        if (String(err?.constraint || '').includes('category_code')) throw conflict('Category code is already used');
        if (String(err?.constraint || '').includes('product_prefix')) throw conflict('Product prefix is already used by another category');
        throw conflict('Category slug is already used');
      }
      throw err;
    }
  }

  static async upsertFromImport(data: {
    categoryId?: string;
    categoryCode?: string;
    name: string;
    slug?: string;
    productPrefix?: string;
    isActive?: boolean;
    isVisible?: boolean;
    displayOrder?: number | null;
  }): Promise<'created' | 'updated'> {
    const name = String(data.name || '').trim();
    if (!name) throw badRequest('Category name is required');
    const categoryCode = data.categoryCode ? normalizeCategoryCode(data.categoryCode) : null;
    const slug = normalizeCategorySlug(data.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
    const productPrefix = normalizeProductPrefix(data.productPrefix || categoryCode || name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase());
    const existing = await query<{ id: string }>(
      `SELECT id FROM mart_categories
        WHERE ($1::text IS NOT NULL AND UPPER(category_code) = UPPER($1))
           OR LOWER(slug) = LOWER($2)
           OR LOWER(name) = LOWER($3)
        LIMIT 1`,
      [categoryCode, slug, name]
    );
    if (existing.rows[0]) {
      await query(
        `UPDATE mart_categories
            SET name = $2, slug = $3, product_prefix = COALESCE(product_prefix, $4), category_code = COALESCE(category_code, $5),
                is_active = COALESCE($6, is_active), is_visible = COALESCE($7, is_visible),
                display_order = COALESCE($8, display_order), updated_at = NOW()
          WHERE id = $1`,
        [existing.rows[0].id, name, slug, productPrefix, categoryCode, data.isActive, data.isVisible, data.displayOrder]
      );
      return 'updated';
    }
    await query(
      `INSERT INTO mart_categories (id, name, slug, product_prefix, category_code, sort_order, is_active, is_visible, display_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [uuidv4(), name, slug, productPrefix, categoryCode, data.displayOrder ?? 0, data.isActive !== false, data.isVisible !== false, data.displayOrder ?? 0]
    );
    return 'created';
  }

  static async ensureUncategorized(): Promise<MartCategory> {
    const existing = await query<MartCategory>(
      `SELECT id, name, slug, product_prefix as "productPrefix", category_code as "categoryCode",
              icon, sort_order as "sortOrder", is_active as "isActive", is_visible as "isVisible", display_order as "displayOrder"
         FROM mart_categories
        WHERE LOWER(slug) = 'uncategorized' OR LOWER(name) = 'uncategorized'
        LIMIT 1`
    );
    if (existing.rows[0]) return existing.rows[0];
    const result = await query<MartCategory>(
      `INSERT INTO mart_categories (id, name, slug, product_prefix, category_code, icon, sort_order, is_active, is_visible, display_order)
       VALUES ($1, 'Uncategorized', 'uncategorized', 'UNC', 'UNC', '📦', 9999, true, true, 9999)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name, slug, product_prefix as "productPrefix", category_code as "categoryCode",
                 icon, sort_order as "sortOrder", is_active as "isActive", is_visible as "isVisible", display_order as "displayOrder"`,
      [uuidv4()]
    );
    return result.rows[0];
  }

  static async delete(id: string): Promise<void> {
    await query(`DELETE FROM mart_categories WHERE id = $1`, [id]);
  }
}
