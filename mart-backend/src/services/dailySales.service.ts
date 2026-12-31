import { query } from '../database/db';
import { badRequest, notFound } from '../utils/apiError';
import { SettingsService } from './settings.service';
import { InventoryService } from './inventory.service';
import { ORDER_BROWSE_DATE_SQL } from '../utils/orderDate';

// Daily sales ledger. App-side figures are recomputed live from mart_orders
// (never stored), so they stay in sync with the dashboard KPIs.
// POS/counter sales are also stored as mart_orders (order_source='HUB_POS')
// so all sales share one order engine. Legacy mart_offline_sales rows are
// migrated into POS orders by migration 179.
//
// Statuses excluded from every figure are the terminal "did not result in a
// sale" states — the same set the dashboard KPIs use.

const TERMINAL = "('cancelled','failed_delivery','terminated')";

// IST-calendar-day bounds for a `YYYY-MM-DD` local date, matching how
// buildOrderWindow treats custom dates.
const dayBounds = (date: string, startIndex = 1) => ({
  clause: `${ORDER_BROWSE_DATE_SQL} >= ((${`$${startIndex}`}::date)::timestamp AT TIME ZONE 'Asia/Kolkata')
           AND ${ORDER_BROWSE_DATE_SQL} < (((${`$${startIndex + 1}`}::date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`,
  params: [date, date],
});

export interface DailySalesDay {
  date: string;
  storeId: string | null;
  // ── App orders (live from delivered mart_orders) ───────────────────────
  ordersDelivered: number;
  ordersCancelled: number;
  subtotalValue: number;    // store fulfillment value before Gokez coupon subsidy (incl. delivery charge)
  couponDeduction: number;  // Gokez-funded campaign/coupon subsidy
  orderValueAfterCoupon: number; // what customers actually pay for app orders
  deliveryCharge: number;   // delivery charges collected from app orders
  codValue: number;
  upiValue: number;
  // ── Offline counter (itemised, mart_offline_sales) ─────────────────────
  offlineCash: number;
  offlineUpi: number;
  offlineTotal: number;
  offlineEntryCount: number;
  // ── Reconciled day total ────────────────────────────────────────────────
  totalDaySales: number;     // store fulfillment value + offlineTotal
  hasManualEntry: boolean;
}

export interface OfflineSale {
  id: string;
  date: string;
  storeId: string;
  productId: string | null;
  productName: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  total: number;
  paymentMethod: 'cash' | 'upi';
  notes: string | null;
  recordedBy: { id: string; username: string; name: string | null } | null;
  createdAt: string;
}

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

// Future-dates guard, computed in IST like every other day boundary. A future
// day has no sales yet, and allowing it would let staff pre-book numbers the
// store has not collected.
const assertNotFuture = (date: string) => {
  const istNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const today = new Date(istNow.getFullYear(), istNow.getMonth(), istNow.getDate());
  const picked = new Date(`${date}T00:00:00`);
  if (picked > today) throw badRequest('Future dates cannot be recorded');
};

export class DailySalesService {
  // Full day picture: live app KPIs merged with the itemised offline entries.
  static async getDay(date: string, storeId: string): Promise<DailySalesDay> {
    if (!isDate(date)) throw badRequest('date must be YYYY-MM-DD');

    const { clause, params: dateParams } = dayBounds(date);
    const appParams = [...dateParams, storeId];
    const app = await query<{
      delivered: number; cancelled: number;
      subtotal_value: string | number; coupon_amount: string | number; net_value: string | number; delivery_charge: string | number;
      cod_value: string | number; upi_value: string | number;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
         COUNT(*) FILTER (WHERE o.status IN ${TERMINAL})::int AS cancelled,
         COALESCE(SUM(o.subtotal + o.delivery_charge) FILTER (WHERE o.status = 'delivered'), 0)::float AS subtotal_value,
         COALESCE(SUM(o.campaign_discount) FILTER (WHERE o.status = 'delivered'), 0)::float AS coupon_amount,
         COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0)::float AS net_value,
         COALESCE(SUM(o.delivery_charge) FILTER (WHERE o.status = 'delivered'), 0)::float AS delivery_charge,
         COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND o.payment_method = 'cod'), 0)::float AS cod_value,
         COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND o.payment_method IN ('upi','phonepay')), 0)::float AS upi_value
       FROM mart_orders o
       WHERE ${clause} AND o.store_id = $3 AND COALESCE(o.order_source, 'APP') <> 'HUB_POS'`,
      appParams
    );

    const a = app.rows[0];
    const netValue = num(a?.net_value);
    const storeFulfillmentValue = num(a?.subtotal_value);
    const offline = await this.offlineTotals(storeId, date);

    return {
      date, storeId,
      ordersDelivered: num(a?.delivered),
      ordersCancelled: num(a?.cancelled),
      subtotalValue: num(a?.subtotal_value),
      couponDeduction: num(a?.coupon_amount),
      orderValueAfterCoupon: netValue,
      deliveryCharge: num(a?.delivery_charge),
      codValue: num(a?.cod_value),
      upiValue: num(a?.upi_value),
      offlineCash: offline.cash,
      offlineUpi: offline.upi,
      offlineTotal: offline.cash + offline.upi,
      offlineEntryCount: offline.count,
      totalDaySales: storeFulfillmentValue + offline.cash + offline.upi,
      hasManualEntry: offline.count > 0,
    };
  }

  // Every day in an IST date range (from/to inclusive), app KPIs merged with
  // offline entries, sorted oldest first. Used by the hub's Yesterday / This
  // Month / All / Custom filters.
  static async getDays(from: string, to: string, storeId: string): Promise<DailySalesDay[]> {
    if (!isDate(from) || !isDate(to)) throw badRequest('from and to must be YYYY-MM-DD');
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    if (start.getTime() > end.getTime() || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw badRequest('Invalid date range');
    }

    const app = await query<{
      day: string;
      delivered: number; cancelled: number;
      subtotal_value: string | number; coupon_amount: string | number; net_value: string | number; delivery_charge: string | number;
      cod_value: string | number; upi_value: string | number;
    }>(
      `SELECT
         (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date::text AS day,
         COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
         COUNT(*) FILTER (WHERE o.status IN ${TERMINAL})::int AS cancelled,
         COALESCE(SUM(o.subtotal + o.delivery_charge) FILTER (WHERE o.status = 'delivered'), 0)::float AS subtotal_value,
         COALESCE(SUM(o.campaign_discount) FILTER (WHERE o.status = 'delivered'), 0)::float AS coupon_amount,
         COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0)::float AS net_value,
         COALESCE(SUM(o.delivery_charge) FILTER (WHERE o.status = 'delivered'), 0)::float AS delivery_charge,
         COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND o.payment_method = 'cod'), 0)::float AS cod_value,
         COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND o.payment_method IN ('upi','phonepay')), 0)::float AS upi_value
       FROM mart_orders o
       WHERE o.store_id = $1
         AND COALESCE(o.order_source, 'APP') <> 'HUB_POS'
         AND ${ORDER_BROWSE_DATE_SQL} >= (($2::date)::timestamp AT TIME ZONE 'Asia/Kolkata')
         AND ${ORDER_BROWSE_DATE_SQL} <  (((($3::date + 1))::date)::timestamp AT TIME ZONE 'Asia/Kolkata')
       GROUP BY 1 ORDER BY 1`,
      [storeId, from, to]
    );

    const offline = await query<{
      day: string; cash: string | number; upi: string | number; entry_count: number;
    }>(
      `SELECT (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date::text AS day,
              COALESCE(SUM(o.total) FILTER (WHERE o.payment_method = 'cod'), 0)::float AS cash,
              COALESCE(SUM(o.total) FILTER (WHERE o.payment_method = 'upi'), 0)::float AS upi,
              COUNT(*)::int AS entry_count
         FROM mart_orders o
        WHERE o.store_id = $1
          AND o.order_source = 'HUB_POS'
          AND o.status = 'delivered'
          AND ${ORDER_BROWSE_DATE_SQL} >= (($2::date)::timestamp AT TIME ZONE 'Asia/Kolkata')
          AND ${ORDER_BROWSE_DATE_SQL} <  (((($3::date + 1))::date)::timestamp AT TIME ZONE 'Asia/Kolkata')
        GROUP BY 1 ORDER BY 1`,
      [storeId, from, to]
    );

    const days = new Set<string>(app.rows.map(r => String(r.day)));
    offline.rows.forEach(r => days.add(String(r.day)));

    // A ledger shows blank zero rows too, so staff can see gaps in a short
    // range. Do not expand very long ranges (e.g. "All") into one row per
    // calendar day — that would render years of empty rows.
    const rangeDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
    if (rangeDays <= 62) {
      for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
        days.add(d.toISOString().slice(0, 10));
      }
    }

    const appByDate = new Map(app.rows.map(r => [String(r.day), r]));
    const offlineByDate = new Map(offline.rows.map(r => [String(r.day), r]));
    return [...days].sort().map(date => {
      const a = appByDate.get(date);
      const o = offlineByDate.get(date);
      const netValue = num(a?.net_value);
      const storeFulfillmentValue = num(a?.subtotal_value);
      const offlineCash = num(o?.cash);
      const offlineUpi = num(o?.upi);
      const offlineEntryCount = num(o?.entry_count);
      return {
        date, storeId,
        ordersDelivered: num(a?.delivered),
        ordersCancelled: num(a?.cancelled),
        subtotalValue: num(a?.subtotal_value),
        couponDeduction: num(a?.coupon_amount),
        orderValueAfterCoupon: netValue,
        deliveryCharge: num(a?.delivery_charge),
        codValue: num(a?.cod_value),
        upiValue: num(a?.upi_value),
        offlineCash,
        offlineUpi,
        offlineTotal: offlineCash + offlineUpi,
        offlineEntryCount,
        totalDaySales: storeFulfillmentValue + offlineCash + offlineUpi,
        hasManualEntry: offlineEntryCount > 0,
      } as DailySalesDay;
    });
  }

  private static async offlineTotals(storeId: string, date: string) {
    const { rows } = await query<{ cash: string | number; upi: string | number; entry_count: number }>(
      `SELECT COALESCE(SUM(o.total) FILTER (WHERE o.payment_method = 'cod'), 0)::float AS cash,
              COALESCE(SUM(o.total) FILTER (WHERE o.payment_method = 'upi'), 0)::float AS upi,
              COUNT(*)::int AS entry_count
         FROM mart_orders o
        WHERE o.store_id = $1
          AND o.order_source = 'HUB_POS'
          AND o.status = 'delivered'
          AND (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date = $2::date`,
      [storeId, date]
    );
    const r = rows[0];
    return { cash: num(r?.cash), upi: num(r?.upi), count: num(r?.entry_count) };
  }

  // POS/counter rows for a day, oldest first (from mart_orders HUB_POS).
  static async listEntries(date: string, storeId: string): Promise<OfflineSale[]> {
    if (!isDate(date)) throw badRequest('date must be YYYY-MM-DD');
    const { rows } = await query<{
      id: string; date: string; store_id: string; product_id: string | null;
      product_name: string; unit: string; unit_price: string | number;
      quantity: string | number; total: string | number; payment_method: 'cash' | 'upi';
      notes: string | null; recorded_by: string | null;
      recorded_by_username: string | null; recorded_by_name: string | null;
      created_at: string;
    }>(
      `SELECT o.id,
              (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date::text AS date,
              o.store_id,
              NULL::uuid AS product_id,
              COALESCE(string_agg(i.product_name, ', ' ORDER BY i.created_at), 'POS sale') AS product_name,
              'order' AS unit,
              o.total::float AS unit_price,
              1::float AS quantity,
              o.total::float AS total,
              CASE WHEN o.payment_method = 'upi' THEN 'upi' ELSE 'cash' END AS payment_method,
              o.notes,
              o.created_by_admin_id AS recorded_by,
              a.username AS recorded_by_username,
              NULLIF(a.name, '') AS recorded_by_name,
              o.created_at
         FROM mart_orders o
         LEFT JOIN mart_order_items i ON i.order_id = o.id
         LEFT JOIN mart_admins a ON a.id = o.created_by_admin_id
        WHERE o.store_id = $1
          AND o.order_source = 'HUB_POS'
          AND o.status = 'delivered'
          AND (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date = $2::date
        GROUP BY o.id, a.username, a.name
        ORDER BY o.created_at ASC, o.id ASC`,
      [storeId, date]
    );
    return rows.map(r => ({
      id: r.id,
      date: String(r.date),
      storeId: r.store_id,
      productId: r.product_id,
      productName: r.product_name,
      unit: r.unit,
      unitPrice: num(r.unit_price),
      quantity: num(r.quantity),
      total: num(r.total),
      paymentMethod: r.payment_method,
      notes: r.notes,
      recordedBy: r.recorded_by
        ? { id: r.recorded_by, username: r.recorded_by_username || r.recorded_by, name: r.recorded_by_name }
        : null,
      createdAt: r.created_at,
    }));
  }

  static async addEntry(..._args: unknown[]): Promise<{ id: string }> {
    throw badRequest('Offline sale entry is retired. Use POS Billing to record counter sales.');
  }

  static async updateEntry(..._args: unknown[]): Promise<void> {
    throw badRequest('Offline sale entry is retired. Use POS Billing to record counter sales.');
  }

  static async removeEntry(_id: string, _storeId: string): Promise<void> {
    throw badRequest('Offline sale entry is retired. Use POS Billing to record counter sales.');
  }
}
