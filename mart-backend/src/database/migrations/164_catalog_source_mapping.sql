CREATE TABLE IF NOT EXISTS mart_catalog_source_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name TEXT NOT NULL,
  source_product_id TEXT NOT NULL,
  product_code TEXT NOT NULL,
  product_id UUID REFERENCES mart_products(id) ON DELETE SET NULL,
  source_url TEXT,
  source_key TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  review_status TEXT NOT NULL DEFAULT 'matched' CHECK (review_status IN ('matched', 'uncertain', 'manual-review', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT mart_catalog_source_mappings_source_product_key UNIQUE (source_name, source_product_id)
);

CREATE INDEX IF NOT EXISTS idx_mart_catalog_source_mappings_source_key
  ON mart_catalog_source_mappings (source_key);
CREATE INDEX IF NOT EXISTS idx_mart_catalog_source_mappings_source_url
  ON mart_catalog_source_mappings (source_url);
CREATE INDEX IF NOT EXISTS idx_mart_catalog_source_mappings_product_code
  ON mart_catalog_source_mappings (product_code);

INSERT INTO mart_catalog_source_mappings (
  source_name,
  source_product_id,
  product_code,
  product_id,
  source_url,
  source_key
)
SELECT DISTINCT ON (
  COALESCE(NULLIF(BTRIM(d.sold_by), ''), 'JioMart'),
  COALESCE(NULLIF(BTRIM(d.article_id), ''), NULLIF(BTRIM(d.product_url), ''))
)
  COALESCE(NULLIF(BTRIM(d.sold_by), ''), 'JioMart'),
  COALESCE(NULLIF(BTRIM(d.article_id), ''), NULLIF(BTRIM(d.product_url), '')),
  p.product_code,
  p.id,
  NULLIF(BTRIM(d.product_url), ''),
  NULLIF(BTRIM(d.source_key), '')
FROM mart_catalog_product_details d
JOIN mart_products p ON p.id = d.product_id
WHERE (
    COALESCE(BTRIM(d.article_id), '') <> ''
    OR COALESCE(BTRIM(d.product_url), '') <> ''
  )
  AND COALESCE(BTRIM(p.product_code), '') <> ''
ORDER BY
  COALESCE(NULLIF(BTRIM(d.sold_by), ''), 'JioMart'),
  COALESCE(NULLIF(BTRIM(d.article_id), ''), NULLIF(BTRIM(d.product_url), '')),
  d.updated_at DESC,
  d.created_at DESC
ON CONFLICT (source_name, source_product_id) DO NOTHING;
