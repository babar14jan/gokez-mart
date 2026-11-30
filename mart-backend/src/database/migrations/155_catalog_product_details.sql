-- Reference metadata captured by the master-catalogue scraper.
-- Kept next to mart_products instead of overloading the store-facing columns:
-- the scraped title can be far longer than the storefront name limit, and the
-- reference prices/ratings must not be mistaken for a store's own pricing.
CREATE TABLE IF NOT EXISTS mart_catalog_product_details (
  product_id            UUID PRIMARY KEY REFERENCES mart_products(id) ON DELETE CASCADE,
  target_item           TEXT,
  tier                  TEXT,
  selected_brand        TEXT,
  product_name          TEXT,
  category              TEXT,
  sub_category          TEXT,
  variant               TEXT,
  mrp                   NUMERIC(12,2),
  selling_price         NUMERIC(12,2),
  discount_text         TEXT,
  discount_percent      NUMERIC(6,2),
  rating                NUMERIC(3,2),
  rating_count          INTEGER,
  showcase_description  TEXT,
  full_description      TEXT,
  disclaimer            TEXT,
  brand                 TEXT,
  sold_by               TEXT,
  country_of_origin     TEXT,
  manufacturer_name     TEXT,
  manufacturer_address  TEXT,
  article_id            TEXT,
  shelf_life            TEXT,
  veg_nonveg            TEXT,
  dimensions            TEXT,
  net_weight            TEXT,
  product_url           TEXT,
  image_count           INTEGER,
  main_image_filename   TEXT,
  image_filenames       TEXT,
  image_folder          TEXT,
  main_image_path       TEXT,
  all_image_paths       TEXT,
  image_download_status TEXT,
  scrape_status         TEXT,
  notes                 TEXT,
  raw_data              JSONB,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_details_article_id
  ON mart_catalog_product_details(article_id);
CREATE INDEX IF NOT EXISTS idx_catalog_details_product_url
  ON mart_catalog_product_details(product_url);
