-- Catalog master data keeps product attributes only. Scraper process metadata,
-- source URLs, ratings, duplicate image paths and raw workbook rows live in the
-- source-mapping/audit tables or not at all.
ALTER TABLE mart_catalog_product_details
  DROP COLUMN IF EXISTS source_name,
  DROP COLUMN IF EXISTS rating,
  DROP COLUMN IF EXISTS rating_count,
  DROP COLUMN IF EXISTS product_url,
  DROP COLUMN IF EXISTS image_count,
  DROP COLUMN IF EXISTS main_image_filename,
  DROP COLUMN IF EXISTS image_filenames,
  DROP COLUMN IF EXISTS image_folder,
  DROP COLUMN IF EXISTS main_image_path,
  DROP COLUMN IF EXISTS all_image_paths,
  DROP COLUMN IF EXISTS image_download_status,
  DROP COLUMN IF EXISTS scrape_status,
  DROP COLUMN IF EXISTS raw_data,
  DROP COLUMN IF EXISTS main_image_url,
  DROP COLUMN IF EXISTS gallery_image_urls;
