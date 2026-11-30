CREATE TABLE IF NOT EXISTS mart_catalog_import_results (
  idempotency_key TEXT PRIMARY KEY,
  admin_id UUID REFERENCES mart_admins(id) ON DELETE SET NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
