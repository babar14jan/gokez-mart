CREATE TABLE IF NOT EXISTS mart_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES mart_categories(id) ON DELETE CASCADE,
  subcategory_code TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT mart_subcategories_subcategory_code_format CHECK (subcategory_code ~ '^[A-Z]{2,6}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_subcategories_category_code_upper
  ON mart_subcategories (category_id, UPPER(subcategory_code));

CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_subcategories_category_slug
  ON mart_subcategories (category_id, slug);

INSERT INTO mart_subcategories (category_id, subcategory_code, name, slug, display_order)
SELECT c.id, v.code, v.name, v.slug, v.display_order
FROM mart_categories c
JOIN (VALUES
  ('vegetables', 'LEAF', 'Green Leafy Vegetables', 'green-leafy-vegetables', 1),
  ('vegetables', 'ROOT', 'Root Vegetables', 'root-vegetables', 2),
  ('vegetables', 'ONIO', 'Onion, Garlic & Potato', 'onion-garlic-potato', 3),
  ('vegetables', 'CABB', 'Cabbage & Flower Vegetables', 'cabbage-flower-vegetables', 4),
  ('vegetables', 'FVEG', 'Fruit Vegetables', 'fruit-vegetables', 5),
  ('vegetables', 'EXOT', 'Exotic & Hydroponic Vegetables', 'exotic-hydroponic-vegetables', 6),
  ('vegetables', 'HERB', 'Herbs & Seasonings', 'herbs-seasonings', 7),
  ('vegetables', 'OVEG', 'Other Vegetables', 'other-vegetables', 8),
  ('fruits', 'CITR', 'Citrus Fruits', 'citrus-fruits', 1),
  ('fruits', 'TROP', 'Tropical Fruits', 'tropical-fruits', 2),
  ('fruits', 'APPL', 'Apple & Pear', 'apple-pear', 3),
  ('fruits', 'BERR', 'Berries & Melons', 'berries-melons', 4),
  ('fruits', 'STON', 'Stone Fruits', 'stone-fruits', 5),
  ('fruits', 'DRYF', 'Dry Fruits & Nuts', 'dry-fruits-nuts', 6),
  ('fruits', 'OFRU', 'Other Fruits', 'other-fruits', 7)
) AS v(category_slug, code, name, slug, display_order) ON v.category_slug = c.slug
WHERE NOT EXISTS (
  SELECT 1
  FROM mart_subcategories s
  WHERE s.category_id = c.id AND UPPER(s.subcategory_code) = v.code
);

ALTER TABLE mart_products
  ADD COLUMN IF NOT EXISTS subcategory_id UUID REFERENCES mart_subcategories(id) ON DELETE SET NULL;

DO $$
DECLARE
  detail_record RECORD;
  base_code TEXT;
  candidate_code TEXT;
  base_slug TEXT;
  candidate_slug TEXT;
  suffix_index INTEGER;
BEGIN
  FOR detail_record IN
    SELECT s.category_id,
           s.sub_category,
           ROW_NUMBER() OVER (PARTITION BY s.category_id ORDER BY s.sub_category) AS row_number
    FROM (
      SELECT DISTINCT p.category_id, BTRIM(d.sub_category) AS sub_category
      FROM mart_catalog_product_details d
      JOIN mart_products p ON p.id = d.product_id
        WHERE p.category_id IS NOT NULL
          AND COALESCE(BTRIM(d.sub_category), '') <> ''
          AND NOT EXISTS (
            SELECT 1
            FROM mart_subcategories existing
            WHERE existing.category_id = p.category_id
              AND lower(existing.name) = lower(BTRIM(d.sub_category))
          )
    ) s
    ORDER BY s.category_id, s.sub_category
  LOOP
    base_code := UPPER(REGEXP_REPLACE(detail_record.sub_category, '[^A-Za-z]', '', 'g'));
    IF LENGTH(base_code) >= 3 THEN
      base_code := LEFT(base_code, 3);
    END IF;
    IF LENGTH(base_code) < 2 THEN
      base_code := 'GEN';
    END IF;

    candidate_code := base_code;
    suffix_index := detail_record.row_number::INTEGER;

    WHILE EXISTS (
      SELECT 1 FROM mart_subcategories
      WHERE category_id = detail_record.category_id
        AND UPPER(subcategory_code) = candidate_code
    ) LOOP
      IF suffix_index <= 26 THEN
        candidate_code := LEFT(base_code, 5) || CHR(64 + suffix_index);
      ELSIF suffix_index <= 676 THEN
        candidate_code := LEFT(base_code, 4)
          || CHR(64 + ((suffix_index - 1) / 26))
          || CHR(65 + ((suffix_index - 1) % 26));
      ELSE
        RAISE EXCEPTION 'Unable to allocate a unique subcategory code';
      END IF;
      suffix_index := suffix_index + 1;
    END LOOP;

    base_slug := LOWER(REGEXP_REPLACE(detail_record.sub_category, '[^A-Za-z0-9]', '', 'g'));
    IF base_slug = '' THEN
      base_slug := 'subcategory';
    END IF;

    candidate_slug := base_slug;
    suffix_index := detail_record.row_number::INTEGER;

    WHILE EXISTS (
      SELECT 1 FROM mart_subcategories
      WHERE category_id = detail_record.category_id
        AND slug = candidate_slug
    ) LOOP
      candidate_slug := base_slug || '-' || suffix_index;
      suffix_index := suffix_index + 1;
    END LOOP;

    INSERT INTO mart_subcategories (category_id, subcategory_code, name, slug)
    VALUES (detail_record.category_id, candidate_code, detail_record.sub_category, candidate_slug);
  END LOOP;
END $$;

WITH matches AS (
  SELECT DISTINCT ON (p.id) p.id, s.id AS subcategory_id
  FROM mart_products p
  JOIN mart_catalog_product_details d ON d.product_id = p.id
  JOIN mart_subcategories s
    ON s.category_id = p.category_id
   AND s.name = BTRIM(d.sub_category)
  WHERE p.subcategory_id IS NULL
    AND COALESCE(BTRIM(d.sub_category), '') <> ''
  ORDER BY p.id, d.updated_at DESC, d.created_at DESC
)
UPDATE mart_products p
SET subcategory_id = matches.subcategory_id
FROM matches
WHERE p.id = matches.id;

WITH fallback AS (
  SELECT DISTINCT ON (p.id) p.id, s.id AS subcategory_id
  FROM mart_products p
  JOIN mart_categories c ON c.id = p.category_id
  JOIN mart_subcategories s ON s.category_id = p.category_id
  WHERE p.subcategory_id IS NULL
    AND c.slug IN ('vegetables', 'fruits')
    AND (
      (c.slug = 'vegetables' AND s.slug = 'other-vegetables')
      OR (c.slug = 'fruits' AND s.slug = 'other-fruits')
    )
  ORDER BY p.id
)
UPDATE mart_products p
SET subcategory_id = fallback.subcategory_id
FROM fallback
WHERE p.id = fallback.id;
