-- Migrate legacy mart_offline_sales (temporary counter ledger) into POS orders.
-- Idempotent: uses offline sale id as order id and ON CONFLICT DO NOTHING.

DO $$
BEGIN
  IF to_regclass('public.mart_offline_sales') IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO mart_orders (
    id, order_number, store_id, customer_id, guest_name, guest_phone, guest_address,
    subtotal, delivery_charge, discount_amount, total, payment_method, payment_collected_at,
    status, notes, delivery_preference, delivery_note, idempotency_key, fulfilled_by,
    order_source, fulfilment_type, created_by_admin_id, invoice_number, invoice_generated_at,
    customer_name_snapshot, customer_phone_snapshot, created_at, updated_at, delivered_at
  )
  SELECT
    s.id,
    'POSM' || UPPER(SUBSTR(REPLACE(s.id::text,'-',''),1,12)),
    s.store_id,
    NULL,
    'Guest',
    '0000000000',
    'Counter pickup',
    s.total::numeric(10,2),
    0,
    0,
    s.total::numeric(10,2),
    CASE WHEN s.payment_method = 'upi' THEN 'upi' ELSE 'cod' END,
    s.created_at,
    'delivered',
    CASE WHEN s.notes IS NULL OR BTRIM(s.notes) = '' THEN 'Migrated from legacy offline sales' ELSE '[Migrated offline sale] ' || s.notes END,
    'within_15',
    'Counter pickup',
    'legacy-offline-sale:' || s.id::text,
    NULL,
    'HUB_POS',
    'PICKUP',
    s.recorded_by,
    'INVM' || TO_CHAR(s.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' || UPPER(SUBSTR(REPLACE(s.id::text,'-',''),1,6)),
    s.created_at,
    'Guest',
    NULL,
    s.created_at,
    COALESCE(s.updated_at, s.created_at),
    s.created_at
  FROM mart_offline_sales s
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO mart_order_items (
    id, order_id, store_id, product_id, product_name, unit, price, quantity, total, created_at
  )
  SELECT
    gen_random_uuid(),
    s.id,
    s.store_id,
    s.product_id,
    s.product_name,
    s.unit,
    s.unit_price::numeric(10,2),
    s.quantity,
    s.total::numeric(10,2),
    s.created_at
  FROM mart_offline_sales s
  WHERE NOT EXISTS (SELECT 1 FROM mart_order_items oi WHERE oi.order_id = s.id);

  INSERT INTO mart_order_store_fulfilments (order_id, store_id, status, delivered_at)
  SELECT s.id, s.store_id, 'delivered', s.created_at
  FROM mart_offline_sales s
  ON CONFLICT (order_id, store_id) DO NOTHING;

  INSERT INTO mart_order_payments (order_id, method, amount, status, reference, recorded_by, paid_at, created_at, updated_at)
  SELECT
    s.id,
    CASE WHEN s.payment_method = 'upi' THEN 'upi' ELSE 'cash' END,
    s.total::numeric(10,2),
    'PAID',
    'legacy-offline-sale:' || s.id::text,
    s.recorded_by,
    s.created_at,
    s.created_at,
    COALESCE(s.updated_at, s.created_at)
  FROM mart_offline_sales s
  WHERE NOT EXISTS (SELECT 1 FROM mart_order_payments p WHERE p.order_id = s.id);

END $$;
