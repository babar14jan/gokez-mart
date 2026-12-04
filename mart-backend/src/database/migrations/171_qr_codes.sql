-- Migration 171: QR source registry and scan log
--
-- QR codes used to be opaque strings on a printed flyer. This makes them
-- first-class sources with an owner, a destination and a lifecycle, while the
-- existing funnel/order attribution columns keep working unchanged because the
-- QR code string is still what is written to qr_code_id.

CREATE TABLE IF NOT EXISTS mart_qr_codes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code          TEXT NOT NULL UNIQUE
                CHECK (LENGTH(code) BETWEEN 3 AND 120),
  label         TEXT NOT NULL,
  qr_type       TEXT NOT NULL DEFAULT 'general'
                CHECK (qr_type IN ('campaign', 'store', 'event', 'general', 'custom')),
  campaign_id   UUID REFERENCES mart_campaigns(id) ON DELETE SET NULL,
  store_id      UUID REFERENCES mart_stores(id) ON DELETE SET NULL,
  zone_id       UUID REFERENCES mart_zones(id) ON DELETE SET NULL,
  landing_path  TEXT NOT NULL DEFAULT '/',
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'paused', 'archived')),
  expires_at    TIMESTAMPTZ,
  created_by    UUID REFERENCES mart_admins(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mart_qr_codes_status
  ON mart_qr_codes(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mart_qr_codes_created
  ON mart_qr_codes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mart_qr_codes_campaign
  ON mart_qr_codes(campaign_id)
  WHERE campaign_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mart_qr_codes_store
  ON mart_qr_codes(store_id)
  WHERE store_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS mart_qr_scans (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_code_id  UUID REFERENCES mart_qr_codes(id) ON DELETE CASCADE,
  code        TEXT NOT NULL,
  scanned_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  session_id  TEXT,
  user_agent  TEXT,
  referrer    TEXT,
  ip_hash     TEXT
);

CREATE INDEX IF NOT EXISTS idx_mart_qr_scans_code_time
  ON mart_qr_scans(code, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_mart_qr_scans_qr_time
  ON mart_qr_scans(qr_code_id, scanned_at DESC)
  WHERE qr_code_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mart_funnel_sessions_qr_seen
  ON mart_funnel_sessions(qr_code_id, first_seen_at DESC)
  WHERE qr_code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mart_orders_qr_created
  ON mart_orders(attribution_qr_code_id, created_at DESC)
  WHERE attribution_qr_code_id IS NOT NULL;

-- Existing printed QR codes are already in the funnel/order attribution
-- columns. Register their distinct codes so their history appears in the new
-- dashboard instead of looking like unregistered traffic.
INSERT INTO mart_qr_codes (code, label, qr_type, status)
SELECT code, 'Legacy QR · ' || code, 'custom', 'active'
FROM (
  SELECT DISTINCT NULLIF(TRIM(qr_code_id), '') AS code
  FROM mart_funnel_sessions
  WHERE qr_code_id IS NOT NULL
  UNION
  SELECT DISTINCT NULLIF(TRIM(attribution_qr_code_id), '') AS code
  FROM mart_orders
  WHERE attribution_qr_code_id IS NOT NULL
  UNION
  SELECT DISTINCT first_qr_code_id AS code
  FROM mart_visitor_attribution
  WHERE first_qr_code_id IS NOT NULL
  UNION
  SELECT DISTINCT last_qr_code_id AS code
  FROM mart_visitor_attribution
  WHERE last_qr_code_id IS NOT NULL
) legacy
WHERE code IS NOT NULL
  AND LENGTH(code) BETWEEN 3 AND 120
ON CONFLICT (code) DO NOTHING;
