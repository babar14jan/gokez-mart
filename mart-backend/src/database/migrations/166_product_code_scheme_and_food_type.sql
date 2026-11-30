-- Product code scheme: GM-{CAT3-5}-{SUB2-4}-{000001}; default subcategory GEN.
-- Add food_type for veg/non-veg/egg tagging.

ALTER TABLE mart_categories
  ADD COLUMN IF NOT EXISTS food_type_default TEXT;

ALTER TABLE mart_products
  ADD COLUMN IF NOT EXISTS food_type TEXT;

ALTER TABLE mart_catalog_product_details
  ADD COLUMN IF NOT EXISTS food_type TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mart_products_food_type_check'
  ) THEN
    ALTER TABLE mart_products
      ADD CONSTRAINT mart_products_food_type_check
      CHECK (food_type IS NULL OR food_type IN ('veg', 'non_veg', 'egg', 'na'));
  END IF;
END $$;

-- Normalize existing catalog details veg_nonveg into mart_products.food_type where missing.
UPDATE mart_products p
SET food_type = CASE
  WHEN LOWER(REGEXP_REPLACE(COALESCE(d.veg_nonveg, ''), '[^a-z]', '', 'g')) IN ('veg', 'vegetarian') THEN 'veg'
  WHEN LOWER(REGEXP_REPLACE(COALESCE(d.veg_nonveg, ''), '[^a-z]', '', 'g')) IN ('nonveg', 'nonvegetarian') THEN 'non_veg'
  WHEN LOWER(REGEXP_REPLACE(COALESCE(d.veg_nonveg, ''), '[^a-z]', '', 'g')) = 'egg' THEN 'egg'
  ELSE NULL
END
FROM mart_catalog_product_details d
WHERE d.product_id = p.id
  AND p.food_type IS NULL
  AND COALESCE(BTRIM(d.veg_nonveg), '') <> '';

-- Ensure every category has a default GEN subcategory.
INSERT INTO mart_subcategories (id, category_id, subcategory_code, name, slug, is_active, is_visible, display_order)
SELECT gen_random_uuid(), c.id, 'GEN', 'General', 'general', true, false, 9999
FROM mart_categories c
WHERE NOT EXISTS (
  SELECT 1 FROM mart_subcategories s
  WHERE s.category_id = c.id AND UPPER(s.subcategory_code) = 'GEN'
)
ON CONFLICT DO NOTHING;

-- Update product code allocator to recommended scheme.
CREATE OR REPLACE FUNCTION mart_allocate_product_code(
  p_category_id UUID,
  p_subcategory_id UUID
) RETURNS TEXT AS $$
DECLARE
  category_code_value TEXT;
  subcategory_code_value TEXT;
  scope_key_value TEXT;
  next_sequence BIGINT;
BEGIN
  SELECT
    UPPER(REGEXP_REPLACE(COALESCE((SELECT COALESCE(category_code, product_prefix) FROM mart_categories WHERE id = p_category_id), ''), '[^A-Za-z]', '', 'g')),
    UPPER(REGEXP_REPLACE(COALESCE((SELECT subcategory_code FROM mart_subcategories WHERE id = p_subcategory_id), ''), '[^A-Za-z]', '', 'g'))
  INTO category_code_value, subcategory_code_value;

  IF category_code_value IS NULL OR category_code_value !~ '^[A-Z]{3,5}$' THEN
    category_code_value := 'GEN';
  END IF;

  IF subcategory_code_value IS NULL OR subcategory_code_value !~ '^[A-Z]{2,4}$' THEN
    subcategory_code_value := 'GEN';
  END IF;

  scope_key_value := category_code_value || '|' || subcategory_code_value;

  INSERT INTO mart_product_code_allocations (scope_key, last_sequence)
  VALUES (scope_key_value, 0)
  ON CONFLICT (scope_key) DO NOTHING;

  UPDATE mart_product_code_allocations
  SET last_sequence = last_sequence + 1
  WHERE scope_key = scope_key_value
  RETURNING last_sequence INTO next_sequence;

  RETURN 'GM-' || category_code_value || '-' || subcategory_code_value || '-' || LPAD(next_sequence::TEXT, 6, '0');
END;
$$ LANGUAGE plpgsql;

ALTER TABLE mart_products DROP CONSTRAINT IF EXISTS mart_products_product_code_format;
ALTER TABLE mart_products
  ADD CONSTRAINT mart_products_product_code_format
  CHECK (
    product_code IS NULL
    OR product_code ~ '^[A-Z]{2,6}-[0-9]{4,}$'
    OR product_code ~ '^GM-[A-Z]{2,6}-[A-Z]{2,6}-[0-9]{6,}$'
    OR product_code ~ '^GM-[A-Z]{3,5}-[A-Z]{2,4}-[0-9]{6,}$'
  );
