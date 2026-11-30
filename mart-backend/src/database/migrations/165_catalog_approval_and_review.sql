ALTER TABLE mart_catalog_product_details
  ADD COLUMN IF NOT EXISTS source_name TEXT,
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES mart_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subcategory_id UUID REFERENCES mart_subcategories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quantity_value NUMERIC(12,3),
  ADD COLUMN IF NOT EXISTS quantity_unit TEXT,
  ADD COLUMN IF NOT EXISTS net_quantity TEXT,
  ADD COLUMN IF NOT EXISTS unit TEXT,
  ADD COLUMN IF NOT EXISTS barcode TEXT,
  ADD COLUMN IF NOT EXISTS ingredients TEXT,
  ADD COLUMN IF NOT EXISTS nutritional_information TEXT,
  ADD COLUMN IF NOT EXISTS allergen_information TEXT,
  ADD COLUMN IF NOT EXISTS main_image_url TEXT,
  ADD COLUMN IF NOT EXISTS gallery_image_urls TEXT,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'Draft' CHECK (approval_status IN ('Draft', 'Pending Review', 'Approved', 'Rejected')),
  ADD COLUMN IF NOT EXISTS duplicate_review_status TEXT NOT NULL DEFAULT 'none' CHECK (duplicate_review_status IN ('none', 'potential', 'review', 'resolved')),
  ADD COLUMN IF NOT EXISTS duplicate_details JSONB;

UPDATE mart_catalog_product_details
SET source_name = COALESCE(NULLIF(BTRIM(sold_by), ''), 'JioMart')
WHERE COALESCE(BTRIM(source_name), '') = '';

UPDATE mart_catalog_product_details d
SET category_id = p.category_id,
    subcategory_id = p.subcategory_id
FROM mart_products p
WHERE d.product_id = p.id
  AND (d.category_id IS NULL OR d.subcategory_id IS NULL);

UPDATE mart_catalog_product_details d
SET subcategory_id = s.id
FROM mart_subcategories s
WHERE d.subcategory_id IS NULL
  AND s.category_id = d.category_id
  AND s.name = BTRIM(d.sub_category)
  AND COALESCE(BTRIM(d.sub_category), '') <> '';

CREATE TABLE IF NOT EXISTS mart_catalog_image_audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID REFERENCES mart_products(id) ON DELETE SET NULL,
  product_code TEXT,
  source_name TEXT,
  source_product_id TEXT,
  source_image_url TEXT,
  image_sequence INTEGER,
  image_type TEXT CHECK (image_type IN ('Main', 'Gallery')),
  local_image_path TEXT,
  target_storage_path TEXT,
  final_gokez_url TEXT,
  download_status TEXT,
  upload_status TEXT,
  error_details TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mart_catalog_image_audits_product_code
  ON mart_catalog_image_audits (product_code);
CREATE INDEX IF NOT EXISTS idx_mart_catalog_image_audits_source_product_id
  ON mart_catalog_image_audits (source_product_id);

WITH raw_images AS (
  SELECT
    d.product_id,
    p.product_code,
    COALESCE(NULLIF(BTRIM(d.sold_by), ''), 'JioMart') AS source_name,
    COALESCE(NULLIF(BTRIM(d.article_id), ''), NULLIF(BTRIM(d.product_url), '')) AS source_product_id,
    BTRIM(paths.image_path) AS source_image_url,
    paths.image_type,
    paths.path_order,
    d.image_download_status
  FROM mart_catalog_product_details d
  JOIN mart_products p ON p.id = d.product_id
  CROSS JOIN LATERAL (
    SELECT 'Main'::TEXT AS image_type, 1 AS path_order, BTRIM(d.main_image_path) AS image_path
    UNION ALL
    SELECT 'Main'::TEXT, 2, CASE
      WHEN COALESCE(BTRIM(d.image_folder), '') <> ''
       AND BTRIM(d.main_image_filename) NOT LIKE '%/%'
      THEN BTRIM(d.image_folder) || '/' || BTRIM(d.main_image_filename)
      ELSE BTRIM(d.main_image_filename)
    END
    UNION ALL
    SELECT 'Gallery'::TEXT, 3, BTRIM(t.image_path)
    FROM regexp_split_to_table(
      regexp_replace(COALESCE(d.all_image_paths, ''), E'[\\r\\n]+', ',', 'g'),
      '[;,]'
    ) AS t(image_path)
    UNION ALL
    SELECT 'Gallery'::TEXT, 4, CASE
      WHEN COALESCE(BTRIM(d.image_folder), '') <> ''
       AND BTRIM(t.image_path) NOT LIKE '%/%'
      THEN BTRIM(d.image_folder) || '/' || BTRIM(t.image_path)
      ELSE BTRIM(t.image_path)
    END
    FROM regexp_split_to_table(
      regexp_replace(COALESCE(d.image_filenames, ''), E'[\\r\\n]+', ',', 'g'),
      '[;,]'
    ) AS t(image_path)
  ) paths
  WHERE COALESCE(BTRIM(paths.image_path), '') <> ''
), ranked AS (
  SELECT *,
         ROW_NUMBER() OVER (
           PARTITION BY product_id, image_type
           ORDER BY path_order, source_image_url
         ) AS image_sequence,
         LOWER(REGEXP_REPLACE(REPLACE(source_image_url, '\', '/'), '^\./', '', 'g')) AS dedupe_key
  FROM raw_images
), deduped AS (
  SELECT DISTINCT ON (product_id, dedupe_key)
         product_id,
         product_code,
         source_name,
         source_product_id,
         source_image_url,
         image_sequence,
         image_type,
         source_image_url AS local_image_path,
         image_download_status
  FROM ranked
  ORDER BY product_id, dedupe_key, (image_type = 'Main') DESC, image_sequence
)
INSERT INTO mart_catalog_image_audits (
  product_id,
  product_code,
  source_name,
  source_product_id,
  source_image_url,
  image_sequence,
  image_type,
  local_image_path,
  download_status
)
SELECT
  product_id,
  product_code,
  source_name,
  source_product_id,
  source_image_url,
  image_sequence,
  image_type,
  local_image_path,
  image_download_status
FROM deduped
WHERE NOT EXISTS (
  SELECT 1 FROM mart_catalog_image_audits a
  WHERE a.product_id = deduped.product_id
    AND a.source_image_url = deduped.source_image_url
);

CREATE TABLE IF NOT EXISTS mart_catalog_scrape_audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name TEXT,
  target_item TEXT,
  source_product_id TEXT,
  source_url TEXT,
  match_status TEXT,
  matched_product_code TEXT,
  status TEXT,
  error_details TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_mart_catalog_scrape_audits_source_product_id
  ON mart_catalog_scrape_audits (source_product_id);
CREATE INDEX IF NOT EXISTS idx_mart_catalog_scrape_audits_status
  ON mart_catalog_scrape_audits (status);
