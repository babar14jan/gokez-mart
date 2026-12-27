ALTER TABLE mart_store_products
  ADD COLUMN IF NOT EXISTS is_on_demand BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE mart_store_products
  ADD COLUMN IF NOT EXISTS deliver_in_amount INTEGER;

ALTER TABLE mart_store_products
  ADD COLUMN IF NOT EXISTS deliver_in_unit TEXT;

DO $$
BEGIN
  ALTER TABLE mart_store_products
    ADD CONSTRAINT mart_store_products_deliver_in_unit_check
    CHECK (deliver_in_unit IS NULL OR deliver_in_unit IN ('hours', 'days'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE mart_store_products
    ADD CONSTRAINT mart_store_products_on_demand_fields_check
    CHECK (
      (is_on_demand = false AND deliver_in_amount IS NULL AND deliver_in_unit IS NULL)
      OR
      (is_on_demand = true AND deliver_in_amount BETWEEN 1 AND 365 AND deliver_in_unit IN ('hours', 'days'))
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS mart_store_products_store_is_on_demand_idx
  ON mart_store_products (store_id, is_on_demand);

ALTER TABLE mart_home_sections
  DROP CONSTRAINT IF EXISTS mart_home_sections_kind_check;

ALTER TABLE mart_home_sections
  ADD CONSTRAINT mart_home_sections_kind_check
  CHECK (kind IN ('manual','category','combo','deals','below_30','bestsellers','new_arrivals','buy_again','banner','referral_banner','promo_banner','category_tiles','fresh','on_demand'));
