CREATE TABLE IF NOT EXISTS mart_product_code_allocations (
  scope_key TEXT PRIMARY KEY,
  last_sequence BIGINT NOT NULL DEFAULT 0
);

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
    UPPER(REGEXP_REPLACE(COALESCE((SELECT category_code FROM mart_categories WHERE id = p_category_id), ''), '[^A-Za-z]', '', 'g')),
    UPPER(REGEXP_REPLACE(COALESCE((SELECT subcategory_code FROM mart_subcategories WHERE id = p_subcategory_id), ''), '[^A-Za-z]', '', 'g'))
  INTO category_code_value, subcategory_code_value;

  IF category_code_value IS NULL OR category_code_value !~ '^[A-Z]{2,6}$' THEN
    category_code_value := 'GEN';
  END IF;

  IF subcategory_code_value IS NULL OR subcategory_code_value !~ '^[A-Z]{2,6}$' THEN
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

ALTER TABLE mart_products
  DROP CONSTRAINT IF EXISTS mart_products_product_code_format;

ALTER TABLE mart_products
  ADD CONSTRAINT mart_products_product_code_format
  CHECK (
    product_code IS NULL
    OR product_code ~ '^[A-Z]{2,6}-[0-9]{4,}$'
    OR product_code ~ '^GM-[A-Z]{2,6}-[A-Z]{2,6}-[0-9]{6,}$'
  );

UPDATE mart_products p
SET product_code = mart_allocate_product_code(p.category_id, p.subcategory_id)
WHERE p.is_catalog = true
  AND p.is_bundle = false
  AND COALESCE(BTRIM(p.product_code), '') = '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mart_products_catalog_product_code_required'
  ) THEN
    ALTER TABLE mart_products
      ADD CONSTRAINT mart_products_catalog_product_code_required
      CHECK (
        NOT (COALESCE(is_catalog, false) = true AND COALESCE(is_bundle, false) = false)
        OR COALESCE(BTRIM(product_code), '') <> ''
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION mart_assign_product_code()
RETURNS TRIGGER AS $$
DECLARE
  category_prefix TEXT;
  next_sequence INTEGER;
BEGIN
  IF COALESCE(NEW.is_catalog, false) = true AND COALESCE(NEW.is_bundle, false) = false THEN
    IF COALESCE(BTRIM(NEW.product_code), '') <> '' THEN
      RETURN NEW;
    END IF;
    NEW.product_code := mart_allocate_product_code(NEW.category_id, NEW.subcategory_id);
    RETURN NEW;
  END IF;

  IF COALESCE(BTRIM(NEW.product_code), '') <> '' THEN
    RETURN NEW;
  END IF;

  IF NEW.category_id IS NOT NULL THEN
    UPDATE mart_categories
    SET product_code_sequence = product_code_sequence + 1
    WHERE id = NEW.category_id
    RETURNING product_prefix, product_code_sequence INTO category_prefix, next_sequence;
  END IF;

  IF category_prefix IS NOT NULL THEN
    NEW.product_code := category_prefix || '-' || LPAD(next_sequence::TEXT, 4, '0');
  ELSE
    NEW.product_code := 'GM-' || LPAD(nextval('mart_product_uncategorized_code_seq')::TEXT, 4, '0');
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS mart_assign_product_code_before_insert ON mart_products;
CREATE TRIGGER mart_assign_product_code_before_insert
  BEFORE INSERT ON mart_products
  FOR EACH ROW EXECUTE FUNCTION mart_assign_product_code();

CREATE OR REPLACE FUNCTION mart_prevent_product_code_change()
RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(BTRIM(OLD.product_code), '') <> ''
     AND NEW.product_code IS DISTINCT FROM OLD.product_code
     AND pg_trigger_depth() = 1
     AND COALESCE(current_setting('mart.allow_product_code_change', true), 'off') <> 'on'
  THEN
    RAISE EXCEPTION 'Cannot change an existing product code';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS mart_prevent_product_code_change_before_update ON mart_products;
CREATE TRIGGER mart_prevent_product_code_change_before_update
  BEFORE UPDATE OF product_code ON mart_products
  FOR EACH ROW EXECUTE FUNCTION mart_prevent_product_code_change();
