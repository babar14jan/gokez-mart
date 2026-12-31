ALTER TABLE mart_stores ADD COLUMN IF NOT EXISTS pos_enabled BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_mart_stores_pos_enabled ON mart_stores(pos_enabled) WHERE pos_enabled = true;
