-- POS home-delivery: optional expected ETA fields (additive, safe to re-run).
ALTER TABLE mart_orders ADD COLUMN IF NOT EXISTS expected_delivery_days INTEGER;
ALTER TABLE mart_orders ADD COLUMN IF NOT EXISTS expected_delivery_hours INTEGER;
ALTER TABLE mart_orders ADD COLUMN IF NOT EXISTS expected_delivery_at TIMESTAMPTZ;

ALTER TABLE mart_orders DROP CONSTRAINT IF EXISTS mart_orders_expected_delivery_days_check;
ALTER TABLE mart_orders ADD CONSTRAINT mart_orders_expected_delivery_days_check
  CHECK (expected_delivery_days IS NULL OR (expected_delivery_days >= 0 AND expected_delivery_days <= 365));

ALTER TABLE mart_orders DROP CONSTRAINT IF EXISTS mart_orders_expected_delivery_hours_check;
ALTER TABLE mart_orders ADD CONSTRAINT mart_orders_expected_delivery_hours_check
  CHECK (expected_delivery_hours IS NULL OR (expected_delivery_hours >= 0 AND expected_delivery_hours <= 23));
