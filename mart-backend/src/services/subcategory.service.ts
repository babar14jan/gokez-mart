import { query } from '../database/db';
import { v4 as uuidv4 } from 'uuid';
import { badRequest, conflict } from '../utils/apiError';

export const SUBCATEGORY_CODE_PATTERN = /^[A-Z]{2,4}$/;
export const SUBCATEGORY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeSubcategoryCode(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest('Subcategory code is required');
  }
  const subcategoryCode = value.trim().toUpperCase();
  if (!SUBCATEGORY_CODE_PATTERN.test(subcategoryCode)) {
    throw badRequest('Subcategory code must be 2 to 4 letters');
  }
  return subcategoryCode;
}

export function normalizeSlug(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest('Subcategory slug is required');
  }
  const slug = value.trim().toLowerCase();
  if (!SUBCATEGORY_SLUG_PATTERN.test(slug)) {
    throw badRequest('Subcategory slug must be lowercase letters, numbers and single hyphens (e.g. toned-milk)');
  }
  return slug;
}

export interface MartSubcategory {
  id: string;
  categoryId: string;
  subcategoryCode: string;
  name: string;
  slug: string;
  isActive: boolean;
  isVisible: boolean;
  displayOrder: number;
  categoryName?: string;
}

const SUBCATEGORY_FIELDS = `id, category_id as "categoryId", subcategory_code as "subcategoryCode", name, slug,
  is_active as "isActive", is_visible as "isVisible", display_order as "displayOrder"`;
const SUBCATEGORY_SELECT = `s.id, s.category_id as "categoryId", s.subcategory_code as "subcategoryCode", s.name, s.slug,
  s.is_active as "isActive", s.is_visible as "isVisible", s.display_order as "displayOrder"`;

function mapSubcategoryConflict(err: any): never {
  const constraint = String(err?.constraint || '');
  if (constraint.includes('category_code')) throw conflict('Subcategory code is already used in this category');
  if (constraint.includes('slug')) throw conflict('Subcategory slug is already used in this category');
  throw conflict('Subcategory code or slug is already used in this category');
}

export function subcategoryIdCode(categoryCode: string, subcategoryCode: string): string {
  return `SUB-${String(categoryCode ?? '').trim().toUpperCase()}-${String(subcategoryCode ?? '').trim().toUpperCase()}`;
}

export class SubcategoryService {
  static async findAll(categoryId?: string, activeOnly = false): Promise<MartSubcategory[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (categoryId) {
      conditions.push(`s.category_id = $1`);
      params.push(categoryId);
    }
    if (activeOnly) conditions.push(`s.is_active = true`);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query<MartSubcategory>(
      `SELECT ${SUBCATEGORY_SELECT}, c.name as "categoryName"
         FROM mart_subcategories s
         LEFT JOIN mart_categories c ON c.id = s.category_id
         ${where}
        ORDER BY s.display_order ASC, s.name ASC`,
      params
    );
    return result.rows;
  }

  static async findById(id: string): Promise<MartSubcategory | null> {
    const result = await query<MartSubcategory>(
      `SELECT ${SUBCATEGORY_SELECT}, c.name as "categoryName"
         FROM mart_subcategories s
         LEFT JOIN mart_categories c ON c.id = s.category_id
        WHERE s.id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  static async create(data: Partial<MartSubcategory>): Promise<MartSubcategory> {
    if (!data.categoryId) throw badRequest('Category id is required');
    const subcategoryCode = normalizeSubcategoryCode(data.subcategoryCode);
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!name) throw badRequest('Subcategory name is required');
    const slug = normalizeSlug(data.slug);

    const codeDuplicate = await query(
      `SELECT 1 FROM mart_subcategories WHERE category_id = $1 AND UPPER(subcategory_code) = $2`,
      [data.categoryId, subcategoryCode]
    );
    if (codeDuplicate.rows.length) throw conflict('Subcategory code is already used in this category');
    const slugDuplicate = await query(
      `SELECT 1 FROM mart_subcategories WHERE category_id = $1 AND slug = $2`,
      [data.categoryId, slug]
    );
    if (slugDuplicate.rows.length) throw conflict('Subcategory slug is already used in this category');

    try {
      const result = await query<MartSubcategory>(
        `INSERT INTO mart_subcategories (id, category_id, subcategory_code, name, slug, is_active, is_visible, display_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${SUBCATEGORY_FIELDS}`,
        [uuidv4(), data.categoryId, subcategoryCode, name, slug,
         data.isActive !== false, data.isVisible !== false, data.displayOrder ?? 0]
      );
      return result.rows[0];
    } catch (err: any) {
      if (err?.code === '23505') mapSubcategoryConflict(err);
      throw err;
    }
  }

  static async update(id: string, data: Partial<MartSubcategory>): Promise<MartSubcategory | null> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    const categoryId = data.categoryId;

    if (data.subcategoryCode !== undefined) {
      const subcategoryCode = normalizeSubcategoryCode(data.subcategoryCode);
      const duplicate = categoryId
        ? await query(
            `SELECT 1 FROM mart_subcategories WHERE category_id = $1 AND UPPER(subcategory_code) = $2 AND id <> $3`,
            [categoryId, subcategoryCode, id]
          )
        : await query(
            `SELECT 1 FROM mart_subcategories
              WHERE category_id = (SELECT category_id FROM mart_subcategories WHERE id = $1)
                AND UPPER(subcategory_code) = $2 AND id <> $3`,
            [id, subcategoryCode, id]
          );
      if (duplicate.rows.length) throw conflict('Subcategory code is already used in this category');
      fields.push(`subcategory_code = $${i++}`);
      params.push(subcategoryCode);
    }

    if (data.slug !== undefined) {
      const slug = normalizeSlug(data.slug);
      const duplicate = categoryId
        ? await query(
            `SELECT 1 FROM mart_subcategories WHERE category_id = $1 AND slug = $2 AND id <> $3`,
            [categoryId, slug, id]
          )
        : await query(
            `SELECT 1 FROM mart_subcategories
              WHERE category_id = (SELECT category_id FROM mart_subcategories WHERE id = $1)
                AND slug = $2 AND id <> $3`,
            [id, slug, id]
          );
      if (duplicate.rows.length) throw conflict('Subcategory slug is already used in this category');
      fields.push(`slug = $${i++}`);
      params.push(slug);
    }

    if (categoryId !== undefined) { fields.push(`category_id = $${i++}`); params.push(categoryId); }
    if (data.name !== undefined) {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (!name) throw badRequest('Subcategory name is required');
      fields.push(`name = $${i++}`);
      params.push(name);
    }
    if (data.isActive !== undefined) { fields.push(`is_active = $${i++}`); params.push(data.isActive); }
    if (data.isVisible !== undefined) { fields.push(`is_visible = $${i++}`); params.push(data.isVisible); }
    if (data.displayOrder !== undefined) { fields.push(`display_order = $${i++}`); params.push(data.displayOrder); }

    if (!fields.length) return null;
    fields.push(`updated_at = NOW()`);
    params.push(id);

    try {
      const result = await query<MartSubcategory>(
        `UPDATE mart_subcategories SET ${fields.join(', ')} WHERE id = $${i}
         RETURNING ${SUBCATEGORY_FIELDS}`,
        params
      );
      return result.rows[0] || null;
    } catch (err: any) {
      if (err?.code === '23505') mapSubcategoryConflict(err);
      throw err;
    }
  }

  static async upsertFromImport(data: {
    categoryId: string;
    subcategoryCode: string;
    name: string;
    slug?: string;
    isActive?: boolean;
    isVisible?: boolean;
    displayOrder?: number | null;
  }): Promise<'created' | 'updated'> {
    const name = String(data.name || '').trim();
    if (!name) throw badRequest('Subcategory name is required');
    const subcategoryCode = normalizeSubcategoryCode(data.subcategoryCode);
    const slug = normalizeSlug(data.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
    const existing = await query<{ id: string }>(
      `SELECT id FROM mart_subcategories
        WHERE category_id = $1 AND (UPPER(subcategory_code) = UPPER($2) OR slug = $3 OR LOWER(name) = LOWER($4))
        LIMIT 1`,
      [data.categoryId, subcategoryCode, slug, name]
    );
    if (existing.rows[0]) {
      await query(
        `UPDATE mart_subcategories
            SET subcategory_code = $2, name = $3, slug = $4, is_active = COALESCE($5, is_active),
                is_visible = COALESCE($6, is_visible), display_order = COALESCE($7, display_order), updated_at = NOW()
          WHERE id = $1`,
        [existing.rows[0].id, subcategoryCode, name, slug, data.isActive, data.isVisible, data.displayOrder]
      );
      return 'updated';
    }
    await query(
      `INSERT INTO mart_subcategories (id, category_id, subcategory_code, name, slug, is_active, is_visible, display_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [uuidv4(), data.categoryId, subcategoryCode, name, slug, data.isActive !== false, data.isVisible !== false, data.displayOrder ?? 0]
    );
    return 'created';
  }

  static async delete(id: string): Promise<void> {
    await query(`DELETE FROM mart_subcategories WHERE id = $1`, [id]);
  }
}
