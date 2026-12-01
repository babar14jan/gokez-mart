-- Repair drift: some local databases recorded 166_product_code_scheme_and_food_type.sql
-- as applied while mart_catalog_product_details.food_type was absent. Catalog reads
-- and writes include this column, so restore it idempotently.
ALTER TABLE mart_catalog_product_details
  ADD COLUMN IF NOT EXISTS food_type TEXT;
