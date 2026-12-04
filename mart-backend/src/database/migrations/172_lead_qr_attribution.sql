-- Migration 172: attribute customer leads to QR sources
--
-- The Leads list used to know only the phone number. When a shopper scans a
-- printed QR and then requests an OTP, that lead is now tied back to the QR
-- source that brought them in, so the QR Sources panel and the Leads tab can
-- report which flyers actually produce signups. first_* is the acquisition
-- touch and survives later scans; last_* tracks the most recent QR seen.

ALTER TABLE mart_customer_leads
  ADD COLUMN IF NOT EXISTS first_qr_code_id TEXT,
  ADD COLUMN IF NOT EXISTS last_qr_code_id TEXT;

CREATE INDEX IF NOT EXISTS idx_mart_customer_leads_first_qr
  ON mart_customer_leads(first_qr_code_id)
  WHERE first_qr_code_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mart_customer_leads_last_qr
  ON mart_customer_leads(last_qr_code_id)
  WHERE last_qr_code_id IS NOT NULL;
