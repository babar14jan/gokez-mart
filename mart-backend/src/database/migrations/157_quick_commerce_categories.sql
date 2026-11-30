UPDATE mart_categories
SET name = 'Dairy, Bread & Eggs', updated_at = NOW()
WHERE slug IN ('dairy', 'dairy-eggs')
   OR name IN ('Dairy & Paneer', 'Dairy & Eggs');

UPDATE mart_categories
SET name = 'Grocery', updated_at = NOW()
WHERE slug = 'essentials'
   OR name = 'Daily Essentials';

UPDATE mart_categories
SET name = 'Fruits & Vegetables', updated_at = NOW()
WHERE slug IN ('vegetables', 'fresh-vegetables')
   OR name IN ('Vegetables', 'Fresh Vegetables');

UPDATE mart_categories
SET name = 'Spices & Masalas', updated_at = NOW()
WHERE slug = 'spices'
   OR name = 'Spices & Seasonings';

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Dairy, Bread & Eggs', 'dairy-bread-eggs', '🧀', 2, 'DAI'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE name = 'Dairy, Bread & Eggs' OR product_prefix = 'DAI'
);

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Grocery', 'grocery', '🛒', 5, 'GRO'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE name = 'Grocery' OR product_prefix = 'GRO'
);

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Snacks & Beverages', 'snacks-beverages', '🥤', 6, 'SNK'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE name = 'Snacks & Beverages' OR product_prefix = 'SNK'
);

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Fruits & Vegetables', 'fruits-vegetables', '🥦', 1, 'FRT'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE name = 'Fruits & Vegetables' OR product_prefix = 'FRT'
);

INSERT INTO mart_categories (name, slug, icon, sort_order, product_prefix)
SELECT 'Spices & Masalas', 'spices', '🌶️', 4, 'SPI'
WHERE NOT EXISTS (
  SELECT 1 FROM mart_categories
  WHERE name = 'Spices & Masalas' OR product_prefix = 'SPI'
);
