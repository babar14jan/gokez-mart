CREATE TEMP TABLE mart_canonical_category_map (
  old_id UUID PRIMARY KEY,
  keeper_id UUID NOT NULL,
  canonical_name TEXT NOT NULL,
  canonical_slug TEXT NOT NULL,
  canonical_prefix TEXT NOT NULL,
  sort_order INTEGER NOT NULL
) ON COMMIT DROP;

CREATE TEMP TABLE mart_category_duplicate_map (
  old_id UUID PRIMARY KEY,
  keeper_id UUID NOT NULL
) ON COMMIT DROP;

WITH candidates AS (
  SELECT c.id, c.created_at, c.slug, c.name, v.*
  FROM mart_categories c
  JOIN (VALUES
    (ARRAY['dairy', 'dairy-eggs', 'dairy-bread-eggs'], ARRAY['dairy & paneer', 'dairy & eggs', 'dairy, bread & eggs'], 'Dairy, Bread & Eggs', 'dairy-bread-eggs', 'DAI', 2),
    (ARRAY['essentials', 'daily-essentials', 'grocery', 'grocery-staples'], ARRAY['daily essentials', 'grocery & staples', 'grocery'], 'Grocery', 'grocery', 'GRO', 5),
    (ARRAY['vegetables', 'fresh-vegetables', 'fruits-vegetables'], ARRAY['vegetables', 'fresh vegetables', 'fruits & vegetables'], 'Vegetables', 'vegetables', 'VEG', 1),
    (ARRAY['fruits', 'fresh-fruits', 'fresh-fruit'], ARRAY['fruits', 'fresh fruits', 'fresh fruit'], 'Fruits', 'fruits', 'FRT', 2),
    (ARRAY['spices', 'spices-seasonings', 'spices-masalas'], ARRAY['spices & seasonings', 'spices & masalas'], 'Spices & Masalas', 'spices', 'SPI', 4),
    (ARRAY['snacks-beverages'], ARRAY['snacks & beverages'], 'Snacks & Beverages', 'snacks-beverages', 'SNK', 6)
  ) AS v(legacy_slugs, legacy_names, canonical_name, canonical_slug, canonical_prefix, sort_order)
    ON c.slug = ANY(v.legacy_slugs)
    OR lower(c.name) = ANY(v.legacy_names)
    OR c.slug = v.canonical_slug
    OR lower(c.name) = lower(v.canonical_name)
), ranked AS (
  SELECT id, created_at, canonical_name, canonical_slug, canonical_prefix, sort_order,
         ROW_NUMBER() OVER (
           PARTITION BY canonical_slug
           ORDER BY (slug = canonical_slug) DESC, (lower(name) = lower(canonical_name)) DESC, created_at ASC, id ASC
         ) AS rn
  FROM candidates
)
INSERT INTO mart_canonical_category_map (old_id, keeper_id, canonical_name, canonical_slug, canonical_prefix, sort_order)
SELECT c.id, k.id, k.canonical_name, k.canonical_slug, k.canonical_prefix, k.sort_order
FROM candidates c
JOIN ranked k ON k.canonical_slug = c.canonical_slug AND k.rn = 1;

WITH ranked AS (
  SELECT id, name, created_at,
         ROW_NUMBER() OVER (
           PARTITION BY lower(name)
           ORDER BY (id IN (SELECT keeper_id FROM mart_canonical_category_map)) DESC, created_at ASC, id ASC
         ) AS rn
  FROM mart_categories
)
INSERT INTO mart_category_duplicate_map (old_id, keeper_id)
SELECT duplicate.id, keeper.id
FROM ranked duplicate
JOIN ranked keeper ON lower(keeper.name) = lower(duplicate.name) AND keeper.rn = 1
WHERE duplicate.rn > 1
ON CONFLICT (old_id) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'mart_categories'::regclass
      AND tgname = 'mart_prevent_used_category_prefix_change_before_update'
      AND NOT tgisinternal
  ) THEN
    ALTER TABLE mart_categories DISABLE TRIGGER mart_prevent_used_category_prefix_change_before_update;
  END IF;
END $$;

DO $$
DECLARE
  category_record RECORD;
  base_code TEXT;
  candidate_code TEXT;
  suffix_index INTEGER;
BEGIN
  FOR category_record IN
    SELECT c.id
    FROM mart_categories c
    WHERE c.product_prefix IN (SELECT canonical_prefix FROM mart_canonical_category_map)
      AND c.id NOT IN (SELECT keeper_id FROM mart_canonical_category_map)
  LOOP
    base_code := 'X' || translate(upper(substring(md5(category_record.id::text) from 1 for 4)), '0123456789', 'JKLMNOPQR');
    candidate_code := base_code;
    suffix_index := 1;
    WHILE EXISTS (
      SELECT 1
      FROM mart_categories
      WHERE id <> category_record.id
        AND UPPER(product_prefix) = candidate_code
    ) LOOP
      IF suffix_index > 26 THEN
        RAISE EXCEPTION 'Unable to allocate a unique replacement category prefix';
      END IF;
      candidate_code := LEFT(base_code, 5) || CHR(64 + suffix_index);
      suffix_index := suffix_index + 1;
    END LOOP;
    UPDATE mart_categories
    SET product_prefix = candidate_code
    WHERE id = category_record.id;
  END LOOP;
END $$;

UPDATE mart_products p
SET category_id = COALESCE(m.keeper_id, d.keeper_id, p.category_id)
FROM mart_canonical_category_map m
FULL JOIN mart_category_duplicate_map d ON false
WHERE p.category_id = m.old_id OR p.category_id = d.old_id;

DELETE FROM mart_campaign_categories cc
WHERE EXISTS (
  SELECT 1 FROM mart_category_duplicate_map d
  WHERE d.old_id = cc.category_id AND d.old_id <> d.keeper_id
    AND EXISTS (
      SELECT 1 FROM mart_campaign_categories keeper
      WHERE keeper.campaign_id = cc.campaign_id AND keeper.category_id = d.keeper_id
    )
);

UPDATE mart_campaign_categories cc
SET category_id = COALESCE(m.keeper_id, d.keeper_id, cc.category_id)
FROM mart_canonical_category_map m
FULL JOIN mart_category_duplicate_map d ON false
WHERE cc.category_id = m.old_id OR cc.category_id = d.old_id;

DELETE FROM mart_categories c
WHERE c.id IN (
  SELECT old_id FROM mart_canonical_category_map WHERE old_id <> keeper_id
  UNION
  SELECT old_id FROM mart_category_duplicate_map WHERE old_id <> keeper_id
);

UPDATE mart_categories c
SET name = m.canonical_name,
    slug = m.canonical_slug,
    product_prefix = m.canonical_prefix,
    sort_order = m.sort_order,
    updated_at = NOW()
FROM mart_canonical_category_map m
WHERE c.id = m.keeper_id AND c.id = m.old_id;

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Vegetables', 'vegetables', '🥬', 1, 'VEG'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE slug = 'vegetables' OR lower(name) = 'vegetables' OR product_prefix = 'VEG'
);

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Fruits', 'fruits', '🍎', 2, 'FRT'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE slug = 'fruits' OR lower(name) = 'fruits' OR product_prefix = 'FRT'
);

UPDATE mart_catalog_product_details d
SET category = CASE
  WHEN lower(coalesce(d.category, '')) IN ('dairy & paneer', 'dairy & eggs') THEN 'Dairy, Bread & Eggs'
  WHEN lower(coalesce(d.category, '')) IN ('daily essentials', 'grocery & staples') THEN 'Grocery'
  WHEN lower(coalesce(d.category, '')) = 'spices & seasonings' THEN 'Spices & Masalas'
  WHEN lower(coalesce(d.category, '')) IN ('vegetables', 'fresh vegetables') THEN 'Vegetables'
  WHEN lower(coalesce(d.category, '')) IN ('fruits', 'fresh fruits', 'fresh fruit') THEN 'Fruits'
  WHEN lower(coalesce(d.category, '')) = 'fruits & vegetables' THEN CASE
    WHEN lower(coalesce(d.product_name, '')) ~ '(apple|banana|mango|orange|grape|lemon|lime|papaya|pineapple|melon|guava|pear|peach|cherry|strawberry|pomegranate|kiwi|coconut|dates|fig|sapota|chikoo|jackfruit|fruit)' THEN 'Fruits'
    ELSE 'Vegetables' END
  ELSE d.category END,
    sub_category = CASE
  WHEN lower(coalesce(d.sub_category, '')) IN ('vegetables', 'fresh vegetables') THEN 'Other Vegetables'
  WHEN lower(coalesce(d.sub_category, '')) IN ('fruits', 'fresh fruits', 'fresh fruit') THEN 'Other Fruits'
  WHEN lower(coalesce(d.sub_category, '')) = 'fruits & vegetables' THEN CASE
    WHEN lower(coalesce(d.product_name, '')) ~ '(apple|banana|mango|orange|grape|lemon|lime|papaya|pineapple|melon|guava|pear|peach|cherry|strawberry|pomegranate|kiwi|coconut|dates|fig|sapota|chikoo|jackfruit|fruit)' THEN 'Other Fruits'
    ELSE 'Other Vegetables' END
  ELSE d.sub_category END,
    updated_at = NOW();

UPDATE mart_home_sections
SET config = replace(replace(replace(replace(replace(
  config::text,
  '"essentials"', '"grocery"'),
  '"fruits-vegetables"', '"vegetables"'),
  '"dairy"', '"dairy-bread-eggs"'),
  '"dairy-eggs"', '"dairy-bread-eggs"'),
  '"spices-seasonings"', '"spices"')::jsonb,
    updated_at = NOW()
WHERE config::text ~ '"(essentials|fruits-vegetables|dairy|dairy-eggs|spices-seasonings)"';

-- Preserve existing issued product codes. Only fill missing codes.
CREATE SEQUENCE IF NOT EXISTS mart_product_uncategorized_code_seq START WITH 1;

WITH missing_products AS (
  SELECT p.id,
         COALESCE(c.product_prefix, 'GM') AS product_prefix,
         ROW_NUMBER() OVER (
           PARTITION BY COALESCE(c.product_prefix, 'GM')
           ORDER BY p.created_at ASC, p.id ASC
         )::INTEGER AS sequence_number
  FROM mart_products p
  LEFT JOIN mart_categories c ON c.id = p.category_id
  WHERE COALESCE(BTRIM(p.product_code), '') = ''
), max_existing AS (
  SELECT split_part(product_code, '-', 1) AS prefix,
         MAX((regexp_match(product_code, '^[A-Z]{2,6}-([0-9]{4,})$'))[1]::BIGINT) AS max_seq
  FROM mart_products
  WHERE product_code ~ '^[A-Z]{2,6}-[0-9]{4,}$'
  GROUP BY split_part(product_code, '-', 1)
)
UPDATE mart_products p
SET product_code = CASE
  WHEN m.product_prefix = 'GM'
    THEN 'GM-' || lpad(nextval('mart_product_uncategorized_code_seq')::TEXT, 4, '0')
  ELSE m.product_prefix || '-' || lpad((COALESCE(e.max_seq, 0) + m.sequence_number)::TEXT, 4, '0')
END
FROM missing_products m
LEFT JOIN max_existing e ON e.prefix = m.product_prefix
WHERE p.id = m.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_products_product_code ON mart_products(product_code);

UPDATE mart_categories c
SET product_code_sequence = (
  SELECT count(*)::integer FROM mart_products p WHERE p.category_id = c.id
)
WHERE c.id IN (SELECT keeper_id FROM mart_canonical_category_map);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'mart_categories'::regclass
      AND tgname = 'mart_prevent_used_category_prefix_change_before_update'
      AND NOT tgisinternal
  ) THEN
    ALTER TABLE mart_categories ENABLE TRIGGER mart_prevent_used_category_prefix_change_before_update;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_categories_name_lower ON mart_categories (lower(name));
