ALTER TABLE mart_categories
  ADD COLUMN IF NOT EXISTS category_code TEXT,
  ADD COLUMN IF NOT EXISTS is_visible BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS display_order INTEGER;

DO $$
DECLARE
  category_record RECORD;
  base_code TEXT;
  candidate_code TEXT;
  suffix_index INTEGER;
BEGIN
  FOR category_record IN
    SELECT id, product_prefix, slug, created_at
    FROM mart_categories
    WHERE COALESCE(BTRIM(category_code), '') = ''
    ORDER BY created_at ASC, id ASC
  LOOP
    base_code := UPPER(REGEXP_REPLACE(
      COALESCE(NULLIF(BTRIM(category_record.product_prefix), ''), NULLIF(BTRIM(category_record.slug), ''), ''),
      '[^A-Za-z]',
      '',
      'g'
    ));

    IF LENGTH(base_code) > 6 THEN
      base_code := LEFT(base_code, 6);
    END IF;

    IF LENGTH(base_code) < 2 THEN
      base_code := 'CAT';
    END IF;

    candidate_code := base_code;
    suffix_index := 1;

    WHILE EXISTS (
      SELECT 1 FROM mart_categories
      WHERE id <> category_record.id
        AND UPPER(BTRIM(category_code)) = candidate_code
    ) LOOP
      IF suffix_index <= 26 THEN
        candidate_code := LEFT(base_code, 5) || CHR(64 + suffix_index);
      ELSIF suffix_index <= 676 THEN
        candidate_code := LEFT(base_code, 4)
          || CHR(64 + ((suffix_index - 1) / 26))
          || CHR(65 + ((suffix_index - 1) % 26));
      ELSE
        RAISE EXCEPTION 'Unable to allocate a unique category code';
      END IF;
      suffix_index := suffix_index + 1;
    END LOOP;

    UPDATE mart_categories
    SET category_code = candidate_code
    WHERE id = category_record.id;
  END LOOP;
END $$;

UPDATE mart_categories
SET display_order = sort_order
WHERE display_order IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mart_categories_category_code_format'
  ) THEN
    ALTER TABLE mart_categories
      ADD CONSTRAINT mart_categories_category_code_format
      CHECK (category_code IS NULL OR category_code ~ '^[A-Z]{2,6}$');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mart_categories_category_code_upper
  ON mart_categories (UPPER(category_code))
  WHERE category_code IS NOT NULL;
