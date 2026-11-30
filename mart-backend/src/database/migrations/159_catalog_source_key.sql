ALTER TABLE mart_catalog_product_details
  ADD COLUMN IF NOT EXISTS source_key TEXT;

UPDATE mart_catalog_product_details
SET source_key = lower(regexp_replace(btrim(coalesce(
  nullif(article_id, ''),
  nullif(product_url, ''),
  nullif(product_name, '')
), ''), '\s+', ' ', 'g'))
WHERE source_key IS NULL
  AND coalesce(nullif(article_id, ''), nullif(product_url, ''), nullif(product_name, '')) IS NOT NULL;

WITH ranked AS (
  SELECT product_id,
         ROW_NUMBER() OVER (PARTITION BY source_key ORDER BY product_id ASC) AS rn
  FROM mart_catalog_product_details
  WHERE source_key IS NOT NULL
)
UPDATE mart_catalog_product_details d
SET source_key = NULL
FROM ranked r
WHERE d.product_id = r.product_id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_catalog_product_details_source_key
  ON mart_catalog_product_details (source_key)
  WHERE source_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mart_products_catalog_lookup
  ON mart_products (is_catalog, is_bundle)
  WHERE is_catalog = true;
