-- Selling price is decided by Gokez operations at the store-product level.
-- Master catalogue imports keep MRP only; reference selling price is no longer stored.
ALTER TABLE mart_catalog_product_details
  DROP COLUMN IF EXISTS selling_price,
  DROP COLUMN IF EXISTS reference_selling_price;
