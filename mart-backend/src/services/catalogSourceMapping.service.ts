import { query } from '../database/db';
import { badRequest } from '../utils/apiError';

export interface CatalogSourceMapping {
  id: string;
  sourceName: string;
  sourceProductId: string;
  gokezProductId: string;
  productId: string | null;
  sourceUrl: string | null;
  sourceKey: string | null;
  firstSeenAt: Date | string;
  lastScrapedAt: Date | string;
  reviewStatus: string;
}

export type CatalogSourceMappingInput = Partial<CatalogSourceMapping> & { productCode?: string | null };

const MAPPING_FIELDS = `id, source_name as "sourceName", source_product_id as "sourceProductId",
  product_code as "gokezProductId", product_id as "productId", source_url as "sourceUrl",
  source_key as "sourceKey", first_seen_at as "firstSeenAt", last_scraped_at as "lastScrapedAt",
  review_status as "reviewStatus"`;

function text(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const cleaned = String(value).trim();
  return cleaned || null;
}

export async function findBySource(sourceName: string, sourceProductId: string): Promise<CatalogSourceMapping | null> {
  const result = await query<CatalogSourceMapping>(
    `SELECT ${MAPPING_FIELDS}
       FROM mart_catalog_source_mappings
      WHERE source_name = $1 AND source_product_id = $2
      LIMIT 1`,
    [sourceName, sourceProductId]
  );
  return result.rows[0] || null;
}

export async function findBySourceKey(sourceKey: string): Promise<CatalogSourceMapping | null> {
  const result = await query<CatalogSourceMapping>(
    `SELECT ${MAPPING_FIELDS}
       FROM mart_catalog_source_mappings
      WHERE source_key = $1
      LIMIT 1`,
    [sourceKey]
  );
  return result.rows[0] || null;
}

export async function upsertMapping(client: any, data: CatalogSourceMappingInput): Promise<CatalogSourceMapping | null> {
  const sourceName = text(data.sourceName);
  const sourceProductId = text(data.sourceProductId);
  const gokezProductId = text(data.gokezProductId ?? data.productCode);
  if (!sourceName || !sourceProductId || !gokezProductId) {
    throw badRequest('sourceName, sourceProductId and gokezProductId are required');
  }

  const existing = await client.query(
    `SELECT id, product_code as "gokezProductId"
       FROM mart_catalog_source_mappings
      WHERE source_name = $1 AND source_product_id = $2
      LIMIT 1`,
    [sourceName, sourceProductId]
  );
  const previous = existing.rows[0] as CatalogSourceMapping | undefined;
  const previousCode = text(previous?.gokezProductId ?? (previous as any)?.product_code);
  if (previous && previousCode && previousCode.toUpperCase() !== gokezProductId.toUpperCase()) {
    const reviewed = await client.query(
      `UPDATE mart_catalog_source_mappings
          SET review_status = 'manual-review', last_scraped_at = NOW(), updated_at = NOW()
        WHERE id = $1
        RETURNING ${MAPPING_FIELDS}`,
      [previous.id]
    );
    return (reviewed.rows[0] as CatalogSourceMapping) || null;
  }

  const result = await client.query(
    `INSERT INTO mart_catalog_source_mappings
       (source_name, source_product_id, product_code, product_id, source_url, source_key, review_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (source_name, source_product_id) DO UPDATE SET
       product_code = EXCLUDED.product_code,
       product_id = EXCLUDED.product_id,
       source_url = COALESCE(EXCLUDED.source_url, mart_catalog_source_mappings.source_url),
       source_key = COALESCE(EXCLUDED.source_key, mart_catalog_source_mappings.source_key),
       review_status = EXCLUDED.review_status,
       last_scraped_at = NOW(),
       updated_at = NOW()
     RETURNING ${MAPPING_FIELDS}`,
    [sourceName, sourceProductId, gokezProductId, text(data.productId), text(data.sourceUrl),
     text(data.sourceKey), data.reviewStatus || 'matched']
  );
  return (result.rows[0] as CatalogSourceMapping) || null;
}

export async function markNeedsReview(client: any, id: string): Promise<CatalogSourceMapping | null> {
  const result = await client.query(
    `UPDATE mart_catalog_source_mappings
        SET review_status = 'manual-review', updated_at = NOW()
      WHERE id = $1
      RETURNING ${MAPPING_FIELDS}`,
    [id]
  );
  return (result.rows[0] as CatalogSourceMapping) || null;
}

export async function listMappings(limit = 100, offset = 0): Promise<CatalogSourceMapping[]> {
  const result = await query<CatalogSourceMapping>(
    `SELECT ${MAPPING_FIELDS}
       FROM mart_catalog_source_mappings
      ORDER BY last_scraped_at DESC, source_name ASC, source_product_id ASC
      LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return result.rows;
}
