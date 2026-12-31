-- POS billing foundation (additive, backward compatible)

ALTER TABLE mart_orders
  ADD COLUMN IF NOT EXISTS order_source TEXT NOT NULL DEFAULT 'ONLINE',
  ADD COLUMN IF NOT EXISTS fulfilment_type TEXT NOT NULL DEFAULT 'DELIVERY',
  ADD COLUMN IF NOT EXISTS created_by_admin_id UUID REFERENCES mart_admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ADD COLUMN IF NOT EXISTS invoice_generated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS customer_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS customer_phone_snapshot TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mart_orders_order_source_check') THEN
    ALTER TABLE mart_orders ADD CONSTRAINT mart_orders_order_source_check CHECK (order_source IN ('ONLINE', 'HUB_POS'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mart_orders_fulfilment_type_check') THEN
    ALTER TABLE mart_orders ADD CONSTRAINT mart_orders_fulfilment_type_check CHECK (fulfilment_type IN ('PICKUP', 'DELIVERY'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mart_orders_invoice_number ON mart_orders(invoice_number) WHERE invoice_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mart_orders_source_created ON mart_orders(order_source, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mart_orders_fulfilment_created ON mart_orders(fulfilment_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mart_orders_created_by_admin ON mart_orders(created_by_admin_id, created_at DESC) WHERE created_by_admin_id IS NOT NULL;

UPDATE mart_orders
SET order_source = COALESCE(order_source, 'ONLINE'),
    fulfilment_type = COALESCE(fulfilment_type, 'DELIVERY'),
    customer_name_snapshot = COALESCE(customer_name_snapshot, guest_name),
    customer_phone_snapshot = COALESCE(customer_phone_snapshot, guest_phone)
WHERE order_source IS NULL OR fulfilment_type IS NULL OR customer_name_snapshot IS NULL OR customer_phone_snapshot IS NULL;

CREATE TABLE IF NOT EXISTS mart_order_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES mart_orders(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'card', 'cod', 'phonepay', 'other')),
  amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL CHECK (status IN ('PAID', 'PENDING', 'REFUNDED')),
  reference TEXT,
  recorded_by UUID REFERENCES mart_admins(id) ON DELETE SET NULL,
  notes TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mart_order_payments_order ON mart_order_payments(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mart_order_payments_status ON mart_order_payments(status, created_at DESC);

-- Backfill one payment row for existing orders that already have a collected/known payment.
INSERT INTO mart_order_payments (order_id, method, amount, status, reference, recorded_by, paid_at, created_at, updated_at)
SELECT o.id,
       CASE
         WHEN o.payment_method = 'cod' THEN 'cash'
         WHEN o.payment_method IN ('upi', 'phonepay', 'card', 'cash', 'other') THEN o.payment_method
         ELSE 'cash'
       END,
       o.total,
       'PAID',
       NULL,
       NULL,
       COALESCE(o.payment_collected_at, o.delivered_at, o.updated_at, o.created_at),
       COALESCE(o.payment_collected_at, o.created_at),
       NOW()
FROM mart_orders o
WHERE o.payment_collected_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM mart_order_payments p WHERE p.order_id = o.id);

INSERT INTO mart_order_payments (order_id, method, amount, status, reference, recorded_by, paid_at, created_at, updated_at)
SELECT o.id,
       CASE
         WHEN o.payment_method = 'cod' THEN 'cod'
         WHEN o.payment_method IN ('upi', 'phonepay', 'card', 'cash', 'other') THEN o.payment_method
         ELSE 'cod'
       END,
       o.total,
       'PENDING',
       NULL,
       NULL,
       NULL,
       o.created_at,
       NOW()
FROM mart_orders o
WHERE o.payment_collected_at IS NULL
  AND o.payment_method IS NOT NULL
  AND o.status NOT IN ('cancelled', 'failed_delivery', 'terminated')
  AND NOT EXISTS (SELECT 1 FROM mart_order_payments p WHERE p.order_id = o.id);

CREATE TABLE IF NOT EXISTS mart_pos_held_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES mart_stores(id) ON DELETE CASCADE,
  created_by UUID REFERENCES mart_admins(id) ON DELETE SET NULL,
  customer_name TEXT,
  customer_phone TEXT,
  fulfilment_type TEXT NOT NULL DEFAULT 'PICKUP' CHECK (fulfilment_type IN ('PICKUP', 'DELIVERY')),
  note TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mart_pos_held_bills_store ON mart_pos_held_bills(store_id, updated_at DESC);
