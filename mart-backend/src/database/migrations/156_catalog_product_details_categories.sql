ALTER TABLE mart_catalog_product_details
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS sub_category TEXT;

UPDATE mart_catalog_product_details d
SET category = c.name
FROM mart_products p
JOIN mart_categories c ON c.id = p.category_id
WHERE d.product_id = p.id
  AND d.category IS NULL;
