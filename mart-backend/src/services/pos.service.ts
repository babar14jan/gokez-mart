import { randomUUID } from 'crypto';
import { badRequest, forbidden, notFound } from '../utils/apiError';
import { query, transaction } from '../database/db';
import { SettingsService } from './settings.service';
import { InventoryService } from './inventory.service';
import { isOnDemandProduct } from './product.service';
import { parseSellingUnit } from '../utils/unitConversion';
import { isValidCustomerPhone, normalizeCustomerPhone } from '../utils/customerPhone';

type FulfilmentType = 'PICKUP' | 'DELIVERY';
type PaymentStatus = 'PAID' | 'PENDING';
type PaymentMethod = 'cash' | 'upi' | 'card' | 'other';

export interface PosOrderItemInput {
  productId: string;
  quantity: number;
  unit?: string;
}

export interface PosCreateInput {
  storeId: string;
  items: PosOrderItemInput[];
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  fulfilmentType: FulfilmentType;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  paymentReference?: string;
  discountAmount?: number;
  deliveryCharge?: number;
  notes?: string;
  idempotencyKey?: string;
  expectedDeliveryDays?: number;
  expectedDeliveryHours?: number;
}

interface Actor { id: string; role: string; storeId: string | null; username: string; }

const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export class PosService {
  private static async assertStorePosAccess(storeId: string, actor: { role: string; storeId: string | null }, db: any = null) {
    if (actor.role !== 'super_admin' && actor.storeId !== storeId) throw forbidden('Access denied');
    const run = db ? (sql: string, params?: any[]) => db.query(sql, params) : query;
    const r = await run(`SELECT pos_enabled as "posEnabled" FROM mart_stores WHERE id = $1`, [storeId]);
    if (!r.rows[0]) throw notFound('Store not found');
    if (!r.rows[0].posEnabled) throw forbidden('POS billing is not enabled for this store');
  }

  static async lookupCustomer(storeId: string, phone: string, actor: { role: string; storeId: string | null }) {
    await this.assertStorePosAccess(storeId, actor);
    const clean = normalizeCustomerPhone(phone || '');
    if (!isValidCustomerPhone(clean)) return null;
    const r = await query(`SELECT id, name, phone, address FROM mart_customers WHERE phone = $1 LIMIT 1`, [clean]);
    return r.rows[0] || null;
  }

  static async listTransactions(storeId: string, filters: { from?: string; to?: string; fulfilmentType?: string; paymentStatus?: string; q?: string; limit?: number }, actor?: { role: string; storeId: string | null }) {
    if (actor) await this.assertStorePosAccess(storeId, actor);
    const params: any[] = [storeId];
    const conds = [`o.store_id = $1`, `o.order_source = 'HUB_POS'`];
    let i = 2;
    if (filters.from) { conds.push(`o.created_at >= (($${i++})::date::timestamp AT TIME ZONE 'Asia/Kolkata')`); params.push(filters.from); }
    if (filters.to) { conds.push(`o.created_at < ((($${i++})::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`); params.push(filters.to); }
    if (filters.fulfilmentType) { conds.push(`o.fulfilment_type = $${i++}`); params.push(filters.fulfilmentType); }
    if (filters.paymentStatus) {
      if (filters.paymentStatus === 'PAID') conds.push(`o.payment_collected_at IS NOT NULL`);
      else if (filters.paymentStatus === 'PENDING') conds.push(`o.payment_collected_at IS NULL AND o.status NOT IN ('cancelled','failed_delivery','terminated')`);
    }
    if (filters.q?.trim()) {
      const term = `%${filters.q.trim()}%`;
      const digits = filters.q.replace(/\D/g, '');
      conds.push(`(o.order_number ILIKE $${i} OR o.invoice_number ILIKE $${i} OR o.guest_name ILIKE $${i} OR o.guest_phone ILIKE $${i}${digits ? ` OR regexp_replace(o.guest_phone,'\\D','','g') LIKE $${i + 1}` : ''})`);
      params.push(term);
      if (digits) { params.push(`%${digits.slice(-10)}%`); i++; }
      i++;
    }
    params.push(Math.min(Math.max(filters.limit || 50, 1), 200));
    const res = await query(
      `SELECT o.id, o.order_number as "orderNumber", o.invoice_number as "invoiceNumber",
              o.created_at as "createdAt", o.status, o.fulfilment_type as "fulfilmentType",
              o.guest_name as "guestName", o.guest_phone as "guestPhone", o.guest_address as "guestAddress",
              o.subtotal::float as subtotal, o.delivery_charge::float as "deliveryCharge",
              o.discount_amount::float as "discountAmount", o.total::float as total,
              o.payment_method as "paymentMethod", o.payment_collected_at as "paymentCollectedAt",
              o.notes, o.created_by_admin_id as "createdByAdminId",
              a.username as "billedByUsername", a.name as "billedByName",
              COALESCE((SELECT json_agg(json_build_object('id', oi.id, 'productName', oi.product_name, 'unit', oi.unit, 'price', oi.price::float, 'quantity', oi.quantity, 'total', oi.total::float) ORDER BY oi.created_at)
                FROM mart_order_items oi WHERE oi.order_id = o.id), '[]') as items
       FROM mart_orders o
       LEFT JOIN mart_admins a ON a.id = o.created_by_admin_id
       WHERE ${conds.join(' AND ')}
       ORDER BY o.created_at DESC
       LIMIT $${i}`,
      params
    );
    return res.rows;
  }

  static async create(input: PosCreateInput, actor: Actor) {
    if (!input.storeId) throw badRequest('storeId is required');
    if (actor.role !== 'super_admin' && actor.storeId !== input.storeId) throw forbidden('Access denied');
    await this.assertStorePosAccess(input.storeId, actor);
    if (!['PICKUP', 'DELIVERY'].includes(input.fulfilmentType)) throw badRequest('Choose fulfilment type');
    const items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) throw badRequest('Add at least one product');
    const paymentMethod = (input.paymentMethod || 'cash') as PaymentMethod;
    if (!['cash', 'upi'].includes(paymentMethod)) throw badRequest('Choose Cash or UPI');
    const paymentStatus = (input.paymentStatus || 'PAID') as PaymentStatus;
    if (!['PAID', 'PENDING'].includes(paymentStatus)) throw badRequest('Choose a valid payment status');
    if (paymentStatus === 'PENDING' && input.fulfilmentType === 'PICKUP') {
      // allowed (pay later) but explicit; no-op
    }

    const rawPhone = (input.customerPhone || '').trim();
    const cleanPhone = rawPhone ? normalizeCustomerPhone(rawPhone) : '';
    const isDelivery = input.fulfilmentType === 'DELIVERY';
    if (rawPhone && !isValidCustomerPhone(cleanPhone)) throw badRequest('Enter a valid 10-digit mobile number');
    if (isDelivery && !isValidCustomerPhone(cleanPhone)) throw badRequest('Customer mobile number is required for home delivery');
    const customerName = (input.customerName || '').trim().replace(/\s+/g, ' ') || 'Guest';
    if (isDelivery && (customerName === 'Guest' || customerName.length < 2)) throw badRequest('Customer name is required for home delivery');
    const customerAddress = (input.customerAddress || '').trim();
    if (isDelivery && customerAddress.length < 5) {
      throw badRequest('Delivery address is required for home delivery');
    }
    const expDays = input.expectedDeliveryDays === undefined || input.expectedDeliveryDays === null || (input.expectedDeliveryDays as any) === ''
      ? null : Math.floor(Number(input.expectedDeliveryDays));
    const expHours = input.expectedDeliveryHours === undefined || input.expectedDeliveryHours === null || (input.expectedDeliveryHours as any) === ''
      ? null : Math.floor(Number(input.expectedDeliveryHours));
    if (expDays !== null && (!Number.isFinite(expDays) || expDays < 0 || expDays > 365)) throw badRequest('Expected delivery days must be 0 or more');
    if (expHours !== null && (!Number.isFinite(expHours) || expHours < 0 || expHours > 23)) throw badRequest('Expected delivery hours must be between 0 and 23');
    const expectedDeliveryAt = (expDays !== null || expHours !== null)
      ? new Date(Date.now() + ((expDays || 0) * 24 + (expHours || 0)) * 60 * 60 * 1000).toISOString()
      : null;

    const discountAmount = Math.max(0, round2(Number(input.discountAmount || 0)));
    const manualDeliveryCharge = Math.max(0, round2(Number(input.deliveryCharge || 0)));

    return transaction(async (client) => {
      const idempotencyKey = input.idempotencyKey?.trim() || null;
      if (idempotencyKey) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`pos:${actor.id}:${idempotencyKey}`]);
        const existing = await client.query(
          `SELECT id, order_number as "orderNumber", invoice_number as "invoiceNumber", total::float
           FROM mart_orders WHERE idempotency_key = $1 AND order_source='HUB_POS'`,
          [idempotencyKey]
        );
        if (existing.rows[0]) return { ...existing.rows[0], duplicate: true };
      }

      const settings = await SettingsService.getPublic(input.storeId);
      const storeOpen = settings.store_open !== 'false'; // POS can still bill; not blocked by storefront closed flag
      void storeOpen;
      const enforceInventoryAvailability = settings.inventory_tracking === 'true' && settings.auto_out_of_stock === 'on_zero';
      const deliveryChargeSetting = parseFloat(settings.delivery_charge || '0');
      const freeAbove = parseFloat(settings.free_delivery_above || '0');

      // Resolve/create customer by phone when provided
      let customerId: string | null = null;
      if (cleanPhone) {
        await client.query(
          `INSERT INTO mart_customers (id, phone, name, address, order_count, total_spent)
           VALUES (gen_random_uuid(), $1, $2, $3, 0, 0)
           ON CONFLICT (phone) DO UPDATE SET
             name = COALESCE(mart_customers.name, EXCLUDED.name),
             address = COALESCE(NULLIF(btrim(EXCLUDED.address), ''), mart_customers.address),
             updated_at = NOW()`,
          [cleanPhone, customerName === 'Guest' ? null : customerName, customerAddress || null]
        );
        const c = await client.query(`SELECT id FROM mart_customers WHERE phone = $1`, [cleanPhone]);
        customerId = c.rows[0]?.id || null;
      }

      const seen = new Set<string>();
      const resolvedItems: Array<{ productId: string; name: string; unit: string; price: number; mrp: number; quantity: number; isBundle: boolean; bundleComponents: Array<{ productId: string; name: string; unit: string; quantityPerBundle: number }> }> = [];
      for (const item of items) {
        const qty = Number(item.quantity);
        if (!item.productId || !Number.isFinite(qty) || qty <= 0 || qty > 9999) throw badRequest('Invalid item quantity');
        if (seen.has(item.productId)) throw badRequest('Each product can only be added once');
        seen.add(item.productId);
        const row = await client.query(
          `SELECT p.name, sp.price::float as price, sp.discount_percent::float as "discountPercent", sp.unit,
                  sp.weight_options as "weightOptions", sp.is_available as "isAvailable", sp.availability_status as "availabilityStatus",
                  sp.stock_quantity::float as "stockQuantity", sp.stock_unit as "stockUnit",
                  p.is_bundle as "isBundle"
           FROM mart_store_products sp JOIN mart_products p ON p.id = sp.product_id
           WHERE sp.store_id=$1 AND sp.product_id=$2 FOR UPDATE OF sp`,
          [input.storeId, item.productId]
        );
        const p = row.rows[0];
        if (!p) throw badRequest('One or more products are unavailable');
        if (p.availabilityStatus === 'hidden') throw badRequest(`${p.name} is unavailable`);
        if (enforceInventoryAvailability && (!p.isAvailable || p.availabilityStatus !== 'available')) throw badRequest(`${p.name} is out of stock`);
        const selectedUnit = (item.unit || p.unit) as string;
        const option = selectedUnit !== p.unit ? (p.weightOptions || []).find((o: any) => o.label === selectedUnit) : null;
        if (selectedUnit !== p.unit && !option) throw badRequest(`Invalid unit for ${p.name}`);
        const basePrice = option ? Number(option.price) : Number(p.price);
        const disc = option ? Number(option.discountPercent || 0) : Number(p.discountPercent || 0);
        const effective = disc > 0 ? Math.round(basePrice * (1 - disc / 100)) : basePrice;

        let bundleComponents: Array<{ productId: string; name: string; unit: string; quantityPerBundle: number }> = [];
        if (p.isBundle) {
          const compRows = await client.query(
            `SELECT bc.component_product_id as "productId", p2.name, bc.quantity::float as "quantityPerBundle", bc.deduction_unit as "unit"
               FROM mart_bundle_components bc
               JOIN mart_products p2 ON p2.id = bc.component_product_id
              WHERE bc.store_id = $1 AND bc.bundle_product_id = $2`,
            [input.storeId, item.productId]
          );
          bundleComponents = compRows.rows.map((r: any) => ({ productId: r.productId, name: r.name, unit: r.unit, quantityPerBundle: Number(r.quantityPerBundle) }));
          if (settings.inventory_tracking === 'true' && bundleComponents.length) {
            for (const component of bundleComponents) {
              const compStockRows = await client.query(
                `SELECT CASE WHEN sp.stock_quantity IS NULL THEN NULL ELSE GREATEST(0, sp.stock_quantity::float - COALESCE(sp.reserved_stock::float, 0)) END AS "availableStock", sp.stock_unit
                   FROM mart_store_products sp
                  WHERE sp.product_id = $1 AND sp.store_id = $2
                  FOR UPDATE OF sp`,
                [component.productId, input.storeId]
              );
              const compStock = compStockRows.rows[0];
              if (compStock && compStock.availableStock !== null && compStock.stock_unit) {
                const { deductionPerQty, baseUnit } = parseSellingUnit(component.unit || 'pcs');
                if (baseUnit === compStock.stock_unit) {
                  const requested = deductionPerQty * component.quantityPerBundle * qty;
                  if (compStock.availableStock < requested && enforceInventoryAvailability) throw badRequest(`Insufficient stock for ${component.name}`);
                }
              }
            }
          }
        } else if (settings.inventory_tracking === 'true' && p.stockQuantity !== null && p.stockUnit) {
          const { deductionPerQty, baseUnit } = parseSellingUnit(selectedUnit || p.unit || 'pcs');
          if (baseUnit === p.stockUnit) {
            const requested = deductionPerQty * qty;
            if (p.stockQuantity < requested && enforceInventoryAvailability) throw badRequest(`Insufficient stock for ${p.name}`);
          }
        }
        resolvedItems.push({ productId: item.productId, name: p.name, unit: selectedUnit, price: effective, mrp: basePrice, quantity: qty, isBundle: !!p.isBundle, bundleComponents });
      }

      const subtotal = round2(resolvedItems.reduce((s, it) => s + it.price * it.quantity, 0));
      if (discountAmount > subtotal) throw badRequest('Discount cannot exceed subtotal');
      const deliveryCharge = input.fulfilmentType === 'DELIVERY'
        ? (input.deliveryCharge !== undefined ? manualDeliveryCharge : ((freeAbove > 0 && subtotal >= freeAbove) ? 0 : deliveryChargeSetting))
        : 0;
      const total = round2(Math.max(0, subtotal - discountAmount + deliveryCharge));

      const orderId = randomUUID();
      const orderNumber = await this.generateOrderNumber(client);
      const invoiceNumber = await this.generateInvoiceNumber(client, input.storeId);
      // POS pickup+PAID is an immediate counter sale (delivered). POS home delivery is a paid order entering preparation (like online order).
      const isDelivery = input.fulfilmentType === 'DELIVERY';
      const effectivePaymentStatus: PaymentStatus = isDelivery ? 'PAID' : paymentStatus;
      const finalStatus = (input.fulfilmentType === 'PICKUP' && effectivePaymentStatus === 'PAID') ? 'delivered' : (isDelivery ? 'preparing' : 'confirmed');
      const paidAt = effectivePaymentStatus === 'PAID' ? new Date().toISOString() : null;
      const paymentMethodDb = paymentMethod === 'cash' ? 'cod' : paymentMethod;
      const trackingToken = isDelivery ? randomUUID() : null;

      const insertSql = `INSERT INTO mart_orders
          (id, order_number, store_id, customer_id, guest_name, guest_phone, guest_address,
           subtotal, delivery_charge, discount_amount, total, payment_method, payment_collected_at,
           status, notes, delivery_preference, delivery_note, idempotency_key,
           fulfilled_by, order_source, fulfilment_type, created_by_admin_id, invoice_number, invoice_generated_at,
           customer_name_snapshot, customer_phone_snapshot, delivered_at, tracking_token,
           expected_delivery_days, expected_delivery_hours, expected_delivery_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,NOW(),$24,$25,$26,$27,$28,$29,$30)`;
      const insertParams = [orderId, orderNumber, input.storeId, customerId, customerName, cleanPhone || '0000000000', customerAddress || (input.fulfilmentType === 'PICKUP' ? 'Counter pickup' : customerAddress),
         subtotal, deliveryCharge, discountAmount, total, paymentMethodDb, paidAt,
         finalStatus, input.notes || null, 'within_60', input.fulfilmentType === 'PICKUP' ? 'Counter pickup' : (input.notes || 'Home delivery (POS)'), idempotencyKey,
         null, 'HUB_POS', input.fulfilmentType, actor.id, invoiceNumber,
         customerName, cleanPhone || null, finalStatus === 'delivered' ? new Date().toISOString() : null, trackingToken,
         expDays, expHours, expectedDeliveryAt];
      try {
        await client.query(insertSql, insertParams);
      } catch (e: any) {
        // Backward-compatible when migration 180 is not applied yet.
        if (e?.code === '42703' && expDays === null && expHours === null) {
          await client.query(
            `INSERT INTO mart_orders
              (id, order_number, store_id, customer_id, guest_name, guest_phone, guest_address,
               subtotal, delivery_charge, discount_amount, total, payment_method, payment_collected_at,
               status, notes, delivery_preference, delivery_note, idempotency_key,
               fulfilled_by, order_source, fulfilment_type, created_by_admin_id, invoice_number, invoice_generated_at,
               customer_name_snapshot, customer_phone_snapshot, delivered_at, tracking_token)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,NOW(),$24,$25,$26,$27)`,
            insertParams.slice(0, 27)
          );
        } else {
          throw e;
        }
      }

      for (const it of resolvedItems) {
        const orderItemId = randomUUID();
        await client.query(
          `INSERT INTO mart_order_items (id, order_id, store_id, product_id, product_name, unit, price, quantity, total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [orderItemId, orderId, input.storeId, it.productId, it.name, it.unit, it.price, it.quantity, round2(it.price * it.quantity)]
        );
        if (it.isBundle && it.bundleComponents.length) {
          for (const c of it.bundleComponents) {
            await client.query(
              `INSERT INTO mart_order_item_bundle_components
                 (order_item_id, component_product_id, product_name, unit, quantity_per_bundle)
               VALUES ($1,$2,$3,$4,$5)
               ON CONFLICT DO NOTHING`,
              [orderItemId, c.productId, c.name, c.unit, c.quantityPerBundle]
            );
          }
        }
      }

      await client.query(
        `INSERT INTO mart_order_store_fulfilments (order_id, store_id, status, delivered_at)
         VALUES ($1,$2,$3,$4) ON CONFLICT (order_id, store_id) DO NOTHING`,
        [orderId, input.storeId, finalStatus === 'delivered' ? 'delivered' : 'pending', finalStatus === 'delivered' ? new Date().toISOString() : null]
      );

      await client.query(
        `INSERT INTO mart_order_payments (order_id, method, amount, status, reference, recorded_by, paid_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [orderId, paymentMethodDb, total, effectivePaymentStatus, input.paymentReference || null, actor.id, paidAt]
      );

      // Inventory: deduct immediately for completed POS pickup sale; reserve for POS home delivery / unpaid pickup confirmation.
      const invItems = resolvedItems.flatMap(it => {
        if (it.isBundle && it.bundleComponents.length) {
          return it.bundleComponents.map(c => ({ productId: c.productId, quantity: c.quantityPerBundle * it.quantity, sellingUnit: c.unit, storeId: input.storeId }));
        }
        return [{ productId: it.productId, quantity: it.quantity, sellingUnit: it.unit, storeId: input.storeId }];
      });
      if (finalStatus === 'delivered' && settings.inventory_tracking === 'true') {
        await InventoryService.deductForOrder(orderId, input.storeId, invItems, (settings.auto_out_of_stock ?? 'on_zero') === 'on_zero', parseFloat(settings.low_stock_threshold ?? '5'), client);
      } else if (settings.inventory_tracking === 'true') {
        await InventoryService.reserveForOrder(orderId, input.storeId, invItems, client).catch(() => {});
      }

      if (customerId) {
        await client.query(`UPDATE mart_customers SET order_count = order_count + 1, total_spent = total_spent + $2, updated_at = NOW() WHERE id = $1`, [customerId, total]);
      }

      // status event
      await client.query(
        `INSERT INTO mart_order_status_events (order_id, from_status, to_status, actor_id, actor_role, actor_name, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [orderId, null, finalStatus, actor.id, actor.role, actor.username, isDelivery ? 'POS home delivery (paid)' : 'POS billing sale']
      ).catch(() => {});

      return {
        id: orderId,
        orderNumber,
        invoiceNumber,
        status: finalStatus,
        fulfilmentType: input.fulfilmentType,
        paymentStatus: effectivePaymentStatus,
        paymentMethod: paymentMethodDb,
        subtotal,
        deliveryCharge,
        discountAmount,
        total,
        customerName,
        customerPhone: cleanPhone || null,
        expectedDeliveryDays: expDays,
        expectedDeliveryHours: expHours,
        expectedDeliveryAt,
        items: resolvedItems.map(it => ({ ...it, total: round2(it.price * it.quantity) })),
        createdAt: new Date().toISOString(),
        billedByUsername: actor.username,
        billedByName: null,
        createdByAdminId: actor.id,
        duplicate: false,
      };
    });
  }

  private static async generateOrderNumber(client: any): Promise<string> {
    const d = new Date();
    const y = String(d.getFullYear()).slice(2);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const prefix = `MRT${y}${m}${day}`;
    for (let i = 0; i < 8; i++) {
      const suffix = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, '0');
      const candidate = `${prefix}${suffix}`;
      const exists = await client.query(`SELECT 1 FROM mart_orders WHERE order_number=$1`, [candidate]);
      if (!exists.rows.length) return candidate;
    }
    return `${prefix}${Date.now().toString().slice(-4)}`;
  }

  private static async generateInvoiceNumber(client: any, storeId: string): Promise<string> {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateKey = `${y}${m}${day}`;
    const prefix = `INV-${dateKey}-`;
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`inv:${storeId}:${dateKey}`]);
    const r = await client.query(
      `SELECT COALESCE(MAX((split_part(invoice_number, '-', 4))::int), 0) as max_seq
       FROM mart_orders WHERE store_id=$1 AND invoice_number LIKE $2`,
      [storeId, `${prefix}%`]
    );
    const seq = String((Number(r.rows[0]?.max_seq) || 0) + 1).padStart(4, '0');
    return `${prefix}${seq}`;
  }

  static async markPaid(orderId: string, storeId: string, actor: Actor, method?: PaymentMethod, reference?: string) {
    if (actor.role !== 'super_admin' && actor.storeId !== storeId) throw forbidden('Access denied');
    await this.assertStorePosAccess(storeId, actor);
    const m = (method || 'cash') as PaymentMethod;
    if (!['cash','upi'].includes(m)) throw badRequest('Choose Cash or UPI');
    const dbMethod = m === 'cash' ? 'cod' : m;
    return transaction(async (client) => {
      const o = (await client.query(
        `SELECT id, store_id, total::float as total, payment_collected_at, status, order_source, fulfilment_type
         FROM mart_orders WHERE id=$1 FOR UPDATE`, [orderId])).rows[0];
      if (!o || o.store_id !== storeId) throw notFound('Order not found');
      if (o.payment_collected_at) return { id: orderId, alreadyPaid: true };

      // POS pickup: confirming payment finalizes the counter sale.
      const shouldFinalizePickup = o.order_source === 'HUB_POS' && o.fulfilment_type === 'PICKUP' && o.status !== 'delivered';
      if (shouldFinalizePickup) {
        await client.query(
          `UPDATE mart_orders SET payment_collected_at = NOW(), payment_method = $2, status='delivered', delivered_at = COALESCE(delivered_at, NOW()), updated_at = NOW() WHERE id=$1`,
          [orderId, dbMethod]
        );
        await client.query(
          `UPDATE mart_order_store_fulfilments SET status='delivered', delivered_at=COALESCE(delivered_at,NOW()), updated_at=NOW() WHERE order_id=$1`,
          [orderId]
        ).catch(() => {});
        // Deduct inventory on finalization (idempotent). Release/consume reservations safely, then deduct.
        const settings = await SettingsService.getPublic(storeId);
        if (settings.inventory_tracking === 'true') {
          const itemsRes = await client.query(
            `SELECT product_id as "productId", quantity::float as quantity, unit as "sellingUnit", store_id as "storeId"
             FROM mart_order_items WHERE order_id=$1`, [orderId]);
          const items = itemsRes.rows.map((r: any) => ({ productId: r.productId, quantity: Number(r.quantity), sellingUnit: r.sellingUnit, storeId: r.storeId || storeId }));
          await InventoryService.releaseForOrder(orderId, client).catch(() => {});
          await InventoryService.deductForOrder(orderId, storeId, items, (settings.auto_out_of_stock ?? 'on_zero') === 'on_zero', parseFloat(settings.low_stock_threshold ?? '5'), client);
        }
      } else {
        await client.query(`UPDATE mart_orders SET payment_collected_at = NOW(), payment_method = COALESCE(payment_method, $2), updated_at = NOW() WHERE id=$1`, [orderId, dbMethod]);
      }

      await client.query(
        `UPDATE mart_order_payments SET status='PAID', paid_at=NOW(), method=$3, reference=COALESCE($4, reference), recorded_by=$2, updated_at=NOW() WHERE order_id=$1 AND status='PENDING'`,
        [orderId, actor.id, dbMethod, reference || null]
      );
      const exists = (await client.query(`SELECT 1 FROM mart_order_payments WHERE order_id=$1`, [orderId])).rows[0];
      if (!exists) {
        await client.query(`INSERT INTO mart_order_payments (order_id, method, amount, status, reference, recorded_by, paid_at) VALUES ($1,$2,$3,'PAID',$4,$5,NOW())`,
          [orderId, dbMethod, o.total, reference || null, actor.id]);
      }
      return { id: orderId, alreadyPaid: false, finalized: shouldFinalizePickup };
    });
  }
}
