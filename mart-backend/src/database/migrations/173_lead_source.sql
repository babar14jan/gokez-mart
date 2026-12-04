-- Migration 173: stamp marketing source on customer leads
--
-- The distribution table groups leads by channel the same way sessions and
-- orders group by source. QR is already captured (172); this records the
-- channel-level source at OTP request time so "by channel" does not silently
-- drop every lead. Historical QR leads are backfilled as offline; everything
-- else stays NULL and rolls up as unattributed.

ALTER TABLE mart_customer_leads
  ADD COLUMN IF NOT EXISTS first_source TEXT,
  ADD COLUMN IF NOT EXISTS last_source TEXT;

-- QR leads have always been offline touchpoints; stamp both the acquisition and
-- the latest touch so they group the same way new QR leads will.
UPDATE mart_customer_leads
   SET first_source = COALESCE(first_source, 'offline'),
       last_source  = COALESCE(last_source, 'offline')
 WHERE first_qr_code_id IS NOT NULL
   AND (first_source IS NULL OR last_source IS NULL);

CREATE INDEX IF NOT EXISTS idx_mart_customer_leads_first_source
  ON mart_customer_leads(first_source)
  WHERE first_source IS NOT NULL;
