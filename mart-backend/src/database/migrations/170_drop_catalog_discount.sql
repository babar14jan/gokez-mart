-- Discount is store-level operational data, not catalog master data.
ALTER TABLE mart_catalog_product_details
  DROP COLUMN IF EXISTS discount_text,
  DROP COLUMN IF EXISTS discount_percent;
