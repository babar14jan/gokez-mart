import { query, transaction } from '../database/db';
import { badRequest, forbidden, notFound, conflict } from '../utils/apiError';
import { v4 as uuidv4 } from 'uuid';
import { SettingsService } from './settings.service';
import { InventoryService } from './inventory.service';
import { ZoneService } from './zone.service';
import { isOnDemandProduct } from './product.service';
import { evaluateStoreOpen, formatIstDateTime, formatIstScheduledRange, isNextDayIst, isValidScheduledDelivery, isWithinFirstOpeningHour } from '../utils/storeHours';
import { FunnelCartService } from './funnelCart.service';
import { isValidCustomerPhone, normalizeCustomerPhone } from '../utils/customerPhone';
import { parseSellingUnit } from '../utils/unitConversion';
import { CUSTOMER_CANCELLATION_MESSAGES, getCancellationPolicy } from '../utils/cancellationPolicy';
import { ORDER_BROWSE_DATE_SQL } from '../utils/orderDate';
import { ReferralService } from './referral.service';
import { REFERRAL_DISCOUNT_EXCLUSIVITY_ERROR, referralDiscount, hasDiscountStack } from '../utils/referralLogic';
import { campaignDiscountAmount } from './campaign.service';

const parseReportDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const formatReportDate = (value: Date) => value.toISOString().slice(0, 10);
const addReportDays = (value: string, days: number) => {
  const date = parseReportDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return formatReportDate(date);
};
const previousMonthWindow = (anchor: string) => {
  const date = parseReportDate(anchor);
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0));
  return { start: formatReportDate(first), end: formatReportDate(last) };
};
const calendarWindow = (range: string, from: string | undefined, to: string | undefined, anchor: string) => {
  if (range === 'custom' && from && to) return { start: from, end: to };
  if (range === 'today') return { start: anchor, end: anchor };
  const days = /^(\d+)d$/.exec(range);
  if (days) return { start: addReportDays(anchor, -(Number(days[1]) - 1)), end: anchor };
  if (range === 'last_month') return previousMonthWindow(anchor);
  return null;
};

// Reasons a customer may give for cancelling, chosen from the order screen. The
// keys are what is stored in mart_orders.cancellation_reason; only these values
// are accepted so the field stays a controlled vocabulary the hub can report on.
export const CUSTOMER_CANCEL_REASONS = {
  ordered_by_mistake: 'Ordered by mistake',
  changed_my_mind: 'Changed my mind',
  wrong_address: 'Wrong address or delivery details',
  found_better_price: 'Found a better price elsewhere',
  delivery_too_slow: 'Delivery is taking too long',
  duplicate_order: 'Duplicate order',
  other: 'Other',
} as const;
export type CustomerCancelReason = keyof typeof CUSTOMER_CANCEL_REASONS;

export interface OrderItem {
  productId: string;
  sourceStoreId?: string;
  categoryId?: string | null;
  productName: string;
  unit: string;
  price: number;
  /** List price before the item's discount, captured server-side at order time.
   *  Used only to compute and persist the order's item-level savings; never
   *  trusted from the client. */
  mrp?: number;
  quantity: number;
  clientPrice?: number;
  priceChanged?: boolean;
  available?: boolean;
  isOnDemand?: boolean;
  deliverInAmount?: number | null;
  deliverInUnit?: 'hours' | 'days' | null;
}

export interface CreateOrderDto {
  guestName: string;
  guestPhone: string;
  guestAddress: string;
  guestAddressLabel?: string;
  latitude?: number | null;
  longitude?: number | null;
  storeId: string;
  storeName?: string;
  zoneId?: string;
  zoneName?: string;
  deliveryPreference?: 'within_15' | 'within_30' | 'within_60' | 'scheduled';
  deliveryNote?: string;
  /** Customer-chosen delivery window for a scheduled order (ISO instant). */
  scheduledFor?: string | null;
  /** Customer-facing label for the chosen delivery window (e.g. "08 Nov · 9–10 AM"). */
  scheduledLabel?: string | null;
  items: OrderItem[];
  paymentMethod?: 'cod' | 'upi' | 'phonepay' | null;
  notes?: string;
  campaignId?: string | null;
  campaignDiscount?: number;
  couponCodeUsed?: string | null;
  /** Id of an AVAILABLE->RESERVED referral credit consumed at checkout. */
  referralCreditId?: string | null;
  customerId?: string | null;
  /**
   * Anonymous funnel session that produced this order. Only used to close the
   * cart funnel; it grants no authority. Never trusted as an identity.
   */
  funnelSessionId?: string | null;
  idempotencyKey: string;
}

// Shared projection for every order list: the admin hub and the public token
// tracking endpoint must never drift apart. Only the WHERE clause differs.
const ORDER_LIST_PROJECTION = `SELECT o.id, o.store_id as "storeId", o.order_number as "orderNumber", o.guest_name as "guestName",
              o.guest_phone as "guestPhone", o.guest_address as "guestAddress",
              o.subtotal::float, o.delivery_charge::float as "deliveryCharge",
              o.total::float, o.payment_method as "paymentMethod", o.payment_collected_at as "paymentCollectedAt",
              o.status, o.notes, o.created_at as "createdAt", o.updated_at as "updatedAt",
              o.delivered_at as "deliveredAt",
              o.delivery_latitude::float as "deliveryLatitude", o.delivery_longitude::float as "deliveryLongitude",
              o.termination_reason as "terminationReason",
              o.cancellation_reason as "cancellationReason",
              o.cancellation_customer_message as "cancellationCustomerMessage",
              o.cancellation_requested_at as "cancellationRequestedAt",
              o.cancellation_request_reason as "cancellationRequestReason",
              o.cancellation_request_decided_at as "cancellationRequestDecidedAt",
              o.cancellation_request_decision as "cancellationRequestDecision",
              o.promised_delivery_at as "promisedDeliveryAt",
              o.cancellation_window_ends_at as "cancellationWindowEndsAt",
              o.campaign_id as "campaignId",
              o.campaign_discount::float as "campaignDiscount",
              o.coupon_code_used as "couponCodeUsed",
              o.referral_credit_id as "referralCreditId",
              o.referral_discount::float as "referralDiscount",
              COALESCE(
                (SELECT (u.terms_snapshot ->> 'requires_scheduled_delivery')::boolean
                 FROM mart_campaign_uses u WHERE u.order_id = o.id AND u.reversed_at IS NULL LIMIT 1),
                (SELECT c.requires_scheduled_delivery FROM mart_campaigns c WHERE c.id = o.campaign_id),
                false
              ) as "campaignRequiresScheduledDelivery",
              o.item_savings::float as "itemSavings",
              o.free_delivery_saving::float as "freeDeliverySaving",
              o.delivery_by_name as "deliveryByName",
              o.delivery_by_phone as "deliveryByPhone",
              o.delivery_by as "deliveryById",
              o.delivery_preference as "deliveryPreference",
              o.delivery_note as "deliveryNote",
              o.delivery_sequence as "deliverySequence",
              o.batch_id as "batchId",
              o.order_source as "orderSource",
              o.fulfilment_type as "fulfilmentType",
              o.invoice_number as "invoiceNumber",
              o.invoice_generated_at as "invoiceGeneratedAt",
              o.created_by_admin_id as "createdByAdminId",
              o.customer_name_snapshot as "customerNameSnapshot",
              o.customer_phone_snapshot as "customerPhoneSnapshot",
              COALESCE((SELECT s.name FROM mart_stores s WHERE s.id = o.store_id), o.fulfilled_by) as "fulfilledBy",
              (SELECT s.name FROM mart_stores s WHERE s.id = o.store_id) as "storeName",
              (SELECT s.address FROM mart_stores s WHERE s.id = o.store_id) as "storeAddress",
              -- Closure fields: staff need to know an order was taken after
              -- hours so it is held for the next opening rather than treated as
              -- a late order, and so a manual closure is not mistaken for a
              -- mistimed one.
              o.placed_outside_hours as "placedOutsideHours",
              o.closed_reason as "closedReason",
              o.scheduled_for as "scheduledFor",
              o.scheduled_label as "scheduledLabel",
              o.confirmed_next_open as "confirmedNextOpen",
              COALESCE((
                SELECT json_agg(json_build_object(
                  'eventType', de.event_type,
                  'scheduledFor', de.scheduled_for,
                  'actorName', COALESCE(NULLIF(a.name, ''), de.actor_name),
                  'createdAt', de.created_at
                ) ORDER BY de.created_at ASC)
                FROM mart_order_delivery_events de
                LEFT JOIN mart_admins a ON a.id = de.actor_id
                WHERE de.order_id = o.id
              ), '[]') as "deliveryEvents",
              COALESCE((
                SELECT json_agg(json_build_object(
                  'fromStatus', e.from_status,
                  'toStatus', e.to_status,
                  'actorName', e.actor_name,
                  'createdAt', e.created_at
                ) ORDER BY e.created_at ASC)
                FROM mart_order_status_events e WHERE e.order_id = o.id
              ), '[]') as "statusEvents",
              json_agg(json_build_object(
                'id', oi.id,
                'productId', oi.product_id,
                'productName', oi.product_name,
                'storeId', oi.store_id,
                'localName', p.local_name,
                'unit', oi.unit,
                'price', oi.price::float,
                'quantity', oi.quantity,
                'total', oi.total::float,
                'photoUrl', p.photo_url,
                'smallUrl', COALESCE(p.photo_variants -> 0 ->> 'smallUrl', p.photo_variants -> 0 ->> 'thumbnailUrl', p.photo_url),
                'thumbnailUrl', COALESCE(p.photo_variants -> 0 ->> 'thumbnailUrl', p.photo_url)
              )) as items,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'storeId', f.store_id,
                  'storeName', s.name,
                  'status', f.status,
                  'preparedAt', f.prepared_at,
                  'preparedBy', f.prepared_by,
                  'deliveredAt', f.delivered_at,
                  'deliveredBy', f.delivered_by
                ) ORDER BY s.name ASC)
                FROM mart_order_store_fulfilments f
                JOIN mart_stores s ON s.id = f.store_id
                WHERE f.order_id = o.id
              ), '[]') as "storeFulfilments",
              COALESCE((
                SELECT json_agg(json_build_object(
                  'productName', a.product_name,
                  'unit', a.unit,
                  'previousQuantity', a.previous_quantity,
                  'deliveredQuantity', a.delivered_quantity,
                  'removedQuantity', a.removed_quantity,
                  'removedAmount', a.removed_amount::float,
                  'reason', a.reason,
                  'adjustedByName', a.adjusted_by_name,
                  'createdAt', a.created_at
                ) ORDER BY a.created_at ASC)
                FROM mart_order_item_adjustments a
                WHERE a.order_id = o.id
              ), '[]') as "adjustments"`;

// Shared IST-window builder for the analytics summaries. Mirrors the windowing
// used by the funnel/lead utilities so KPI cards agree with the rest of the
// backend reports.
//
// `column` lets callers window on a different timestamp (e.g. delivered_at),
// `dateBasis: 'browse'` windows on the date the order belongs to in the hub
// (scheduled slot / delivery / terminal event), and `startIndex` keeps
// placeholder numbering correct when the caller has already bound earlier
// parameters in the same statement.
export const normalizeAnalyticsStoreIds = (storeId?: string | string[] | null) =>
  Array.isArray(storeId) ? storeId.filter(Boolean) : storeId ? [storeId] : [];

export function buildOrderWindow(
  range: string,
  from?: string,
  to?: string,
  storeId?: string | string[] | null,
  opts?: { column?: string; startIndex?: number; dateBasis?: 'created' | 'browse'; includeFulfilmentStores?: boolean; activeScheduled?: boolean; deliveryPreference?: string },
): { where: string; clause: string; params: unknown[] } {
  if (range === 'custom' && (!from || !to)) {
    throw badRequest('Choose a valid custom date range');
  }
  const column = opts?.dateBasis === 'browse'
    ? ORDER_BROWSE_DATE_SQL
    : (opts?.column || 'o.created_at');
  const startIndex = opts?.startIndex || 1;
  const params: unknown[] = [];
  const clauses: string[] = [];
  const at = () => `$${startIndex + params.length}`;
  if (range === 'custom' && from && to) {
    clauses.push(`${column} >= ((${at()}::date)::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    params.push(from);
    clauses.push(`${column} < (((${at()}::date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    params.push(to);
  } else if (range === 'today') {
    clauses.push(`${column} >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`);
  } else if (range === '5d' || range === '7d' || range === '10d' || range === '30d') {
    const days = Number.parseInt(range, 10);
    clauses.push(`${column} >= ((date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') - (${days - 1}::int * INTERVAL '1 day'))`);
  } else if (range === 'last_month') {
    clauses.push(`${column} >= (date_trunc('month', (NOW() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '1 month') AT TIME ZONE 'Asia/Kolkata')`);
    clauses.push(`${column} < (date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`);
  }
  if (opts?.activeScheduled) {
    clauses.push(`o.delivery_preference = 'scheduled' AND o.status NOT IN ('delivered','cancelled','failed_delivery','terminated')`);
  } else if (opts?.deliveryPreference) {
    clauses.push(`o.delivery_preference = ${at()}`);
    params.push(opts.deliveryPreference);
  }
  const storeIds = normalizeAnalyticsStoreIds(storeId);
  if (storeIds.length) {
    if (opts?.includeFulfilmentStores) {
      const storeParam = at();
      clauses.push(`(o.store_id = ANY(${storeParam}::uuid[]) OR EXISTS (
        SELECT 1 FROM mart_order_store_fulfilments f
        WHERE f.order_id = o.id AND f.store_id = ANY(${storeParam}::uuid[])
      ))`);
    } else {
      clauses.push(`o.store_id = ANY(${at()}::uuid[])`);
    }
    params.push(storeIds);
  }
  const clause = clauses.join(' AND ');
  return { where: clause ? `WHERE ${clause}` : '', clause, params };
}

export interface OrderListFilters {
  storeId?: string | string[];
  status?: string;
  deliveryPreference?: string;
  phone?: string;
  search?: string;
  limit?: number;
  offset?: number;
  viewerStoreId?: string | null;
  restrictItems?: boolean;
  range?: string;
  from?: string;
  to?: string;
  dateBasis?: 'created' | 'browse';
  activeScheduled?: boolean;
  includeFulfilmentStores?: boolean;
  orderSource?: 'ONLINE' | 'HUB_POS';
}

export interface OrderListCounts {
  total: number;
  filteredTotal: number;
  statusCounts: Record<string, number>;
  scheduledCount: number;
}

interface OrderListWhereOptions {
  includeStatus?: boolean;
  includeDate?: boolean;
  includeDeliveryPreference?: boolean;
  includeSearch?: boolean;
  activeScheduledOnly?: boolean;
}

export class OrderService {
  private static buildOrderListWhere(
    filters?: OrderListFilters,
    options: OrderListWhereOptions = {},
  ): { where: string; params: unknown[]; nextIndex: number } {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let i = 1;

    const storeIds = normalizeAnalyticsStoreIds(filters?.storeId);
    if (storeIds.length) {
      const storeParam = `$${i++}`;
      if (filters?.includeFulfilmentStores) {
        conditions.push(`(o.store_id = ANY(${storeParam}::uuid[]) OR EXISTS (
          SELECT 1 FROM mart_order_store_fulfilments f
          WHERE f.order_id = o.id AND f.store_id = ANY(${storeParam}::uuid[])
        ))`);
      } else {
        conditions.push(`o.store_id = ANY(${storeParam}::uuid[])`);
      }
      params.push(storeIds);
    }
    if (filters?.phone) {
      conditions.push(`(o.guest_phone = $${i} OR o.customer_id = (SELECT id FROM mart_customers WHERE phone = $${i} LIMIT 1))`);
      params.push(filters.phone);
      i++;
    }

    if (filters?.activeScheduled && options.activeScheduledOnly !== false) {
      conditions.push(`o.delivery_preference = 'scheduled' AND o.status NOT IN ('delivered','cancelled','failed_delivery','terminated')`);
    } else if (options.includeDeliveryPreference !== false && filters?.deliveryPreference) {
      conditions.push(`o.delivery_preference = $${i++}`);
      params.push(filters.deliveryPreference);
    }

    if (options.includeStatus !== false && filters?.status) {
      conditions.push(`o.status = $${i++}`);
      params.push(filters.status);
    }
    if (filters?.orderSource) {
      conditions.push(`o.order_source = $${i++}`);
      params.push(filters.orderSource);
    }

    if (options.includeSearch !== false && filters?.search?.trim()) {
      // Staff correcting a delivery know either the order number or the mobile
      // number, so one box covers both. The phone match strips punctuation and
      // a leading 91 so "+91 98765 43210" still finds the stored 10-digit value.
      // POS bills may also be looked up by invoice number.
      const term = filters.search.trim();
      let digits = term.replace(/\D/g, '');
      if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(-10);

      const pattern = `%${term}%`;
      const clauses = [
        `o.order_number ILIKE $${i}`,
        `o.id::text ILIKE $${i + 1}`,
        `o.invoice_number ILIKE $${i}`,
        `o.guest_name ILIKE $${i}`,
        `o.guest_address ILIKE $${i}`,
      ];
      params.push(pattern, pattern);
      i += 2;
      if (digits) {
        clauses.push(`regexp_replace(o.guest_phone, '\\D', '', 'g') LIKE $${i}`);
        params.push(`%${digits}%`);
        i += 1;
      }
      conditions.push(`(${clauses.join(' OR ')})`);
    }

    if (options.includeDate !== false && filters?.range && filters.range !== 'all') {
      const window = buildOrderWindow(
        filters.range,
        filters.from,
        filters.to,
        null,
        { dateBasis: filters.dateBasis ?? 'browse', startIndex: i },
      );
      if (window.clause) {
        conditions.push(window.clause);
        params.push(...window.params);
        i += window.params.length;
      }
      if (filters.range === 'today') {
        conditions.push(`NOT (o.delivery_preference = 'scheduled' AND o.status NOT IN ('delivered','cancelled','failed_delivery','terminated') AND o.scheduled_for >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day')`);
      }
    }

    return {
      where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
      params,
      nextIndex: i,
    };
  }

  // Generate sequential order number MART-001, MART-002 etc
  private static generateOrderNumber(): string {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(2);
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rand = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    return `MRT${yy}${mm}${dd}${rand}`;
  }

  static async create(data: CreateOrderDto) {
    if (data.campaignId && data.couponCodeUsed) {
      throw badRequest('Select either an offer or a coupon code, not both');
    }
    if (data.referralCreditId && hasDiscountStack({
      campaignId: data.campaignId, couponCode: data.couponCodeUsed, referralCreditId: data.referralCreditId,
    })) {
      throw badRequest(REFERRAL_DISCOUNT_EXCLUSIVITY_ERROR);
    }
    if (data.referralCreditId && !data.customerId) {
      throw forbidden('Sign in with the ordering phone number to redeem a referral reward');
    }
    const effectiveZone = data.zoneId ? await ZoneService.getEffectiveSettings(data.zoneId) : null;
    if (data.zoneId && (!effectiveZone || !effectiveZone.zone.isActive || effectiveZone.zone.primaryStoreId !== data.storeId)) {
      throw badRequest('Selected delivery zone is unavailable');
    }
    const settings = effectiveZone?.settings ?? await SettingsService.getPublic(data.storeId);
    const onDemandEnabled = settings.on_demand_enabled === 'true';
    const deliveryCharge = parseFloat(settings.delivery_charge || '0');
    const freeAbove = parseFloat(settings.free_delivery_above || '0');
    const minOrderAmount = parseFloat(settings.min_order_amount || '0');
    const enforceInventoryAvailability = settings.inventory_tracking === 'true'
      && settings.auto_out_of_stock === 'on_zero';

    // Normalize phone once so leads, orders, and funnels all match
    const cleanPhone = normalizeCustomerPhone(data.guestPhone);
    if (!isValidCustomerPhone(cleanPhone)) throw badRequest('Enter a valid 10-digit mobile number');

    // The token is a guest's only credential for reading their order without an
    // account, so it must be unguessable and unique per order.
    const trackingToken = uuidv4();

    // Retry on order number collision (extremely rare but safe)
    let orderNumber = this.generateOrderNumber();
    const existing = await query(`SELECT 1 FROM mart_orders WHERE order_number = $1`, [orderNumber]);
    if (existing.rows.length > 0) orderNumber = this.generateOrderNumber();

    return transaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [data.idempotencyKey]);
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`customer-order:${cleanPhone}`]);
      const prior = await client.query(
        `SELECT id, order_number as "orderNumber", subtotal::float, delivery_charge::float as "deliveryCharge",
                campaign_discount::float as "campaignDiscount",
                item_savings::float as "itemSavings", free_delivery_saving::float as "freeDeliverySaving",
                total::float, tracking_token as "trackingToken"
         FROM mart_orders WHERE idempotency_key = $1`,
        [data.idempotencyKey]
      );
      if (prior.rows[0]) {
        // An idempotent retry must hand back the token already stored on the
        // order; minting a second one would silently break the guest's first.
        return {
          ...prior.rows[0],
          orderId: prior.rows[0].id,
          trackingToken: prior.rows[0].trackingToken,
          storeName: data.storeName || 'Gokez Mart',
          duplicate: true,
        };
      }

      // The customer and campaign are resolved within this transaction. The
      // client may name a campaign, but it never supplies the final discount.
      await client.query(
        `INSERT INTO mart_customers (id, phone, name, address, order_count, total_spent)
         VALUES (gen_random_uuid(), $1, NULLIF($2, 'Customer'), $3, 0, 0)
         ON CONFLICT (phone) DO UPDATE SET
           name = COALESCE(mart_customers.name, EXCLUDED.name),
           address = COALESCE(NULLIF(btrim(EXCLUDED.address), ''), mart_customers.address),
           updated_at = NOW()`,
        [cleanPhone, data.guestName, data.guestAddress]
      );

      const customerResult = await client.query(
        `SELECT id FROM mart_customers WHERE phone = $1`, [cleanPhone]
      );
      const customerId = customerResult.rows[0]?.id || null;
      const attributionResult = data.funnelSessionId
        ? await client.query(
          `SELECT s.session_id, s.visitor_id, s.source, s.medium, s.utm_campaign, s.qr_code_id,
                  v.first_source, v.first_medium, v.first_campaign, v.first_qr_code_id,
                  v.last_source, v.last_medium, v.last_campaign, v.last_qr_code_id
           FROM mart_funnel_sessions s
           LEFT JOIN mart_visitor_attribution v ON v.visitor_id = s.visitor_id
           WHERE s.session_id = $1`,
          [data.funnelSessionId]
        )
        : { rows: [] as Array<Record<string, string | null>> };
      const attribution = attributionResult.rows[0];
      if ((data.campaignId || data.couponCodeUsed) && data.customerId !== customerId) {
        throw forbidden('Sign in with the ordering phone number to redeem this offer');
      }
      if (data.referralCreditId && (!customerId || data.customerId !== customerId)) {
        throw forbidden('Sign in with the ordering phone number to redeem this referral reward');
      }

      // A guest's address lands in the same address book a logged-in customer
      // uses, keyed to the same customer row (the phone-derived one above). When
      // that phone later verifies an OTP, listAddresses serves this row back, so
      // a guest returning as a logged-in shopper finds their address instead of
      // retyping it. Default is claimed only if it is the very first address on
      // the account; identical addresses are not duplicated.
      if (customerId && data.guestAddress?.trim()) {
        await client.query(
          `INSERT INTO mart_customer_addresses (customer_id, label, address_line, latitude, longitude, is_default)
           SELECT $1, $2, $3, $4, $5,
                  NOT EXISTS (SELECT 1 FROM mart_customer_addresses WHERE customer_id = $1)
           WHERE NOT EXISTS (
             SELECT 1 FROM mart_customer_addresses
             WHERE customer_id = $1 AND lower(trim(address_line)) = lower(trim($3))
           )`,
          [customerId, data.guestAddressLabel || 'Home', data.guestAddress.trim(), data.latitude ?? null, data.longitude ?? null]
        );
      }

      // Capture the shopper in the lead funnel. A guest who never touched the
      // OTP flow has no mart_customer_leads row, so their order would be
      // invisible there even though LEAD_BASE already matches orders by
      // guest_phone. Seed the lead with otp_request_count = 0 so the admin table
      // never mistakes a checkout for an OTP request, and set the windowing
      // timestamps (NOT NULL, filtered on by the funnel) to the checkout moment
      // so the guest lands on their own day.
      if (customerId && cleanPhone) {
        await client.query(
          `INSERT INTO mart_customer_leads (phone, customer_id, otp_request_count, first_otp_requested_at, last_otp_requested_at)
           VALUES ($1, $2, 0, NOW(), NOW())
           ON CONFLICT (phone) DO UPDATE SET
             customer_id = COALESCE(mart_customer_leads.customer_id, EXCLUDED.customer_id),
             updated_at = NOW()`,
          [cleanPhone, customerId]
        );
      }

      const productIds = new Set<string>();
      const resolvedItems: OrderItem[] = [];
      const onDemandLeadMinutes: number[] = [];
      const bundleComponentsByProduct = new Map<string, Array<{
        productId: string; name: string; unit: string; quantity: number;
      }>>();
      for (const item of data.items) {
        if (productIds.has(item.productId)) throw badRequest('Each product can only be included once per order');
        productIds.add(item.productId);
        const sourceStoreId = item.sourceStoreId || data.storeId;
        if (effectiveZone && !effectiveZone.zone.stores?.some(store => store.id === sourceStoreId)) {
          throw badRequest('An item is assigned to a store outside the selected delivery zone');
        }
        const product = await client.query(
            `SELECT p.name, p.category_id as "categoryId", c.slug as "categorySlug", c.name as "categoryName",
              p.is_bundle as "isBundle", sp.price::float AS price,
              sp.discount_percent::float AS "discountPercent", sp.unit,
              sp.weight_options as "weightOptions",
              sp.is_available as "isAvailable", sp.availability_status as "availabilityStatus",
              sp.is_on_demand as "isOnDemand", sp.deliver_in_amount as "deliverInAmount", sp.deliver_in_unit as "deliverInUnit"
           FROM mart_store_products sp
           JOIN mart_products p ON p.id = sp.product_id
           LEFT JOIN mart_categories c ON c.id = p.category_id
           WHERE sp.store_id = $1 AND sp.product_id = $2
           FOR SHARE OF sp, p`,
          [sourceStoreId, item.productId]
        );
        const catalogItem = product.rows[0] as {
          name: string; categoryId: string | null; isBundle: boolean; price: number; discountPercent: number; unit: string;
          weightOptions: Array<{ label: string; price: number; discountPercent?: number; approxWeight?: string | null }> | null;
          isAvailable: boolean; availabilityStatus: string;
          isOnDemand: boolean; deliverInAmount: number | null; deliverInUnit: 'hours' | 'days' | null;
          categorySlug?: string | null; categoryName?: string | null;
        } | undefined;
        const selectedOption = item.unit !== catalogItem?.unit
          ? catalogItem?.weightOptions?.find(option => option.label === item.unit) || null
          : null;
        if (!catalogItem || (item.unit !== catalogItem.unit && !selectedOption) || (enforceInventoryAvailability
          && (!catalogItem.isAvailable || catalogItem.availabilityStatus !== 'available'))) {
          throw badRequest('One or more products are unavailable or have changed');
        }
        if (selectedOption) {
          const optionBaseUnit = parseSellingUnit(item.unit).baseUnit;
          const primaryBaseUnit = parseSellingUnit(catalogItem.unit).baseUnit;
          if (optionBaseUnit !== primaryBaseUnit) throw badRequest('One or more products are unavailable or have changed');
        }
        const basePrice = selectedOption ? selectedOption.price : catalogItem.price;
        const discountPercent = selectedOption ? (selectedOption.discountPercent || 0) : catalogItem.discountPercent;
        const effectivePrice = discountPercent > 0
          ? Math.round(basePrice * (1 - discountPercent / 100))
          : basePrice;
        const clientPrice = Number(item.price);
        const priceChanged = Number.isFinite(clientPrice) && Math.abs(clientPrice - effectivePrice) > 0.005;
        const available = !enforceInventoryAvailability
          || (catalogItem.isAvailable && catalogItem.availabilityStatus === 'available');
        if (catalogItem.isBundle) {
          const components = await client.query(
            `SELECT bc.component_product_id as "productId", p.name,
                    COALESCE(bc.deduction_unit, sp.unit) as unit, bc.quantity::float as quantity,
                    sp.is_available as "isAvailable", sp.availability_status as "availabilityStatus"
             FROM mart_bundle_components bc
             JOIN mart_store_products sp
               ON sp.store_id = bc.store_id AND sp.product_id = bc.component_product_id
             JOIN mart_products p ON p.id = bc.component_product_id
             WHERE bc.store_id = $1 AND bc.bundle_product_id = $2
             FOR SHARE`,
            [sourceStoreId, item.productId]
          );
          if (components.rows.length < 2) throw badRequest('This combo is no longer available');
          const componentRows = components.rows as Array<{
            productId: string; name: string; unit: string; quantity: number;
            isAvailable: boolean; availabilityStatus: string;
          }>;
          if (enforceInventoryAvailability && componentRows.some(component =>
            !component.isAvailable || component.availabilityStatus !== 'available'
          )) throw badRequest('This combo is no longer available');
          bundleComponentsByProduct.set(item.productId, componentRows);
        }
        const onDemand = isOnDemandProduct(catalogItem);
        if (onDemand && !onDemandEnabled) {
          throw badRequest('On demand delivery is currently unavailable');
        }
        if (onDemand && (!Number.isInteger(catalogItem.deliverInAmount) || catalogItem.deliverInAmount! < 1
          || catalogItem.deliverInAmount! > 365 || !catalogItem.deliverInUnit)) {
          throw badRequest('Choose a delivery time in hours or days for on-demand products');
        }
        resolvedItems.push({
          productId: item.productId,
          sourceStoreId,
          productName: catalogItem.name,
          categoryId: catalogItem.categoryId,
          unit: item.unit,
          price: effectivePrice,
          mrp: basePrice,
          quantity: item.quantity,
          clientPrice: Number.isFinite(clientPrice) ? clientPrice : undefined,
          priceChanged,
          available,
          isOnDemand: onDemand,
          deliverInAmount: catalogItem.deliverInAmount,
          deliverInUnit: catalogItem.deliverInUnit,
        });
        if (onDemand) {
          const unitMinutes = catalogItem.deliverInUnit === 'days' ? 24 * 60 : 60;
          onDemandLeadMinutes.push(catalogItem.deliverInAmount! * unitMinutes);
        }
      }
      // Quantity-level availability/shortage handling. Overselling is allowed
      // when auto_out_of_stock is off; otherwise the order must fit the recorded
      // stock. Bundles are checked against their component stock.
      if (settings.inventory_tracking === 'true') {
        for (const item of resolvedItems) {
          const sourceStoreId = item.sourceStoreId || data.storeId;
          const stockRows = await client.query(
            `SELECT CASE WHEN sp.stock_quantity IS NULL THEN NULL ELSE GREATEST(0, sp.stock_quantity::float - COALESCE(sp.reserved_stock::float, 0)) END AS "availableStock", sp.stock_unit
               FROM mart_store_products sp
              WHERE sp.product_id = $1 AND sp.store_id = $2
              FOR UPDATE OF sp`,
            [item.productId, sourceStoreId]
          );
          const stockRow = stockRows.rows[0];
          if (stockRow && stockRow.availableStock !== null && stockRow.stock_unit) {
            const { deductionPerQty, baseUnit } = parseSellingUnit(item.unit);
            if (baseUnit === stockRow.stock_unit) {
              const requested = deductionPerQty * item.quantity;
              if (stockRow.availableStock < requested) {
                if (enforceInventoryAvailability) {
                  throw badRequest(`Insufficient stock for ${item.productName}`);
                }
                console.warn(`[inventory] shortage for ${item.productName}: requested ${requested}, available ${stockRow.availableStock}`);
              }
            }
          }

          const components = bundleComponentsByProduct.get(item.productId);
          if (components?.length) {
            for (const component of components) {
              const componentRows = await client.query(
                `SELECT CASE WHEN sp.stock_quantity IS NULL THEN NULL ELSE GREATEST(0, sp.stock_quantity::float - COALESCE(sp.reserved_stock::float, 0)) END AS "availableStock", sp.stock_unit
                   FROM mart_store_products sp
                  WHERE sp.product_id = $1 AND sp.store_id = $2
                  FOR UPDATE OF sp`,
                [component.productId, sourceStoreId]
              );
              const componentStock = componentRows.rows[0];
              if (componentStock && componentStock.availableStock !== null && componentStock.stock_unit) {
                const { deductionPerQty, baseUnit } = parseSellingUnit(component.unit);
                if (baseUnit === componentStock.stock_unit) {
                  const requested = deductionPerQty * component.quantity * item.quantity;
                  if (componentStock.availableStock < requested) {
                    if (enforceInventoryAvailability) {
                      throw badRequest(`Insufficient stock for ${component.name}`);
                    }
                    console.warn(`[inventory] shortage for ${component.name}: requested ${requested}, available ${componentStock.availableStock}`);
                  }
                }
              }
            }
          }
        }
      }

      const subtotal = resolvedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
      // Item-level discount = list price minus the effective price the customer
      // paid, summed across lines. Only counts lines where the list price is
      // genuinely higher, so an undiscounted item contributes zero.
      const itemSavings = resolvedItems.reduce(
        (sum, item) => sum + Math.max(0, (item.mrp ?? item.price) - item.price) * item.quantity,
        0
      );

      // The store's minimum order (set by the store admin in Settings) is
      // enforced here so it cannot be bypassed with a direct API call. The
      // storefront has its own guard, but that copy is advisory. Compared to
      // the pre-discount item subtotal, which is what the storefront shows.
      if (minOrderAmount > 0 && subtotal < minOrderAmount) {
        throw badRequest(`Minimum order amount is ₹${minOrderAmount}. Add ₹${Math.ceil(minOrderAmount - subtotal)} more to place this order.`);
      }

      // Referral credits are validated with a row lock inside the order
      // transaction, never from client-supplied amounts. Campaign/coupon logic
      // below is deliberately unchanged; referral rewards never stack with it.
      let referralCreditAmount = 0;
      if (data.referralCreditId) {
        const referralCredit = await ReferralService.validateCreditForOrder(
          client, data.customerId!, data.referralCreditId, subtotal
        );
        referralCreditAmount = Number(referralCredit.amount) || 0;
      }

      let campaign: any = null;
      if (data.campaignId || data.couponCodeUsed) {
        const campaignResult = await client.query(
          data.campaignId
            ? `SELECT * FROM mart_campaigns WHERE id = $1 FOR UPDATE`
            : `SELECT * FROM mart_campaigns WHERE coupon_code = $1 FOR UPDATE`,
          [data.campaignId || data.couponCodeUsed!.trim().toUpperCase()]
        );
        campaign = campaignResult.rows[0];
        const now = new Date();
        if (!campaign) throw badRequest('Campaign is no longer eligible for this order');
        if (!['active', 'scheduled'].includes(campaign.status) ||
          (campaign.status === 'scheduled' && (!campaign.valid_from || new Date(campaign.valid_from) > now)) ||
            (campaign.store_id && campaign.store_id !== data.storeId) ||
            (campaign.valid_from && new Date(campaign.valid_from) > now) ||
            (campaign.valid_until && new Date(campaign.valid_until) < now) ||
            (campaign.usage_limit && campaign.usage_count >= campaign.usage_limit)) {
          throw badRequest('Campaign is no longer eligible for this order');
        }
        if (data.campaignId && campaign.coupon_code) {
          throw badRequest('Enter the coupon code to redeem this campaign');
        }
        const zoneScope = await client.query(
          `SELECT EXISTS (SELECT 1 FROM mart_campaign_zones WHERE campaign_id = $1) AS scoped,
                  EXISTS (SELECT 1 FROM mart_campaign_zones WHERE campaign_id = $1 AND zone_id = $2::uuid) AS applies`,
          [campaign.id, data.zoneId || null]
        ) as { rows: Array<{ scoped: boolean; applies: boolean }> };
        if (zoneScope.rows[0]?.scoped && !zoneScope.rows[0]?.applies) {
          throw badRequest('Campaign is not available in this delivery zone');
        }
        if (campaign.requires_scheduled_delivery && data.deliveryPreference !== 'scheduled') {
          throw badRequest('This coupon is only valid with scheduled delivery. Choose a next-day delivery slot to use it.');
        }
        const categoryScope = await client.query(
          `SELECT cc.category_id, mc.name
             FROM mart_campaign_categories cc
             LEFT JOIN mart_categories mc ON mc.id = cc.category_id
            WHERE cc.campaign_id = $1
            ORDER BY mc.name`,
          [campaign.id]
        ) as { rows: Array<{ category_id: string; name: string | null }> };
        const scopedCategoryIds = new Set(categoryScope.rows.map(row => row.category_id));
        const categoryNames = categoryScope.rows.map(row => row.name).filter(Boolean).join(', ');
        if (scopedCategoryIds.size > 0 && !resolvedItems.some(item => item.categoryId && scopedCategoryIds.has(item.categoryId))) {
          throw badRequest(`Add an item from ${categoryNames || 'an eligible category'} to use this coupon`);
        }
        campaign.categorySubtotal = scopedCategoryIds.size > 0
          ? resolvedItems.reduce((sum, item) => sum + (item.categoryId && scopedCategoryIds.has(item.categoryId) ? item.price * item.quantity : 0), 0)
          : subtotal;
        const minOrderMet = campaign.categorySubtotal >= Number(campaign.min_order_amount);
        if (!minOrderMet) {
          const scope = categoryNames ? ` in ${categoryNames}` : '';
          const minimumScope = categoryNames ? ' for these categories' : '';
          throw badRequest(`Add ₹${Number(campaign.min_order_amount) - campaign.categorySubtotal} more${scope} to use this coupon (minimum order ₹${Number(campaign.min_order_amount)}${minimumScope})`);
        }

        const eligibilityType = campaign.eligibility_type || (campaign.new_customers_only ? 'first_order' : 'all');
        if (eligibilityType === 'first_order') {
          const priorOrders = await client.query(
            `SELECT COUNT(*)::int AS count FROM mart_orders
             WHERE guest_phone = $1 AND status NOT IN ('cancelled', 'terminated', 'failed_delivery')`,
            [cleanPhone]
          );
          if (!campaign.allow_redemption_until_used && priorOrders.rows[0].count > 0) {
            throw forbidden('This offer is only for first-time customers');
          }
        }
        if (eligibilityType === 'inactive_customers') {
          const priorDelivery = await client.query(
            `SELECT MAX(updated_at) AS last_order_at FROM mart_orders
             WHERE customer_id = $1 AND status = 'delivered'`,
            [customerId]
          );
          const lastOrderAt = priorDelivery.rows[0]?.last_order_at;
          const cutoff = new Date(now.getTime() - Number(campaign.inactive_days) * 24 * 60 * 60 * 1000);
          if (!lastOrderAt || new Date(lastOrderAt) > cutoff) {
            throw badRequest(`This offer is for customers inactive for ${campaign.inactive_days} days`);
          }
        }
        if (eligibilityType === 'targeted_customers') {
          const target = await client.query(
            `SELECT 1 FROM mart_campaign_targets WHERE campaign_id = $1 AND customer_id = $2`,
            [campaign.id, customerId]
          );
          if (!target.rows[0]) throw badRequest('This offer is not available for this customer');
        }
        const useCount = await client.query(
          `SELECT COUNT(*)::int as count FROM mart_campaign_uses
           WHERE campaign_id = $1 AND customer_id = $2 AND reversed_at IS NULL`,
          [campaign.id, customerId]
        );
        if (useCount.rows[0].count >= campaign.per_customer_limit) {
          throw badRequest('Campaign use limit reached for this customer');
        }
      }

      const campaignDiscount = campaign
        ? campaignDiscountAmount(campaign, campaign.categorySubtotal ?? subtotal)
        : 0;
      // freeAbove = 0 means the store has no free-delivery threshold, so the
      // delivery charge still applies. Without this guard `subtotal >= 0` would
      // waive delivery for every order.
      const actualDelivery = campaign?.discount_type === 'free_delivery' || (freeAbove > 0 && subtotal >= freeAbove) ? 0 : deliveryCharge;
      const referralDiscountAmount = data.referralCreditId
        ? referralDiscount(referralCreditAmount, Math.max(0, subtotal - campaignDiscount))
        : 0;
      const total = Math.ceil(Math.max(0, subtotal + actualDelivery - campaignDiscount - referralDiscountAmount));
      // Delivery fee the customer avoided (either through the free-delivery
      // threshold or a free-delivery offer). Stored so the receipt can show the
      // full "you saved" figure without needing the store's live settings.
      const freeDeliverySaving = actualDelivery === 0 && deliveryCharge > 0 ? deliveryCharge : 0;

      // Whether the store is trading is decided here, on the server, inside the
      // same transaction as the insert. The storefront already shows the customer
      // a closed-store notice, but that copy is advisory: a client-supplied flag
      // would be forgeable, and a device with the wrong clock or timezone would
      // disagree with the schedule. The order record is the accountable copy.
      //
      // A closed store never blocks checkout. Both store columns and the setting
      // are read together because store_open is a manual override that wins over
      // the posted hours, and the two produce different reasons.
      const closureRows = await client.query(
        `SELECT s.opening_hours, sv.value AS store_open,
          cf.value AS store_closed_from, cu.value AS store_closed_until
           FROM mart_stores s
           LEFT JOIN mart_settings sv ON sv.store_id = s.id AND sv.key = 'store_open'
           LEFT JOIN mart_settings cf ON cf.store_id = s.id AND cf.key = 'store_closed_from'
           LEFT JOIN mart_settings cu ON cu.store_id = s.id AND cu.key = 'store_closed_until'
          WHERE s.id = $1`,
        [data.storeId]
      );
      const closure = closureRows.rows[0];
      const effectiveHours = effectiveZone?.zone.openingHours ?? closure?.opening_hours;
      const openState = evaluateStoreOpen(
        effectiveHours as never,
        effectiveZone ? settings.store_open : closure?.store_open,
        new Date(),
        {
          from: effectiveZone ? settings.store_closed_from : closure?.store_closed_from,
          until: effectiveZone ? settings.store_closed_until : closure?.store_closed_until,
        },
      );

      // A scheduled delivery is a non-exclusive customer preference, not an
      // appointment. The timestamp must still be a valid future 30-minute IST
      // window inside published store hours.
      const requestedSchedule = data.scheduledFor ? new Date(data.scheduledFor) : null;
      if (data.deliveryPreference === 'scheduled' && (!requestedSchedule || !isValidScheduledDelivery(effectiveHours, requestedSchedule))) {
        throw badRequest('Choose an available delivery time today or tomorrow');
      }
      if (campaign?.requires_scheduled_delivery && (!requestedSchedule || !isNextDayIst(requestedSchedule))) {
        throw badRequest('This coupon is only valid for next-day scheduled delivery');
      }
      if (campaign?.exclude_first_hour_after_open && requestedSchedule && isWithinFirstOpeningHour(effectiveHours, requestedSchedule)) {
        throw badRequest('This coupon is not valid during the first hour after the store opens');
      }
      const scheduledFor = data.deliveryPreference === 'scheduled'
        ? requestedSchedule
        : openState.nextOpenAt;
      const scheduledAt = scheduledFor ? new Date(scheduledFor) : null;
      const creationTime = new Date((await client.query('SELECT NOW() AS now')).rows[0].now);
      const selectedMinutes = data.deliveryPreference === 'within_30' ? 30
        : data.deliveryPreference === 'within_60' ? 60
        : data.deliveryPreference === 'within_15' || !data.deliveryPreference ? 15 : null;
      let promisedDeliveryAt = data.deliveryPreference === 'scheduled'
        ? scheduledAt
        : selectedMinutes ? new Date(creationTime.getTime() + selectedMinutes * 60 * 1000) : null;
      if (onDemandLeadMinutes.length) {
        const maxLeadMinutes = Math.max(...onDemandLeadMinutes);
        const onDemandPromise = new Date(creationTime.getTime() + maxLeadMinutes * 60 * 1000);
        if (!promisedDeliveryAt || onDemandPromise > promisedDeliveryAt) {
          promisedDeliveryAt = onDemandPromise;
        }
      }
      const cancellationWindowEndsAt = data.deliveryPreference === 'scheduled' && scheduledAt
        ? new Date(scheduledAt.getTime() - 30 * 60 * 1000)
        : null;
      // A future scheduled delivery is already inside a published opening
      // window, so it must not enter the after-hours confirmation flow. That
      // flow remains for immediate delivery requests made while the store is
      // closed.
      const placedOutsideHours = data.deliveryPreference !== 'scheduled' && !openState.isOpen;
      const closedReason = placedOutsideHours ? openState.closedReason : null;

      // Create order
      const orderId = uuidv4();
      await client.query(
        `INSERT INTO mart_orders
           (id, order_number, store_id, customer_id, guest_name, guest_phone, guest_address, delivery_latitude, delivery_longitude,
            subtotal, delivery_charge, total, payment_method, notes,
            delivery_preference, delivery_note, fulfilled_by,
            campaign_id, campaign_discount, coupon_code_used, idempotency_key,
            item_savings, free_delivery_saving,
            placed_outside_hours, closed_reason, scheduled_for, tracking_token,
            promised_delivery_at, cancellation_window_ends_at,
            funnel_session_id, funnel_visitor_id, attribution_source, attribution_medium, attribution_campaign, attribution_qr_code_id,
             first_touch_source, first_touch_medium, first_touch_campaign, first_touch_qr_code_id,
             last_touch_source, last_touch_medium, last_touch_campaign, last_touch_qr_code_id,
             referral_credit_id, referral_discount)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45)`,
[orderId, orderNumber, data.storeId, customerId, data.guestName, cleanPhone,
          data.guestAddress, data.latitude ?? null, data.longitude ?? null, subtotal, actualDelivery, total,
         data.paymentMethod || null, data.notes || null,
         data.deliveryPreference || 'within_15',
         data.deliveryNote || 'Ring the bell',
         data.storeName || null,
        campaign?.id || null, campaignDiscount, campaign?.coupon_code || null, data.idempotencyKey,
        itemSavings, freeDeliverySaving,
        placedOutsideHours,
        closedReason,
        // A manual closure has no reopening time to promise, so it stays null
        // rather than carrying a guess the owner never made.
        scheduledFor,
        trackingToken,
        promisedDeliveryAt,
        cancellationWindowEndsAt,
        attribution?.session_id ?? null,
        attribution?.visitor_id ?? null,
        attribution?.source ?? null,
        attribution?.medium ?? null,
        attribution?.utm_campaign ?? null,
        attribution?.qr_code_id ?? null,
        attribution?.first_source ?? null,
        attribution?.first_medium ?? null,
        attribution?.first_campaign ?? null,
        attribution?.first_qr_code_id ?? null,
         attribution?.last_source ?? null,
         attribution?.last_medium ?? null,
         attribution?.last_campaign ?? null,
         attribution?.last_qr_code_id ?? null,
         data.referralCreditId || null,
         referralDiscountAmount]
       );

       if (data.referralCreditId) {
           await ReferralService.consumeCreditForOrder(client, data.customerId!, data.referralCreditId, orderId);
       }

       if (data.scheduledLabel) {
         await client.query(`UPDATE mart_orders SET scheduled_label = $1 WHERE id = $2`, [data.scheduledLabel, orderId]);
       }

      await client.query(
        `UPDATE mart_customers
         SET order_count = order_count + 1, total_spent = total_spent + $2, updated_at = NOW()
         WHERE id = $1`,
        [customerId, total]
      );

      // Create order items
      const fulfilmentStoreIds = new Set<string>();
      for (const item of resolvedItems) {
        const orderItemId = uuidv4();
        const sourceStoreId = item.sourceStoreId || data.storeId;
        fulfilmentStoreIds.add(sourceStoreId);
        await client.query(
          `INSERT INTO mart_order_items
             (id, order_id, store_id, product_id, product_name, unit, price, quantity, total)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [orderItemId, orderId, sourceStoreId, item.productId, item.productName, item.unit,
           item.price, item.quantity, item.price * item.quantity]
        );
        const components = bundleComponentsByProduct.get(item.productId) || [];
        for (const component of components) {
          await client.query(
            `INSERT INTO mart_order_item_bundle_components
               (order_item_id, component_product_id, product_name, unit, quantity_per_bundle)
             VALUES ($1,$2,$3,$4,$5)`,
            [orderItemId, component.productId, component.name, component.unit, component.quantity]
          );
        }
      }

      for (const storeId of fulfilmentStoreIds) {
        await client.query(
          `INSERT INTO mart_order_store_fulfilments (order_id, store_id)
           VALUES ($1, $2)
           ON CONFLICT (order_id, store_id) DO NOTHING`,
          [orderId, storeId]
        );
      }

      if (campaign) {
        // Snapshot the terms actually applied, so later edits to the campaign
        // can never rewrite what this customer was granted.
        const termsSnapshot = JSON.stringify({
          discount_type: campaign.discount_type,
          discount_value: campaign.discount_value,
          max_discount: campaign.max_discount,
          min_order_amount: campaign.min_order_amount,
          per_customer_limit: campaign.per_customer_limit,
          usage_limit: campaign.usage_limit,
          coupon_code: campaign.coupon_code || null,
          eligibility_type: campaign.eligibility_type || (campaign.new_customers_only ? 'first_order' : 'all'),
          allow_redemption_until_used: Boolean(campaign.allow_redemption_until_used),
          requires_scheduled_delivery: Boolean(campaign.requires_scheduled_delivery),
          store_id: campaign.store_id || null,
        });
        await client.query(
          `INSERT INTO mart_campaign_uses (campaign_id, customer_id, order_id, discount_applied, coupon_code_used, terms_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
          [campaign.id, customerId, orderId, campaignDiscount, campaign.coupon_code || null, termsSnapshot]
        );
        await client.query(`UPDATE mart_campaigns SET usage_count = usage_count + 1 WHERE id = $1`, [campaign.id]);
      }

      // Mark whatsapp_sent = true (frontend opens WhatsApp)
      await client.query(
        `UPDATE mart_orders SET whatsapp_sent = true WHERE id = $1`, [orderId]
      );

      // Close the cart funnel loop. This runs on the transaction's own client so
      // the conversion is atomic with the order: if anything above throws, this
      // rolls back too and the cart stays "abandoned" rather than being recorded
      // as an order that never existed.
      if (data.funnelSessionId) {
        await FunnelCartService.markConverted(data.funnelSessionId, orderId, client);
      }

      if (settings.inventory_tracking === 'true') {
        const reservationItems = resolvedItems.flatMap(item => {
          const components = bundleComponentsByProduct.get(item.productId);
          if (components?.length) {
            return components.map(component => ({
              productId: component.productId,
              quantity: item.quantity * component.quantity,
              sellingUnit: component.unit,
              storeId: item.sourceStoreId,
            }));
          }
          return [{
            productId: item.productId,
            quantity: item.quantity,
            sellingUnit: item.unit,
            storeId: item.sourceStoreId,
          }];
        });
        await InventoryService.reserveForOrder(orderId, data.storeId, reservationItems, client);
      }

      return {
        orderId,
        orderNumber,
        trackingToken,
        storeName: data.storeName || 'Gokez Mart',
        subtotal,
        deliveryCharge: actualDelivery,
        campaignDiscount,
        referralDiscount: referralDiscountAmount,
        itemSavings,
        freeDeliverySaving,
        total,
        items: resolvedItems.map(item => ({
          productId: item.productId,
          productName: item.productName,
          unit: item.unit,
          price: item.price,
          mrp: item.mrp ?? item.price,
          clientPrice: item.clientPrice,
          priceChanged: item.priceChanged,
          available: item.available,
          isOnDemand: item.isOnDemand,
          deliverInAmount: item.deliverInAmount ?? null,
          deliverInUnit: item.deliverInUnit ?? null,
          quantity: item.quantity,
          lineTotal: Math.round(item.price * item.quantity * 100) / 100,
        })),
        inventoryEnforced: enforceInventoryAvailability,
        scheduledLabel: data.scheduledLabel || null,
        promisedDeliveryAt: promisedDeliveryAt ? promisedDeliveryAt.toISOString() : null,
        whatsappMessage: this.buildWhatsAppMessage({
          orderNumber, guestName: data.guestName,
          guestPhone: data.guestPhone, // display format for WhatsApp
          guestAddress: data.guestAddress,
          items: resolvedItems, subtotal, deliveryCharge: actualDelivery,
          total, paymentMethod: data.paymentMethod || null,
          storeName: data.storeName || 'Gokez Mart',
          upiPhone: settings.upi_phone || '',
          upiId: settings.upi_id || '',
        }),
        // The store's own WhatsApp number, so the customer can reach the store
        // they ordered from. Empty when the store has not set one — never a
        // number belonging to somebody else.
        whatsappNumber: settings.whatsapp_number || '',
        duplicate: false,
      };
    });
  }

  static buildWhatsAppMessage(data: {
    orderNumber: string; guestName: string; guestPhone: string;
    guestAddress: string; items: OrderItem[]; subtotal: number;
    deliveryCharge: number; total: number; paymentMethod: string | null;
    storeName: string; upiPhone: string; upiId: string; zoneName?: string;
  }): string {
    const itemLines = data.items
      .map(i => `• ${i.productName} (${i.unit}) × ${i.quantity} — ₹${(i.price * i.quantity).toFixed(0)}`)
      .join('\n');

    const paymentLine = 'Payment: collect on delivery';

    const deliveryLine = data.deliveryCharge === 0
      ? 'Delivery: FREE 🎉'
      : `Delivery: ₹${data.deliveryCharge}`;

    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    const dateStr = now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });

    return `🛒 *New Order — ${data.orderNumber}*\n\n` +
      `👤 *${data.guestName}*\n` +
      `📱 ${data.guestPhone}\n` +
      `📍 ${data.guestAddress}\n` +
      (data.zoneName ? `🏘️ *Zone:* ${data.zoneName}\n` : ``) +
      `\n` +
      `*Items:*\n${itemLines}\n\n` +
      `${deliveryLine}\n` +
      `*Total: ₹${data.total.toFixed(0)}*\n\n` +
      `💳 *${paymentLine}*\n` +
      `🕐 *Ordered:* ${timeStr}, ${dateStr}`;
  }

  private static async getInventoryItemsForOrder(orderId: string, client?: any) {
    const db = client || { query };
    const result = await db.query(
      `SELECT product_id as "productId", store_id as "storeId", unit as "sellingUnit", SUM(quantity)::float AS quantity
       FROM (
        SELECT oi.product_id, oi.store_id, oi.unit, oi.quantity::numeric AS quantity
         FROM mart_order_items oi
         WHERE oi.order_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM mart_order_item_bundle_components bc WHERE bc.order_item_id = oi.id
           )
         UNION ALL
          SELECT bc.component_product_id AS product_id, oi.store_id, bc.unit,
                (oi.quantity * bc.quantity_per_bundle)::numeric AS quantity
         FROM mart_order_items oi
         JOIN mart_order_item_bundle_components bc ON bc.order_item_id = oi.id
         WHERE oi.order_id = $1
       ) inventory_items
       GROUP BY product_id, store_id, unit`,
      [orderId]
    );
     return result.rows as Array<{ productId: string; storeId: string | null; sellingUnit: string; quantity: number }>;
  }

  static async reverseCampaignRedemption(orderId: string, reason: string, client?: any): Promise<void> {
    const reverse = async (db: any) => {
      const reversed = await db.query(
        `UPDATE mart_campaign_uses
         SET reversed_at = NOW(), reversal_reason = $2
         WHERE order_id = $1 AND reversed_at IS NULL
         RETURNING campaign_id`,
        [orderId, reason]
      );
      for (const use of reversed.rows) {
        await db.query(
          `UPDATE mart_campaigns SET usage_count = GREATEST(usage_count - 1, 0), updated_at = NOW() WHERE id = $1`,
          [use.campaign_id]
        );
      }
    };
    if (client) return reverse(client);
    await transaction(reverse);
  }

  // One SQL pass over mart_orders for the hub's KPI cards (Dashboard, Analytics).
  // Every money/count figure is derived live from the order rows in the window —
  // nothing is read from materialised counters (mart_customers.order_count /
  // total_spent) that could drift when an order is cancelled or backfilled.
    static async getSummary(range = 'all', from?: string, to?: string, storeId?: string | string[] | null, opts?: { dateBasis?: 'created' | 'browse'; includeFulfilmentStores?: boolean; activeScheduled?: boolean; deliveryPreference?: string }) {
     const { where: baseWhere, params } = buildOrderWindow(range, from, to, storeId, {
       dateBasis: opts?.dateBasis,
       includeFulfilmentStores: opts?.includeFulfilmentStores,
       activeScheduled: opts?.activeScheduled,
       deliveryPreference: opts?.deliveryPreference,
     });
     // A delivered order always has a payment bucket, even when the stored
     // method is null, blank or a legacy value the hub no longer renders.
      const paymentMethod = `CASE LOWER(TRIM(COALESCE(o.payment_method, '')))
        WHEN 'cod' THEN 'cod'
        WHEN 'upi' THEN 'upi'
        WHEN 'phonepay' THEN 'phonepay'
        ELSE 'unknown'
      END`;
      const activeScheduledSql = `(o.delivery_preference = 'scheduled' AND o.status NOT IN ('delivered','cancelled','failed_delivery','terminated'))`;
      // Today's snapshot must not be polluted by scheduled orders that belong
      // to a future delivery slot — they are handled in the scheduled queue.
      const where = range === 'today' && !opts?.activeScheduled
        ? `${baseWhere}${baseWhere ? ' AND ' : 'WHERE '}NOT (o.delivery_preference = 'scheduled' AND o.status NOT IN ('delivered','cancelled','failed_delivery','terminated') AND o.scheduled_for >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day')`
        : baseWhere;
      const result = await query<{
       placed: number; pending: number; confirmed: number; delivered: number; cancelled: number;
       preparing: number; ready_to_pickup: number; out_for_delivery: number; picked_up: number;
       revenue: string | number; delivered_revenue: string | number;
       delivery_collected: string | number;
       free_deliveries: number; coupon_orders: number; coupon_amount: string | number;
        cod_count: number; cod_revenue: string | number;
        upi_count: number; upi_revenue: string | number;
        phonepay_count: number; phonepay_revenue: string | number;
        unknown_count: number; unknown_revenue: string | number;
        scheduled_value: string | number; scheduled_coupon_amount: string | number;
      }>(
       `SELECT COUNT(*)::int AS placed,
          COUNT(*) FILTER (WHERE o.status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE o.status = 'confirmed')::int AS confirmed,
          COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
          COUNT(*) FILTER (WHERE o.status IN ('cancelled','failed_delivery','terminated'))::int AS cancelled,
          COUNT(*) FILTER (WHERE o.status = 'preparing')::int AS preparing,
          COUNT(*) FILTER (WHERE o.status = 'ready_to_pickup')::int AS ready_to_pickup,
          COUNT(*) FILTER (WHERE o.status = 'out_for_delivery')::int AS out_for_delivery,
          COUNT(*) FILTER (WHERE o.status = 'picked_up')::int AS picked_up,
           COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0)::float AS revenue,
          COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0)::float AS delivered_revenue,
          COALESCE(SUM(o.delivery_charge) FILTER (WHERE o.status = 'delivered'), 0)::float AS delivery_collected,
          COUNT(*) FILTER (WHERE o.status = 'delivered' AND o.delivery_charge = 0)::int AS free_deliveries,
          COUNT(*) FILTER (WHERE o.status NOT IN ('cancelled','failed_delivery','terminated') AND (o.coupon_code_used IS NOT NULL OR o.campaign_id IS NOT NULL))::int AS coupon_orders,
          COALESCE(SUM(o.campaign_discount) FILTER (WHERE o.status NOT IN ('cancelled','failed_delivery','terminated')), 0)::float AS coupon_amount,
          COUNT(*) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'cod')::int AS cod_count,
          COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'cod'), 0)::float AS cod_revenue,
          COUNT(*) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'upi')::int AS upi_count,
          COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'upi'), 0)::float AS upi_revenue,
          COUNT(*) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'phonepay')::int AS phonepay_count,
          COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'phonepay'), 0)::float AS phonepay_revenue,
           COUNT(*) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'unknown')::int AS unknown_count,
           COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered' AND ${paymentMethod} = 'unknown'), 0)::float AS unknown_revenue,
           COALESCE(SUM(o.total) FILTER (WHERE ${activeScheduledSql}), 0)::float AS scheduled_value,
           COALESCE(SUM(o.campaign_discount) FILTER (WHERE ${activeScheduledSql}), 0)::float AS scheduled_coupon_amount
         FROM mart_orders o ${where}`,
       params
     );
    const row = result.rows[0];
    // Revenue = value of everything delivered in the window, net of offers
    // (o.total is already subtotal + delivery − campaign_discount). The window
    // uses the browse date when requested, so a scheduled order placed earlier
    // but delivered today counts today.
    const revenue = Number(row?.revenue ?? 0);
    const delivered = row?.delivered ?? 0;
    const deliveredRevenue = Number(row?.delivered_revenue ?? 0);
    return {
      placed: row?.placed ?? 0,
      pending: row?.pending ?? 0,
      confirmed: row?.confirmed ?? 0,
      delivered,
      cancelled: row?.cancelled ?? 0,
      preparing: row?.preparing ?? 0,
      readyToPickup: row?.ready_to_pickup ?? 0,
      outForDelivery: row?.out_for_delivery ?? 0,
      pickedUp: row?.picked_up ?? 0,
      revenue,
      avgOrderValue: delivered ? deliveredRevenue / delivered : 0,
      deliveryCollected: Number(row?.delivery_collected ?? 0),
      freeDeliveries: row?.free_deliveries ?? 0,
      couponOrders: row?.coupon_orders ?? 0,
      couponAmount: Number(row?.coupon_amount ?? 0),
      scheduledValue: Number(row?.scheduled_value ?? 0),
      scheduledCouponAmount: Number(row?.scheduled_coupon_amount ?? 0),
      paymentBreakdown: [
        { method: 'cod', count: row?.cod_count ?? 0, revenue: Number(row?.cod_revenue ?? 0) },
        { method: 'upi', count: row?.upi_count ?? 0, revenue: Number(row?.upi_revenue ?? 0) },
        { method: 'phonepay', count: row?.phonepay_count ?? 0, revenue: Number(row?.phonepay_revenue ?? 0) },
        { method: 'unknown', count: row?.unknown_count ?? 0, revenue: Number(row?.unknown_revenue ?? 0) },
      ],
    };
  }

  static async getOrderInsights(
    range: string,
    from: string | undefined,
    to: string | undefined,
    storeId: string | string[] | null,
    limit: number,
    offset: number,
    anchor: string,
    opts?: { includeFulfilmentStores?: boolean },
  ) {
    const { where, params } = buildOrderWindow(range, from, to, storeId, {
      dateBasis: 'browse',
      includeFulfilmentStores: opts?.includeFulfilmentStores,
    });
    const calendar = calendarWindow(range, from, to, anchor);
    const calendarParams = calendar ? [calendar.start, calendar.end] : [];
    const dateStart = params.length + 1;
    const byDayCte = `WITH by_day AS (
       SELECT (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date AS day,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
              COUNT(*) FILTER (WHERE o.status IN ('cancelled','failed_delivery','terminated'))::int AS cancelled,
              COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0)::float AS revenue
       FROM mart_orders o
       ${where}
       GROUP BY 1
     )`;
    const dailyCte = calendar
      ? `${byDayCte}, day_series AS (
           SELECT generate_series($${dateStart}::date, $${dateStart + 1}::date, INTERVAL '1 day')::date AS day
         ), daily AS (
           SELECT d.day,
                  COALESCE(b.total, 0)::int AS total,
                  COALESCE(b.delivered, 0)::int AS delivered,
                  COALESCE(b.cancelled, 0)::int AS cancelled,
                  COALESCE(b.revenue, 0)::float AS revenue
           FROM day_series d
           LEFT JOIN by_day b ON b.day = d.day
         )`
      : `${byDayCte}, daily AS (SELECT day, total, delivered, cancelled, revenue FROM by_day)`;
    const dailyParams = [...params, ...calendarParams];
    const limitIndex = dailyParams.length + 1;
    const [daily, dayCount] = await Promise.all([
      query<{
        date: string; total: number; delivered: number; cancelled: number;
        revenue: number;
      }>(
        `${dailyCte}
         SELECT to_char(day, 'YYYY-MM-DD') AS date,
                total, delivered, cancelled, revenue
         FROM daily
         ORDER BY day DESC
         LIMIT $${limitIndex} OFFSET $${limitIndex + 1}`,
        [...dailyParams, limit, offset]
      ),
      query<{ totalDays: number }>(
        `${dailyCte} SELECT COUNT(*)::int AS "totalDays" FROM daily`,
        dailyParams
      ),
    ]);

    const weeklyStoreIds = normalizeAnalyticsStoreIds(storeId);
    const weeklyParams: unknown[] = [anchor];
    if (weeklyStoreIds.length) weeklyParams.push(weeklyStoreIds);
    const weeklyStoreParam = `$${weeklyParams.length}`;
    const weeklyStoreClause = weeklyStoreIds.length
      ? opts?.includeFulfilmentStores
        ? `AND (o.store_id = ANY(${weeklyStoreParam}::uuid[]) OR EXISTS (
            SELECT 1 FROM mart_order_store_fulfilments f
            WHERE f.order_id = o.id AND f.store_id = ANY(${weeklyStoreParam}::uuid[])
          ))`
        : `AND o.store_id = ANY($${weeklyParams.length}::uuid[])`
      : '';
    const weeklyRows = await query<{ weeksAgo: number; value: number }>(
      `SELECT FLOOR(((($1::date) - ((${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date))) / 7.0)::int AS "weeksAgo",
              COUNT(*)::int AS value
       FROM mart_orders o
       WHERE (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date > (($1::date) - 56)
         AND (${ORDER_BROWSE_DATE_SQL} AT TIME ZONE 'Asia/Kolkata')::date <= ($1::date)
         ${weeklyStoreClause}
       GROUP BY 1`,
      weeklyParams
    );

    const byWeeksAgo = new Map(weeklyRows.rows.map(row => [Number(row.weeksAgo), Number(row.value)]));
    const anchorDate = new Date(`${anchor}T00:00:00.000Z`);
    const weekly = Array.from({ length: 8 }, (_, index) => {
      const weeksAgo = 7 - index;
      const end = new Date(anchorDate);
      end.setUTCDate(end.getUTCDate() - weeksAgo * 7);
      const start = new Date(end);
      start.setUTCDate(start.getUTCDate() - 6);
      return {
        label: weeksAgo === 0 ? 'This wk' : weeksAgo === 1 ? 'Last wk' : `${weeksAgo}w ago`,
        value: byWeeksAgo.get(weeksAgo) || 0,
        start: start.toISOString().slice(0, 10),
        end: end.toISOString().slice(0, 10),
      };
    });

    const totalDays = Number(dayCount.rows[0]?.totalDays) || 0;
    return {
      data: {
        daily: daily.rows.map(row => ({
          date: row.date,
          total: Number(row.total),
          delivered: Number(row.delivered),
          cancelled: Number(row.cancelled),
          revenue: Number(row.revenue),
        })),
        weekly,
      },
      pagination: {
        limit,
        offset,
        total: totalDays,
        hasMore: offset + daily.rows.length < totalDays,
      },
    };
  }

  // Customer card figures for the Analytics Customers tab. Spend remains based
  // on delivered orders, while a customer becomes returning as soon as they
  // place a later non-terminal order after a delivery under the same mobile.
    static async getCustomerAggregates(range = 'all', from?: string, to?: string, storeId?: string | string[] | null, topCount = 10, opts?: { dateBasis?: 'created' | 'browse'; includeFulfilmentStores?: boolean; activeScheduled?: boolean; deliveryPreference?: string }) {
      const storeIds = normalizeAnalyticsStoreIds(storeId);
      const { where: baseWhere, params } = buildOrderWindow(range, from, to, storeIds, {
        dateBasis: opts?.dateBasis,
        includeFulfilmentStores: opts?.includeFulfilmentStores,
        activeScheduled: opts?.activeScheduled,
        deliveryPreference: opts?.deliveryPreference,
      });
     const where = range === 'today' && !opts?.activeScheduled
       ? `${baseWhere}${baseWhere ? ' AND ' : 'WHERE '}NOT (o.delivery_preference = 'scheduled' AND o.status NOT IN ('delivered','cancelled','failed_delivery','terminated') AND o.scheduled_for >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day')`
       : baseWhere;
    const phoneIdentity = `NULLIF(regexp_replace(COALESCE(NULLIF(o.guest_phone, ''), cu.phone), '\\D', '', 'g'), '')`;
    const activityDate = opts?.dateBasis === 'created' ? 'o.created_at' : ORDER_BROWSE_DATE_SQL;
    const storeScopeParam = `$${params.length + 1}`;
    const storeScope = storeIds.length
      ? opts?.includeFulfilmentStores
        ? `AND (o.store_id = ANY(${storeScopeParam}::uuid[]) OR EXISTS (
            SELECT 1 FROM mart_order_store_fulfilments f
            WHERE f.order_id = o.id AND f.store_id = ANY(${storeScopeParam}::uuid[])
          ))`
        : `AND o.store_id = ANY($${params.length + 1}::uuid[])`
      : '';
    const lifecycleParams = storeIds.length ? [...params, storeIds] : params;
    const aggSql = `SELECT
         ${phoneIdentity} AS ckey,
         MAX(COALESCE(cu.name, o.guest_name)) AS name,
          MAX(COALESCE(NULLIF(cu.phone, ''), NULLIF(o.guest_phone, ''))) AS phone,
         COUNT(*)::int AS order_count,
         SUM(o.total)::float AS total_spent
       FROM mart_orders o
       LEFT JOIN mart_customers cu ON cu.id = o.customer_id
       WHERE o.status = 'delivered'
         AND ${phoneIdentity} IS NOT NULL${where ? ` AND ${where.replace(/^WHERE\s+/, '')}` : ''}
       GROUP BY 1`;
    const lifecycleSql = `WITH delivered_agg AS (${aggSql}), scoped_orders AS (
         SELECT ${phoneIdentity} AS phone, ${activityDate} AS activity_at
         FROM mart_orders o
         LEFT JOIN mart_customers cu ON cu.id = o.customer_id
         WHERE o.status NOT IN ('cancelled', 'failed_delivery', 'terminated')
           AND ${phoneIdentity} IS NOT NULL${where ? ` AND ${where.replace(/^WHERE\s+/, '')}` : ''}
       ), first_deliveries AS (
         SELECT ${phoneIdentity} AS phone, MIN(o.delivered_at) AS first_delivered_at
         FROM mart_orders o
         LEFT JOIN mart_customers cu ON cu.id = o.customer_id
         WHERE o.status = 'delivered'
           AND ${phoneIdentity} IS NOT NULL ${storeScope}
         GROUP BY 1
       ), active_customers AS (
           SELECT s.phone, COALESCE(BOOL_OR(s.activity_at > f.first_delivered_at), false) AS is_returning
          FROM scoped_orders s
          LEFT JOIN first_deliveries f ON f.phone = s.phone
          GROUP BY s.phone
       )
       SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE NOT is_returning)::int AS new_customers,
        COUNT(*) FILTER (WHERE is_returning)::int AS repeat_customers,
        COALESCE((SELECT SUM(order_count) FROM delivered_agg), 0)::int AS delivered_orders
       FROM active_customers`;
    const [totals, top] = await Promise.all([
          query<{ total: number; new_customers: number; repeat_customers: number; delivered_orders: number }>(
        lifecycleSql,
        lifecycleParams
      ),
      query<{ ckey: string; name: string | null; phone: string | null; order_count: number; total_spent: string | number }>(
        `WITH agg AS (${aggSql})
         SELECT ckey, name, phone, order_count, total_spent
         FROM agg
         ORDER BY total_spent DESC, order_count DESC
         LIMIT $${params.length + 1}`,
        [...params, topCount]
      ),
    ]);
    const t = totals.rows[0];
    const total = t?.total ?? 0;
    return {
      totalCustomers: total,
      newCustomers: t?.new_customers ?? 0,
      repeatCustomers: t?.repeat_customers ?? 0,
      avgOrders: total ? Number(t?.delivered_orders ?? 0) / total : 0,
      top: top.rows.map(r => ({
        id: r.ckey,
        name: r.name || '',
        phone: r.phone || '',
        orderCount: r.order_count,
        totalSpent: Number(r.total_spent ?? 0),
      })),
    };
  }

  static async findAll(filters?: OrderListFilters) {
    const { where, params, nextIndex } = this.buildOrderListWhere(filters);
    const limit = filters?.limit || 50;
    const offset = filters?.offset || 0;

    const result = await query(
      `${ORDER_LIST_PROJECTION}
       FROM mart_orders o
       LEFT JOIN mart_order_items oi ON oi.order_id = o.id
       LEFT JOIN mart_products p ON p.id = oi.product_id
       ${where}
       GROUP BY o.id
       ORDER BY o.created_at DESC
       LIMIT $${nextIndex} OFFSET $${nextIndex + 1}`,
      [...params, limit, offset]
    );
    // Labelled here rather than in the hub so every order timestamp is rendered
    // by the same IST formatter. The hub's own date helpers omit the timezone and
    // would show these in the browser's zone.
    return result.rows.map((row: any) => {
      const viewerStoreId = filters?.viewerStoreId;
      const isMemberView = Boolean(filters?.restrictItems && viewerStoreId && row.storeId !== viewerStoreId);
      const items = isMemberView
        ? (row.items || []).filter((item: any) => item.storeId === viewerStoreId)
        : row.items;
      const fulfilment = isMemberView
        ? (row.storeFulfilments || []).find((entry: any) => entry.storeId === viewerStoreId) || null
        : null;
      return {
        ...row,
        items,
        fulfilment,
        scheduledForLabel: row.scheduledLabel || formatIstScheduledRange(row.scheduledFor),
        cancellationPolicy: getCancellationPolicy(row),
      };
    });
  }

  static async getOrderCounts(filters?: OrderListFilters): Promise<OrderListCounts> {
    const base = this.buildOrderListWhere(filters, { includeStatus: false });
    const filtered = this.buildOrderListWhere(filters);
    const scheduled = this.buildOrderListWhere(
      { ...filters, activeScheduled: true },
      { includeStatus: false, includeDate: false, includeDeliveryPreference: false, includeSearch: false },
    );

    const [statusResult, filteredResult, scheduledResult] = await Promise.all([
      query<{
        all: number; pending: number; confirmed: number; preparing: number;
        ready_to_pickup: number; out_for_delivery: number; picked_up: number;
        delivered: number; cancelled: number; failed_delivery: number; terminated: number;
      }>(
        `SELECT COUNT(*)::int AS "all",
                COUNT(*) FILTER (WHERE o.status = 'pending')::int AS pending,
                COUNT(*) FILTER (WHERE o.status = 'confirmed')::int AS confirmed,
                COUNT(*) FILTER (WHERE o.status = 'preparing')::int AS preparing,
                COUNT(*) FILTER (WHERE o.status = 'ready_to_pickup')::int AS ready_to_pickup,
                COUNT(*) FILTER (WHERE o.status = 'out_for_delivery')::int AS out_for_delivery,
                COUNT(*) FILTER (WHERE o.status = 'picked_up')::int AS picked_up,
                COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
                COUNT(*) FILTER (WHERE o.status = 'cancelled')::int AS cancelled,
                COUNT(*) FILTER (WHERE o.status = 'failed_delivery')::int AS failed_delivery,
                COUNT(*) FILTER (WHERE o.status = 'terminated')::int AS terminated
         FROM mart_orders o ${base.where}`,
        base.params
      ),
      query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM mart_orders o ${filtered.where}`,
        filtered.params
      ),
      query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM mart_orders o ${scheduled.where}`,
        scheduled.params
      ),
    ]);

    const row = statusResult.rows[0];
    const statusCounts: Record<string, number> = {
      all: Number(row?.all ?? 0),
      pending: Number(row?.pending ?? 0),
      confirmed: Number(row?.confirmed ?? 0),
      preparing: Number(row?.preparing ?? 0),
      ready_to_pickup: Number(row?.ready_to_pickup ?? 0),
      out_for_delivery: Number(row?.out_for_delivery ?? 0),
      picked_up: Number(row?.picked_up ?? 0),
      delivered: Number(row?.delivered ?? 0),
      cancelled: Number(row?.cancelled ?? 0),
      failed_delivery: Number(row?.failed_delivery ?? 0),
      terminated: Number(row?.terminated ?? 0),
    };
    return {
      total: statusCounts.all,
      filteredTotal: Number(filteredResult.rows[0]?.total ?? 0),
      statusCounts,
      scheduledCount: Number(scheduledResult.rows[0]?.total ?? 0),
    };
  }

  static async updateStoreFulfilment(
    orderId: string,
    targetStoreId: string,
    status: 'prepared' | 'delivered' | 'picked_up',
    actor: { id: string; role: string; storeId: string | null },
  ) {
    return transaction(async client => {
      const orderResult = await client.query(
        `SELECT id, order_number as "orderNumber", status as "masterStatus", store_id as "headStoreId"
           FROM mart_orders WHERE id = $1 FOR UPDATE`,
        [orderId]
      );
      const order = orderResult.rows[0];
      if (!order) throw notFound('Order not found');

      if (actor.role !== 'super_admin' && actor.storeId !== targetStoreId && actor.storeId !== order.headStoreId) {
        throw forbidden('Only the assigned store or zone head can update this fulfilment');
      }

      const currentFulfilment = await client.query(
        `SELECT status
           FROM mart_order_store_fulfilments
          WHERE order_id = $1 AND store_id = $2
          FOR UPDATE`,
        [orderId, targetStoreId]
      );
      const currentStatus = currentFulfilment.rows[0]?.status as string | undefined;
      if (!currentStatus) throw notFound('Store fulfilment not found');
       const expectedStatus = status === 'prepared' ? 'pending' : status === 'delivered' ? 'prepared' : 'delivered';
       if (currentStatus !== expectedStatus) {
         throw badRequest(
           status === 'prepared'
             ? 'A store fulfilment can start preparing only once'
             : status === 'delivered'
               ? 'Mark the store fulfilment as preparing before it is ready for pickup'
               : 'Mark the store fulfilment as ready for pickup before it is picked up'
         );
       }

       const fulfilmentResult = await client.query(
         `UPDATE mart_order_store_fulfilments
             SET status = $3,
                 prepared_at = CASE WHEN $3 = 'prepared' THEN NOW() ELSE prepared_at END,
                 prepared_by = CASE WHEN $3 = 'prepared' THEN $4 ELSE prepared_by END,
                 delivered_at = CASE WHEN $3 = 'delivered' THEN NOW() ELSE delivered_at END,
                 delivered_by = CASE WHEN $3 = 'delivered' THEN $4 ELSE delivered_by END,
                 picked_up_at = CASE WHEN $3 = 'picked_up' THEN NOW() ELSE picked_up_at END,
                 picked_up_by = CASE WHEN $3 = 'picked_up' THEN $4 ELSE picked_up_by END,
                 updated_at = NOW()
           WHERE order_id = $1 AND store_id = $2
           RETURNING store_id as "storeId", status, prepared_at as "preparedAt", delivered_at as "deliveredAt", picked_up_at as "pickedUpAt"`,
         [orderId, targetStoreId, status, actor.id]
       );
      const fulfilment = fulfilmentResult.rows[0]!;
      return { ...fulfilment, ...order };
    });
  }

  static async updateStatus(id: string, status: string) {
    const result = await query(
      `UPDATE mart_orders SET status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, order_number as "orderNumber", status, store_id as "storeId"`,
      [status, id]
    );
    const order = result.rows[0] || null;

    // Deduct inventory when order is delivered
    if (order && status === 'delivered') {
      try {
        const items = await this.getInventoryItemsForOrder(id);
        const itemsByStore = new Map<string, typeof items>();
        for (const item of items) {
          const storeId = item.storeId || order.storeId;
          const group = itemsByStore.get(storeId) || [];
          group.push(item);
          itemsByStore.set(storeId, group);
        }
        for (const [storeId, storeItems] of itemsByStore) {
          const settings = await SettingsService.getPublic(storeId);
          if (settings.inventory_tracking !== 'true') continue;
          await InventoryService.deductForOrder(
            id,
            storeId,
            storeItems,
            (settings.auto_out_of_stock ?? 'on_zero') === 'on_zero',
            parseFloat(settings.low_stock_threshold ?? '5')
          );
        }
      } catch { /* non-blocking — don't fail order status update */ }
      try { await InventoryService.consumeForOrder(id); } catch { /* non-blocking */ }
    } else if (order && ['cancelled', 'failed_delivery', 'terminated'].includes(status)) {
      try { await InventoryService.releaseForOrder(id); } catch { /* non-blocking */ }
    }

    // Legacy status writer (kept non-blocking like the inventory side effects
    // above). The primary admin transition path writes these in-transaction.
    if (order && status === 'delivered') {
      try {
        await transaction(async client => { await ReferralService.onOrderDelivered(client, id); });
      } catch (err) {
        console.error(`[referral] reward release skipped for delivered order ${id}:`, err);
      }
    }
    if (order && ['cancelled', 'failed_delivery', 'terminated'].includes(status)) {
      try { await ReferralService.releaseCreditForOrder(id); } catch (err) {
        console.error(`[referral] credit release skipped for order ${id}:`, err);
      }
    }

    return order;
  }

  /**
   * Correct an order that was delivered without one or more items.
   *
   * The caller sends the quantity actually delivered for each changed line
   * (0 removes the line). Everything happens in one transaction so the order
   * items, order money, customer counter, inventory and audit trail can never
   * disagree. Stock is only returned when the order had already reached
   * `delivered`, because that is the point at which inventory is deducted.
   */
  static async adjustItems(
    orderId: string,
    adjustments: Array<{ orderItemId: string; deliveredQuantity: number }>,
    reason: string,
    actor: { id: string; username: string; role: string; storeId: string | null },
    paymentMethod?: 'cod' | 'upi' | null,
    additions: Array<{ productId: string; quantity: number; unit?: string; price?: number }> = [],
    removeNextDayCoupon = false,
  ) {
    const adjustmentList = Array.isArray(adjustments) ? adjustments : [];
    const additionList = Array.isArray(additions) ? additions : [];
    if (adjustmentList.length === 0 && additionList.length === 0 && !paymentMethod && !removeNextDayCoupon) {
      throw badRequest('Choose at least one item to adjust or add, change the payment mode, or remove the next-day coupon');
    }
    if (paymentMethod && !['cod', 'upi'].includes(paymentMethod)) {
      throw badRequest('Choose a valid payment mode');
    }

    return transaction(async client => {
      const orderResult = await client.query(
        `SELECT o.id, o.order_number as "orderNumber", o.status, o.store_id as "storeId",
                o.subtotal::float, o.delivery_charge::float as "deliveryCharge",
                o.campaign_discount::float as "campaignDiscount", o.total::float,
                o.item_savings::float as "itemSavings",
                o.free_delivery_saving::float as "freeDeliverySaving",
                o.referral_discount::float as "referralDiscount",
                o.campaign_id as "campaignId", o.coupon_code_used as "couponCodeUsed",
                o.delivery_preference as "deliveryPreference", o.scheduled_for as "scheduledFor",
                o.customer_id as "customerId", o.payment_method as "paymentMethod"
           FROM mart_orders o WHERE o.id = $1 FOR UPDATE`,
        [orderId]
      );
      const order = orderResult.rows[0];
      if (!order) throw notFound('Order not found');
      if (['cancelled', 'terminated', 'failed_delivery'].includes(order.status)) {
        throw badRequest('This order can no longer be edited');
      }
      if (actor.role !== 'super_admin' && actor.storeId !== order.storeId) {
        throw forbidden('Only the ordering store can edit this order');
      }

      const couponResult = removeNextDayCoupon
        ? await client.query(
            `SELECT cu.discount_applied as "discountApplied", cu.terms_snapshot as "termsSnapshot",
                    COALESCE(c.discount_type, cu.terms_snapshot ->> 'discount_type') as "discountType",
                    COALESCE(c.requires_scheduled_delivery, (cu.terms_snapshot ->> 'requires_scheduled_delivery')::boolean, false) as "requiresScheduledDelivery"
               FROM mart_campaign_uses cu
               LEFT JOIN mart_campaigns c ON c.id = cu.campaign_id
              WHERE cu.order_id = $1 AND cu.reversed_at IS NULL
              ORDER BY cu.used_at DESC
              LIMIT 1`,
            [orderId],
          )
        : { rows: [] as any[] };
      const couponUse = couponResult.rows[0];
      if (removeNextDayCoupon && !couponUse?.requiresScheduledDelivery) {
        throw badRequest('This order does not have an active next-day coupon');
      }

      const itemsResult = await client.query(
        `SELECT oi.id, oi.product_id as "productId", oi.store_id as "storeId",
                oi.product_name as "productName", oi.unit, oi.price::float AS price,
                oi.quantity, oi.total::float AS total
           FROM mart_order_items oi
          WHERE oi.order_id = $1
          FOR UPDATE`,
        [orderId]
      );
      const items = new Map<string, any>(itemsResult.rows.map((row: any) => [row.id, row]));

      const adjustedIds = adjustments.map(input => input.orderItemId);
      if (new Set(adjustedIds).size !== adjustedIds.length) {
        throw badRequest('Each item can only be adjusted once');
      }

      // Validate every requested line before writing anything.
      for (const input of adjustmentList) {
        const item = items.get(input.orderItemId);
        if (!item) throw badRequest('One of the items is not part of this order');
        if (!Number.isInteger(input.deliveredQuantity)
          || input.deliveredQuantity < 0
          || input.deliveredQuantity > item.quantity) {
          throw badRequest(`Delivered quantity for ${item.productName} must be between 0 and ${item.quantity}`);
        }
      }

      const changed = adjustmentList.filter(input => {
        const item = items.get(input.orderItemId)!;
        return input.deliveredQuantity !== item.quantity;
      });
      const paymentChanged = !!paymentMethod && paymentMethod !== order.paymentMethod;
      if (changed.length === 0 && additionList.length === 0 && !paymentChanged && !removeNextDayCoupon) {
        throw badRequest('No changes to save');
      }
      if (removeNextDayCoupon) {
        await this.reverseCampaignRedemption(orderId, 'next_day_coupon_removed', client);
      }

      // An order with nothing delivered is a cancellation, not a partial
      // delivery. Keep that distinction explicit so revenue never lands on an
      // empty order.
      const remainingQuantity = itemsResult.rows.reduce((sum: number, item: any) => {
        const requested = adjustmentList.find(input => input.orderItemId === item.id);
        return sum + (requested ? requested.deliveredQuantity : item.quantity);
      }, 0);
      if (remainingQuantity <= 0) {
        throw badRequest('At least one item must remain delivered. Cancel the order instead.');
      }

      const actorResult = await client.query(
        `SELECT COALESCE(name, username) AS name FROM mart_admins WHERE id = $1`,
        [actor.id]
      );
      const adjustedByName = actorResult.rows[0]?.name || actor.username;

      const settings = await SettingsService.getPublic(order.storeId);
      const restoreStock = order.status === 'delivered' && settings.inventory_tracking === 'true';
      const shouldDeductAdditions = order.status === 'delivered' && settings.inventory_tracking === 'true';
      const autoOutOfStock = (settings.auto_out_of_stock ?? 'on_zero') === 'on_zero';
      const lowStockThreshold = parseFloat(settings.low_stock_threshold ?? '5');

      let removedTotal = 0;
      for (const change of changed) {
        const item = items.get(change.orderItemId)!;
        const removedQuantity = item.quantity - change.deliveredQuantity;
        const removedAmount = Number((item.price * removedQuantity).toFixed(2));
        removedTotal += removedAmount;

        await client.query(
          `INSERT INTO mart_order_item_adjustments
             (order_id, order_item_id, product_id, product_name, unit, price,
              previous_quantity, delivered_quantity, removed_quantity, removed_amount,
              reason, adjusted_by, adjusted_by_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [orderId, item.id, item.productId, item.productName, item.unit, item.price,
            item.quantity, change.deliveredQuantity, removedQuantity, removedAmount,
            reason || null, actor.id, adjustedByName]
        );

        if (restoreStock) {
          await this.restoreInventoryForRemovedLine(client, order, item, removedQuantity);
        }

        if (change.deliveredQuantity === 0) {
          await client.query(`DELETE FROM mart_order_items WHERE id = $1`, [item.id]);
        } else {
          await client.query(
            `UPDATE mart_order_items SET quantity = $1, total = $2 WHERE id = $3`,
            [change.deliveredQuantity, Number((item.price * change.deliveredQuantity).toFixed(2)), item.id]
          );
        }
      }

      let addedItemsCount = 0;
      let addedTotal = 0;
      let addedSavings = 0;
      for (const addition of additionList) {
        const quantity = Math.floor(Number(addition.quantity));
        if (!Number.isInteger(quantity) || quantity <= 0) {
          throw badRequest(`Added item ${addition.productId} needs a positive quantity`);
        }
        const productResult = await client.query(
          `SELECT p.id, p.name, sp.unit, sp.price::float AS price,
                  sp.discount_percent::float AS "discountPercent", p.is_bundle AS "isBundle",
                  sp.weight_options as "weightOptions"
             FROM mart_products p
             JOIN mart_store_products sp ON sp.product_id = p.id AND sp.store_id = $2
            WHERE p.id = $1`,
          [addition.productId, order.storeId]
        );
        const product = productResult.rows[0];
        if (!product) throw badRequest('One of the added products is not listed by this store');
        const options = Array.isArray(product.weightOptions) && product.weightOptions.length > 0 ? product.weightOptions : null;
        const selectedOption = addition.unit && addition.unit !== product.unit
          ? options?.find((option: any) => option.label === addition.unit) || null
          : null;
        if (addition.unit && addition.unit !== product.unit && !selectedOption) {
          throw badRequest(`Selected option is unavailable for ${product.name}`);
        }
        const basePrice = selectedOption ? Number(selectedOption.price) : Number(product.price);
        const discountPercent = selectedOption ? Number(selectedOption.discountPercent || 0) : Number(product.discountPercent || 0);
        const unit = selectedOption ? String(selectedOption.label) : product.unit;
        const price = discountPercent > 0
          ? Math.round(basePrice * (1 - discountPercent / 100))
          : basePrice;
        const lineTotal = Number((price * quantity).toFixed(2));
        addedSavings += Math.max(0, basePrice - price) * quantity;

        const orderItemId = uuidv4();
        await client.query(
          `INSERT INTO mart_order_items
             (id, order_id, store_id, product_id, product_name, unit, price, quantity, total)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [orderItemId, orderId, order.storeId, addition.productId, product.name, unit, price, quantity, lineTotal]
        );
        const components = product.isBundle
          ? (await client.query(
              `SELECT bc.component_product_id AS "componentProductId", p.name, sp.unit, sp.price::float AS price,
                      bc.quantity_per_bundle::float AS "quantityPerBundle"
                 FROM mart_bundle_components bc
                 JOIN mart_products p ON p.id = bc.component_product_id
                 JOIN mart_store_products sp ON sp.store_id = bc.store_id AND sp.product_id = bc.component_product_id
                WHERE bc.store_id = $1 AND bc.bundle_product_id = $2`,
              [order.storeId, addition.productId],
            )).rows
          : [];
        if (product.isBundle) {
          for (const component of components) {
            await client.query(
              `INSERT INTO mart_order_item_bundle_components
                 (order_item_id, component_product_id, product_name, unit, quantity_per_bundle)
               VALUES ($1,$2,$3,$4,$5)`,
              [orderItemId, component.componentProductId, component.name, component.unit, component.quantityPerBundle]
            );
          }
        }

        await client.query(
          `INSERT INTO mart_order_item_adjustments
             (order_id, order_item_id, product_id, product_name, unit, price,
              previous_quantity, delivered_quantity, removed_quantity, removed_amount,
              reason, adjusted_by, adjusted_by_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [orderId, orderItemId, addition.productId, product.name, unit, price, 0, quantity, 0, 0, reason || null, actor.id, adjustedByName]
        );

        if (shouldDeductAdditions) {
          const deductionLines = product.isBundle
            ? components.map((component: any) => ({
                productId: component.componentProductId,
                quantity: quantity * Number(component.quantityPerBundle),
                sellingUnit: component.unit,
                storeId: order.storeId,
              }))
            : [{ productId: addition.productId, quantity, sellingUnit: unit, storeId: order.storeId }];
          for (const line of deductionLines) {
            await InventoryService.deductForOrder(
              orderId, order.storeId, [line], autoOutOfStock, lowStockThreshold, client, orderItemId,
            );
          }
        }

        addedItemsCount += 1;
        addedTotal += lineTotal;
      }

      const subtotalResult = await client.query(
        `SELECT COALESCE(SUM(total), 0)::float AS subtotal
           FROM mart_order_items WHERE order_id = $1`,
        [orderId]
      );
      const subtotal = Number(subtotalResult.rows[0]?.subtotal ?? 0);
      const effectiveCampaignDiscount = removeNextDayCoupon ? 0 : Number(order.campaignDiscount);
      let deliveryCharge = Number(order.deliveryCharge);
      let freeDeliverySaving = Number(order.freeDeliverySaving || 0);
      if (removeNextDayCoupon && couponUse?.discountType === 'free_delivery') {
        const normalDeliveryCharge = parseFloat(settings.delivery_charge || '0');
        const freeAbove = parseFloat(settings.free_delivery_above || '0');
        deliveryCharge = freeAbove > 0 && subtotal >= freeAbove ? 0 : normalDeliveryCharge;
        freeDeliverySaving = deliveryCharge === 0 && normalDeliveryCharge > 0 ? normalDeliveryCharge : 0;
      }
      const total = Math.ceil(Math.max(
        0,
        subtotal + deliveryCharge - effectiveCampaignDiscount - Number(order.referralDiscount || 0),
      ));
      const retainedSubtotal = Math.max(0, subtotal - addedTotal);
      const retainedSavings = Number(order.subtotal) > 0
        ? Number(order.itemSavings) * retainedSubtotal / Number(order.subtotal)
        : 0;
      const itemSavings = Number((retainedSavings + addedSavings).toFixed(2));
      const restoredAmount = removeNextDayCoupon
        ? Number((Number(order.campaignDiscount) + Math.max(0, Number(order.freeDeliverySaving || 0) - freeDeliverySaving)).toFixed(2))
        : 0;
      const clearNextDaySchedule = removeNextDayCoupon;

      const effectivePaymentMethod = paymentMethod || order.paymentMethod;
      await client.query(
        `UPDATE mart_orders
            SET subtotal = $1,
                total = $2,
                item_savings = $4,
                payment_method = COALESCE($5, payment_method),
                campaign_id = CASE WHEN $6::boolean THEN NULL ELSE campaign_id END,
                campaign_discount = CASE WHEN $6::boolean THEN 0 ELSE campaign_discount END,
                coupon_code_used = CASE WHEN $6::boolean THEN NULL ELSE coupon_code_used END,
                delivery_charge = $7,
                free_delivery_saving = $8,
                delivery_preference = CASE WHEN $9::boolean THEN 'within_15' ELSE delivery_preference END,
                scheduled_for = CASE WHEN $9::boolean THEN NULL ELSE scheduled_for END,
                scheduled_label = CASE WHEN $9::boolean THEN NULL ELSE scheduled_label END,
                confirmed_next_open = CASE WHEN $9::boolean THEN false ELSE confirmed_next_open END,
                promised_delivery_at = CASE WHEN $9::boolean THEN NULL ELSE promised_delivery_at END,
                cancellation_window_ends_at = CASE WHEN $9::boolean THEN NULL ELSE cancellation_window_ends_at END,
                updated_at = NOW()
          WHERE id = $3`,
        [subtotal, total, orderId, itemSavings, paymentMethod || null, removeNextDayCoupon,
          deliveryCharge, freeDeliverySaving, clearNextDaySchedule]
      );

      if (clearNextDaySchedule) {
        await client.query(
          `INSERT INTO mart_order_delivery_events (order_id, event_type, scheduled_for, actor_id, actor_name)
           VALUES ($1, 'rescheduled', COALESCE($4::timestamptz, NOW()), $2, $3)`,
          [orderId, actor.id, adjustedByName, order.scheduledFor || null]
        );
      }

      const removedFromTotal = Number((Number(order.total) - total).toFixed(2));
      if (order.customerId && removedFromTotal !== 0) {
        await client.query(
          `UPDATE mart_customers
              SET total_spent = GREATEST(0, total_spent - $1), updated_at = NOW()
            WHERE id = $2`,
          [removedFromTotal, order.customerId]
        );
      }

      return {
        id: orderId,
        orderNumber: order.orderNumber,
        status: order.status,
        storeId: order.storeId,
        subtotal,
        total,
        paymentMethod: effectivePaymentMethod,
        campaignId: removeNextDayCoupon ? null : order.campaignId,
        couponCodeUsed: removeNextDayCoupon ? null : order.couponCodeUsed,
        campaignDiscount: effectiveCampaignDiscount,
        deliveryCharge,
        freeDeliverySaving,
        deliveryPreference: clearNextDaySchedule ? 'within_15' : order.deliveryPreference,
        scheduledFor: clearNextDaySchedule ? null : order.scheduledFor,
        nextDayCouponRemoved: removeNextDayCoupon,
        restoredAmount,
        removedTotal: Number(removedTotal.toFixed(2)),
        adjustedItems: changed.length,
        addedItems: addedItemsCount,
        addedTotal: Number(addedTotal.toFixed(2)),
      };
    });
  }

  /**
   * Return stock for the quantity removed from one order line. For a bundle the
   * line itself was never deducted — its components were — so the components
   * are restored instead. A missing `order_deducted` log means the delivery
   * never touched this product, and restoring it would invent stock.
   */
  private static async restoreInventoryForRemovedLine(
    client: any,
    order: { id: string; orderNumber: string; storeId: string },
    item: { id: string; productId: string; storeId: string | null; unit: string },
    removedQuantity: number,
  ) {
    const storeId = item.storeId || order.storeId;
    const settings = await SettingsService.getPublic(storeId);
    const autoOutOfStock = settings.inventory_tracking === 'true' && settings.auto_out_of_stock === 'on_zero';
    const components = await client.query(
      `SELECT bc.component_product_id as "productId", bc.unit,
              bc.quantity_per_bundle::float as "quantityPerBundle"
         FROM mart_order_item_bundle_components bc
        WHERE bc.order_item_id = $1`,
      [item.id]
    );

    const lines = components.rows.length
      ? components.rows.map((component: any) => ({
        productId: component.productId,
        unit: component.unit,
        quantity: removedQuantity * Number(component.quantityPerBundle),
      }))
      : [{ productId: item.productId, unit: item.unit, quantity: removedQuantity }];

    for (const line of lines) {
      const deduction = await client.query(
        `SELECT 1 FROM mart_inventory_log
          WHERE product_id = $1 AND store_id = $2 AND reference_id = $3 AND reason = 'order_deducted'
          LIMIT 1`,
        [line.productId, storeId, order.id]
      );
      if (!deduction.rows.length) continue;

      const { deductionPerQty, baseUnit } = parseSellingUnit(line.unit);
      const stock = await client.query(
        `SELECT stock_quantity::float, stock_unit, availability_status, is_available
           FROM mart_store_products
          WHERE product_id = $1 AND store_id = $2
          FOR UPDATE`,
        [line.productId, storeId]
      );
      const row = stock.rows[0];
      if (!row || row.stock_quantity === null || !row.stock_unit) continue;
      if (baseUnit !== row.stock_unit) continue;

      const restoreQuantity = Number((deductionPerQty * line.quantity).toFixed(3));
      if (restoreQuantity <= 0) continue;

      const newQuantity = Number((row.stock_quantity + restoreQuantity).toFixed(3));
      let newStatus = row.availability_status;
      let newIsAvailable = row.is_available;
      if (autoOutOfStock && row.availability_status === 'out_of_stock' && newQuantity > 0) {
        newStatus = 'available';
        newIsAvailable = true;
      }

      await client.query(
        `UPDATE mart_store_products
            SET stock_quantity = $1, availability_status = $2,
                is_available = $3, updated_at = NOW()
          WHERE product_id = $4 AND store_id = $5`,
        [newQuantity, newStatus, newIsAvailable, line.productId, storeId]
      );
      await client.query(
        `INSERT INTO mart_inventory_log
           (product_id, store_id, change_qty, reason, note, reference_id)
         VALUES ($1,$2,$3,'manual_correction',$4,$5)`,
        [line.productId, storeId, restoreQuantity,
          `Order item adjustment for order ${order.orderNumber}`, order.id]
      );
    }
  }

  static async transitionStatus(
    id: string,
    status: string,
    actor: { id: string; username: string; role: string; storeId: string | null },
    deliveryAssigneeId?: string,
    cancellationReason?: string,
    paymentMethod?: 'cash' | 'upi',
    forceReadyPickup?: boolean
  ) {
    const order = await transaction(async client => {
      const current = await client.query(
        `SELECT o.id, o.status, o.store_id as "storeId", o.customer_id as "customerId",
          o.order_number as "orderNumber", o.total::float as total, o.delivery_by as "deliveryById",
          o.order_source as "orderSource", o.fulfilment_type as "fulfilmentType",
          o.payment_collected_at as "paymentCollectedAt",
          o.cancellation_requested_at as "cancellationRequestedAt",
          o.cancellation_request_decision as "cancellationRequestDecision"
         FROM mart_orders o WHERE o.id = $1 FOR UPDATE`,
        [id]
      );
      const existing = current.rows[0];
      if (!existing) throw Object.assign(new Error('Order not found'), { status: 404 });
      if (status === 'delivered' && !existing.paymentCollectedAt && !['cash', 'upi'].includes(paymentMethod || '')) {
        throw Object.assign(new Error('Record Cash or UPI payment before marking this order delivered'), { status: 400 });
      }
      const settings = await SettingsService.getPublic(existing.storeId);
      if (actor.role !== 'super_admin' && actor.storeId !== existing.storeId) {
        throw Object.assign(new Error('Access denied'), { status: 403 });
      }
      const actorResult = await client.query(
        `SELECT COALESCE(name, username) as name FROM mart_admins WHERE id = $1`, [actor.id]
      );
       const actorName = actorResult.rows[0]?.name || actor.username;

        if (status === 'ready_to_pickup') {
          const isPosHomeDelivery = existing.orderSource === 'HUB_POS' && existing.fulfilmentType === 'DELIVERY';
          const fulfilmentRows = await client.query(
            `SELECT status FROM mart_order_store_fulfilments WHERE order_id = $1`, [id]
          );
          const notReady = (fulfilmentRows.rows as Array<{ status: string }>).filter(row => row.status !== 'delivered');
          if (notReady.length && !forceReadyPickup && !isPosHomeDelivery) {
            throw Object.assign(new Error('One or more member stores are not ready for pickup'), { status: 409 });
          }
        }

       const processingRoles = ['super_admin', 'store_owner', 'store_manager', 'staff'];
      const assignmentRoles = ['super_admin', 'store_owner', 'store_manager'];
      const outsideAreaRoles = ['super_admin', 'store_owner', 'store_manager'];
      const isAssignedHandler = existing.deliveryById === actor.id;
      const canCancelOutsideArea = cancellationReason !== 'outside_area' ||
        (status === 'cancelled' && existing.status === 'pending' && outsideAreaRoles.includes(actor.role));
      const allowed =
        (status === 'confirmed' && existing.status === 'pending' && processingRoles.includes(actor.role)) ||
        (status === 'preparing' && existing.status === 'confirmed' && processingRoles.includes(actor.role)) ||
        (status === 'ready_to_pickup' && existing.status === 'preparing' && assignmentRoles.includes(actor.role) && !!deliveryAssigneeId) ||
        (status === 'out_for_delivery' && ['ready_to_pickup', 'picked_up'].includes(existing.status) && isAssignedHandler) ||
        (status === 'delivered' && ['out_for_delivery', 'picked_up'].includes(existing.status) && (isAssignedHandler || assignmentRoles.includes(actor.role))) ||
        (status === 'cancelled' && ['pending', 'confirmed'].includes(existing.status) && processingRoles.includes(actor.role) && canCancelOutsideArea) ||
        (status === 'cancelled' && existing.status === 'preparing' && cancellationReason === 'customer_request' &&
          !!existing.cancellationRequestedAt && !existing.cancellationRequestDecision && processingRoles.includes(actor.role)) ||
        (status === 'failed_delivery' && ['out_for_delivery', 'picked_up'].includes(existing.status) && (isAssignedHandler || assignmentRoles.includes(actor.role)));

      if (!allowed) throw Object.assign(new Error('This status change is not allowed'), { status: 403 });

      let handler: { id: string; name: string; phone: string | null } | null = null;
      if (status === 'ready_to_pickup') {
        const assignee = await client.query(
          `SELECT a.id, COALESCE(a.name, a.username) as name, a.phone
           FROM mart_admins a
           LEFT JOIN mart_admin_store_assignments asa ON asa.admin_id = a.id AND asa.store_id = $2 AND asa.is_active = true
           WHERE a.id = $1 AND a.is_active = true AND (a.store_id = $2 OR asa.admin_id IS NOT NULL)
             AND a.role IN ('super_admin', 'store_owner', 'store_manager', 'staff', 'delivery_staff')`,
          [deliveryAssigneeId, existing.storeId]
        );
        handler = assignee.rows[0] || null;
        if (!handler) throw Object.assign(new Error('Select an active delivery handler for this store'), { status: 400 });
      }

      const updated = await client.query(
        `UPDATE mart_orders SET status = $1, updated_at = NOW(),
           delivery_by = CASE WHEN $1 = 'ready_to_pickup' THEN $2 ELSE delivery_by END,
           delivery_by_name = CASE WHEN $1 = 'ready_to_pickup' THEN $3 ELSE delivery_by_name END,
           delivery_by_phone = CASE WHEN $1 = 'ready_to_pickup' THEN $4 ELSE delivery_by_phone END,
           promised_delivery_at = CASE
             WHEN $1 = 'preparing' AND delivery_preference IS DISTINCT FROM 'scheduled' THEN
               GREATEST(NOW(), COALESCE(scheduled_for, NOW())) +
                 CASE delivery_preference
                   WHEN 'within_30' THEN INTERVAL '30 minutes'
                   WHEN 'within_60' THEN INTERVAL '60 minutes'
                   ELSE INTERVAL '15 minutes'
                 END
             ELSE promised_delivery_at
           END
         WHERE id = $5
         RETURNING id, order_number as "orderNumber", status, store_id as "storeId", customer_id as "customerId",
                   delivery_by_name as "deliveryByName"`,
        [status, handler?.id || null, handler?.name || null, handler?.phone || null, id]
      );
      if (status === 'ready_to_pickup') {
        await client.query(
          `UPDATE mart_order_store_fulfilments
              SET status = 'delivered', delivered_at = NOW(), delivered_by = $2, updated_at = NOW()
            WHERE order_id = $1 AND status IN ('pending', 'prepared')`,
          [id, actor.id]
        );
      }
      if (status === 'delivered') {
        if (existing.paymentCollectedAt) {
          await client.query(
            `UPDATE mart_orders SET delivered_at = COALESCE(delivered_at, NOW()) WHERE id = $1`,
            [id]
          );
        } else {
          await client.query(
            `UPDATE mart_orders SET payment_method = $1, payment_collected_at = NOW(), delivered_at = COALESCE(delivered_at, NOW()) WHERE id = $2`,
            [paymentMethod === 'cash' ? 'cod' : 'upi', id]
          );
        }
      }
       if (status === 'delivered') {
         await client.query(
           `UPDATE mart_order_store_fulfilments
               SET status = 'picked_up',
                   delivered_at = COALESCE(delivered_at, NOW()),
                   delivered_by = COALESCE(delivered_by, $2),
                   picked_up_at = NOW(),
                   picked_up_by = $2,
                   updated_at = NOW()
             WHERE order_id = $1
               AND status IN ('pending', 'prepared', 'delivered')`,
           [id, actor.id]
         );
       }
       if (status === 'delivered') {
         try {
           if (settings.inventory_tracking === 'true') {
            const items = await this.getInventoryItemsForOrder(id, client);
            await InventoryService.deductForOrder(
              id,
              existing.storeId,
              items,
              (settings.auto_out_of_stock ?? 'on_zero') === 'on_zero',
              parseFloat(settings.low_stock_threshold ?? '5'),
              client
            );
          }
        } catch (err) {
          // Never block a delivery over inventory bookkeeping. Loss/unit issues
          // are logged and skipped so the order still marks delivered, matching
          // the non-blocking behavior of updateStatus().
          console.error(`[inventory] deduction skipped for delivered order ${id}:`, err);
        }
        try {
          await InventoryService.consumeForOrder(id, client);
        } catch (err) {
          console.error(`[inventory] reservation consume skipped for delivered order ${id}:`, err);
        }
        // Reward release shares this transaction with the Delivered write.
        // Non-fatal data conditions (no referral, below minimum, cap, inactive
        // campaign) are no-ops inside the service; real failures roll everything
        // back so a delivery is never recorded without its ledger being sound.
        await ReferralService.onOrderDelivered(client, id);
      }
      if (['cancelled', 'failed_delivery', 'terminated'].includes(status)) {
        await this.reverseCampaignRedemption(id, status, client);
        await ReferralService.releaseCreditForOrder(id, client);
        try {
          await InventoryService.releaseForOrder(id, client);
        } catch (err) {
          console.error(`[inventory] reservation release skipped for ${status} order ${id}:`, err);
        }
      }
      if (status === 'cancelled' && existing.customerId) {
        await client.query(
          `UPDATE mart_customers
              SET total_spent = GREATEST(0, total_spent - $1), updated_at = NOW()
            WHERE id = $2`,
          [Number(existing.total), existing.customerId]
        );
      }
      if (status === 'cancelled' && existing.status === 'preparing' && cancellationReason === 'customer_request') {
        await client.query(
          `UPDATE mart_orders
              SET cancellation_request_decision = 'approved',
                  cancellation_request_decided_at = NOW(),
                  cancellation_request_decided_by = $2
            WHERE id = $1`,
          [id, actorName]
        );
      }
      await client.query(
        `INSERT INTO mart_order_status_events (order_id, from_status, to_status, actor_id, actor_name)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, existing.status, status, actor.id, actorName]
      );
      return updated.rows[0];
    });

    return order;
  }

  /**
   * Confirm an order without a staff action. The row lock ensures a staff
   * transition that wins the race is never overwritten by the delayed job.
   */
  static async autoConfirmPending(id: string): Promise<{
    id: string;
    orderNumber: string;
    storeId: string;
    placedOutsideHours: boolean;
  } | null> {
    return transaction(async client => {
      const current = await client.query(
        `SELECT status, placed_outside_hours as "placedOutsideHours"
           FROM mart_orders
          WHERE id = $1
          FOR UPDATE`,
        [id]
      );
      const existing = current.rows[0] as { status: string; placedOutsideHours: boolean } | undefined;
      if (!existing || existing.status !== 'pending') return null;

      const updated = await client.query(
        `UPDATE mart_orders
            SET status = 'confirmed',
                confirmed_next_open = CASE WHEN placed_outside_hours THEN true ELSE confirmed_next_open END,
                updated_at = NOW()
          WHERE id = $1
          RETURNING id, order_number as "orderNumber", store_id as "storeId",
                    placed_outside_hours as "placedOutsideHours"`,
        [id]
      );
      const order = updated.rows[0] as { id: string; orderNumber: string; storeId: string; placedOutsideHours: boolean };
      await client.query(
        `INSERT INTO mart_order_status_events (order_id, from_status, to_status, actor_id, actor_name)
         VALUES ($1, 'pending', 'confirmed', NULL, 'System')`,
        [id]
      );
      return order;
    });
  }

  /**
   * Keep fast-delivery order progress moving when staff have not yet started
   * preparation. Scheduled orders remain staff-controlled until their window.
   */
  static async autoStartPreparing(id: string): Promise<{
    id: string;
    orderNumber: string;
    storeId: string;
  } | null> {
    return transaction(async client => {
      const current = await client.query(
        `SELECT status, delivery_preference as "deliveryPreference", placed_outside_hours as "placedOutsideHours"
           FROM mart_orders
          WHERE id = $1
          FOR UPDATE`,
        [id]
      );
      const existing = current.rows[0] as { status: string; deliveryPreference: string | null; placedOutsideHours: boolean } | undefined;
      if (!existing || existing.status !== 'confirmed' || existing.deliveryPreference === 'scheduled' || existing.placedOutsideHours) return null;

      const updated = await client.query(
        `UPDATE mart_orders
            SET status = 'preparing', updated_at = NOW()
          WHERE id = $1
          RETURNING id, order_number as "orderNumber", store_id as "storeId"`,
        [id]
      );
      const order = updated.rows[0] as { id: string; orderNumber: string; storeId: string };
      await client.query(
        `INSERT INTO mart_order_status_events (order_id, from_status, to_status, actor_id, actor_name)
         VALUES ($1, 'confirmed', 'preparing', NULL, 'System')`,
        [id]
      );
      return order;
    });
  }

  static async getOverdueAutomaticTransitions(): Promise<{
    pendingIds: string[];
    confirmedIds: string[];
  }> {
    const [pending, confirmed] = await Promise.all([
      query<{ id: string }>(
        `SELECT id
           FROM mart_orders
          WHERE status = 'pending'
            AND created_at <= NOW() - INTERVAL '2 seconds'
          ORDER BY created_at ASC
          LIMIT 100`
      ),
      query<{ id: string }>(
        `SELECT id
           FROM mart_orders
          WHERE status = 'confirmed'
            AND delivery_preference IS DISTINCT FROM 'scheduled'
            AND placed_outside_hours = false
            AND updated_at <= NOW() - INTERVAL '3 minutes'
          ORDER BY updated_at ASC
          LIMIT 100`
      ),
    ]);
    return {
      pendingIds: pending.rows.map(order => order.id),
      confirmedIds: confirmed.rows.map(order => order.id),
    };
  }

  /**
   * Set a customer-requested delivery window without changing the order's
   * fulfillment status, payment, assignment, or inventory bookkeeping.
   */
  static async rescheduleDelivery(
    id: string,
    scheduledFor: Date,
    actor: { id: string; username: string; role: string; storeId: string | null },
  ) {
    const order = await transaction(async client => {
      const current = await client.query(
        `SELECT o.id, o.status, o.store_id as "storeId", o.order_number as "orderNumber",
                s.opening_hours as "openingHours"
           FROM mart_orders o
           LEFT JOIN mart_stores s ON s.id = o.store_id
          WHERE o.id = $1 FOR UPDATE OF o`,
        [id],
      );
      const existing = current.rows[0];
      if (!existing) throw notFound('Order not found');
      if (!['super_admin', 'store_owner'].includes(actor.role)) throw forbidden('Only store owners can reschedule deliveries');
      if (actor.role !== 'super_admin' && actor.storeId !== existing.storeId) throw forbidden('Access denied');
      if (existing.status === 'delivered') throw badRequest('Delivered orders cannot be rescheduled');
      if (!isValidScheduledDelivery(existing.openingHours, scheduledFor)) {
        throw badRequest('Choose an available delivery time today or tomorrow');
      }
      const actorResult = await client.query(
        `SELECT COALESCE(name, username) as name FROM mart_admins WHERE id = $1`, [actor.id]
      );
      const actorName = actorResult.rows[0]?.name || actor.username;

      const updated = await client.query(
        `UPDATE mart_orders
            SET delivery_preference = 'scheduled',
                scheduled_for = $1,
                scheduled_label = NULL,
                confirmed_next_open = false,
                updated_at = NOW()
          WHERE id = $2
          RETURNING id, order_number as "orderNumber", status, store_id as "storeId",
                    scheduled_for as "scheduledFor", scheduled_label as "scheduledLabel"`,
        [scheduledFor.toISOString(), id],
      );
      await client.query(
        `INSERT INTO mart_order_delivery_events (order_id, event_type, scheduled_for, actor_id, actor_name)
         VALUES ($1, 'rescheduled', $2, $3, $4)`,
        [id, scheduledFor.toISOString(), actor.id, actorName],
      );
      return updated.rows[0];
    });

    return { ...order, scheduledForLabel: order.scheduledLabel || formatIstScheduledRange(order.scheduledFor) };
  }

  /**
   * Acknowledge an after-hours order for the next opening hours.
   *
   * Only meaningful for orders placed outside posted hours: the store was shut
   * when the customer ordered, so the hub cannot start preparing anything —
   * instead it promises delivery at the next opening. Reuses the normal
   * pending → confirmed transition (same status event, same analytics counts,
   * same subsequent preparing flow) and additionally records the promise on
   * the order so the customer's card can explain it, the customer gets a push,
   * and the hub can track how many after-hours orders were accepted.
   */
  static async confirmForNextOpen(
    id: string,
    actor: { id: string; username: string; role: string; storeId: string | null }
  ) {
    const order = await transaction(async client => {
      const current = await client.query(
        `SELECT o.id, o.status, o.store_id as "storeId", o.customer_id as "customerId",
                o.order_number as "orderNumber", o.placed_outside_hours as "placedOutsideHours",
                o.scheduled_for as "scheduledFor",
              o.scheduled_label as "scheduledLabel"
         FROM mart_orders o WHERE o.id = $1 FOR UPDATE`,
        [id]
      );
      const existing = current.rows[0];
      if (!existing) throw Object.assign(new Error('Order not found'), { status: 404 });
      if (actor.role !== 'super_admin' && actor.storeId !== existing.storeId) {
        throw Object.assign(new Error('Access denied'), { status: 403 });
      }
      if (existing.status !== 'pending') {
        throw Object.assign(new Error('Only pending after-hours orders can be confirmed for the next opening'), { status: 409 });
      }
      if (!existing.placedOutsideHours) {
        throw Object.assign(new Error('This order was placed during opening hours'), { status: 409 });
      }
      const actorResult = await client.query(
        `SELECT COALESCE(name, username) as name FROM mart_admins WHERE id = $1`, [actor.id]
      );
      const actorName = actorResult.rows[0]?.name || actor.username;

      // Promise the next opening when the schedule knows one. A manual closure
      // has no reopening time to promise, so it keeps whatever the order
      // recorded (usually null) rather than inventing one.
      const hours = await client.query(
        `SELECT s.opening_hours, sv.value AS store_open,
                cf.value AS store_closed_from, cu.value AS store_closed_until
           FROM mart_stores s
           LEFT JOIN mart_settings sv ON sv.store_id = s.id AND sv.key = 'store_open'
           LEFT JOIN mart_settings cf ON cf.store_id = s.id AND cf.key = 'store_closed_from'
           LEFT JOIN mart_settings cu ON cu.store_id = s.id AND cu.key = 'store_closed_until'
          WHERE s.id = $1`,
        [existing.storeId]
      );
      const closure = hours.rows[0];
      const openState = evaluateStoreOpen(
        closure?.opening_hours as never,
        closure?.store_open,
        new Date(),
        { from: closure?.store_closed_from, until: closure?.store_closed_until },
      );

      await client.query(
        `UPDATE mart_orders
            SET status = 'confirmed',
                confirmed_next_open = true,
                scheduled_for = COALESCE(scheduled_for, $1),
                updated_at = NOW()
          WHERE id = $2`,
        [openState.nextOpenAt, id]
      );
      await client.query(
        `INSERT INTO mart_order_status_events (order_id, from_status, to_status, actor_id, actor_name)
         VALUES ($1, $2, 'confirmed', $3, $4)`,
        [id, 'pending', actor.id, actorName]
      );
      return {
        ...existing,
        status: 'confirmed',
        confirmedNextOpen: true,
        nextOpenAt: openState.nextOpenAt,
        nextOpenLabel: openState.nextOpenLabel,
      };
    });

    return order;
  }

  /**
   * Single cancellation path for both callers: a signed-in customer (matched on
   * customer_id) and a guest (matched on the unguessable tracking token issued
   * at order creation).
   *
   * The credential is folded into the SELECT rather than checked afterwards, so
   * a wrong token returns the same 404 as a missing order. Answering 403 for
   * "exists but not yours" would let a caller probe order ids.
   *
   * Previously this ran inline in the controller: it wrote no status event and
   * no cancellation_reason, so a customer-cancelled order showed up with no
   * explanation in the customer's own order screen.
   */
  static async cancelByCaller(
    orderId: string,
    scope: { customerId: string } | { trackingToken: string },
    reason?: string | null
  ) {
    const isGuest = 'trackingToken' in scope;
    const credential = isGuest ? scope.trackingToken : scope.customerId;
    const matchColumn = isGuest ? 'o.tracking_token' : 'o.customer_id';
    const order = await transaction(async (client) => {
      const current = await client.query(
        `SELECT o.id, o.status, o.order_number as "orderNumber", o.store_id as "storeId",
                o.customer_id as "customerId", o.guest_name as "guestName",
                o.total::float as total,
                o.cancellation_reason as "cancellationReason",
                o.delivery_preference as "deliveryPreference",
                o.scheduled_for as "scheduledFor",
              o.scheduled_label as "scheduledLabel",
                o.promised_delivery_at as "promisedDeliveryAt",
                o.cancellation_window_ends_at as "cancellationWindowEndsAt"
         FROM mart_orders o
         WHERE o.id = $1 AND ${matchColumn} = $2
         FOR UPDATE`,
        [orderId, credential]
      );
      const existing = current.rows[0];
      if (!existing) throw Object.assign(new Error('Order not found'), { status: 404 });
      const policy = getCancellationPolicy(existing);
      if (!policy.canCancel) {
        throw Object.assign(new Error(policy.reason || 'Order cannot be cancelled at this stage'), { status: 400 });
      }
      if (reason && !CUSTOMER_CANCEL_REASONS[reason as CustomerCancelReason]) {
        throw Object.assign(new Error('Choose a valid cancellation reason'), { status: 400 });
      }
      const cancellationReason = (reason || 'other') as CustomerCancelReason;
      if (cancellationReason === 'delivery_too_slow' && !policy.canReportDelay) {
        throw Object.assign(new Error('Delivery can be reported as late only after the promised delivery time has passed'), { status: 400 });
      }
      const cancellationCustomerMessage = CUSTOMER_CANCELLATION_MESSAGES[cancellationReason];

      await client.query(
        `UPDATE mart_orders
            SET status = 'cancelled',
                cancellation_reason = $2,
                cancellation_customer_message = $3,
                updated_at = NOW()
          WHERE id = $1`,
        [orderId, cancellationReason, cancellationCustomerMessage]
      );
      if (existing.customerId) {
        await client.query(
          `UPDATE mart_customers
              SET total_spent = GREATEST(0, total_spent - $1), updated_at = NOW()
            WHERE id = $2`,
          [Number(existing.total), existing.customerId]
        );
      }
      await this.reverseCampaignRedemption(orderId, 'cancelled', client);
      await ReferralService.releaseCreditForOrder(orderId, client);
      await client.query(
        `INSERT INTO mart_order_status_events (order_id, from_status, to_status, actor_name)
         VALUES ($1, $2, 'cancelled', $3)`,
        [orderId, existing.status, isGuest ? 'Customer (guest)' : 'Customer']
      );
      return { ...existing, cancellationReason, cancellationCustomerMessage };
    });

    return order;
  }

  static async requestCancellationByCaller(
    orderId: string,
    scope: { customerId: string } | { trackingToken: string },
    reason?: string | null
  ) {
    const isGuest = 'trackingToken' in scope;
    const credential = isGuest ? scope.trackingToken : scope.customerId;
    const matchColumn = isGuest ? 'o.tracking_token' : 'o.customer_id';
    return transaction(async (client) => {
      const current = await client.query(
        `SELECT o.id, o.status, o.order_number as "orderNumber", o.store_id as "storeId",
                o.guest_name as "guestName", o.delivery_preference as "deliveryPreference",
                o.scheduled_for as "scheduledFor",
              o.scheduled_label as "scheduledLabel", o.promised_delivery_at as "promisedDeliveryAt",
                o.cancellation_window_ends_at as "cancellationWindowEndsAt",
                o.cancellation_requested_at as "cancellationRequestedAt",
                o.cancellation_request_decision as "cancellationRequestDecision"
           FROM mart_orders o
          WHERE o.id = $1 AND ${matchColumn} = $2
          FOR UPDATE`,
        [orderId, credential]
      );
      const order = current.rows[0];
      if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });
      if (order.status !== 'preparing') throw Object.assign(new Error('Cancellation requests are available after preparation starts'), { status: 400 });
      if (!reason || !CUSTOMER_CANCEL_REASONS[reason as CustomerCancelReason]) {
        throw Object.assign(new Error('Choose a valid cancellation reason'), { status: 400 });
      }
      const policy = getCancellationPolicy(order);
      if (reason === 'delivery_too_slow' && !policy.canReportDelay) {
        throw Object.assign(new Error('Delivery can be reported as late only after the promised delivery time has passed'), { status: 400 });
      }
      if (order.cancellationRequestedAt && !order.cancellationRequestDecision) {
        throw Object.assign(new Error('A cancellation request is already being reviewed'), { status: 400 });
      }
      await client.query(
        `UPDATE mart_orders
            SET cancellation_requested_at = NOW(),
                cancellation_request_reason = $2,
                cancellation_request_decided_at = NULL,
                cancellation_request_decision = NULL,
                cancellation_request_decided_by = NULL,
                updated_at = NOW()
          WHERE id = $1`,
        [orderId, reason]
      );
      return { ...order, cancellationRequestReason: reason };
    });
  }

  static async declineCancellationRequest(
    orderId: string,
    actor: { id: string; username: string; role: string; storeId: string | null },
  ) {
    return transaction(async (client) => {
      const current = await client.query(
        `SELECT id, status, store_id as "storeId", order_number as "orderNumber",
                cancellation_requested_at as "cancellationRequestedAt",
                cancellation_request_decision as "cancellationRequestDecision"
           FROM mart_orders WHERE id = $1 FOR UPDATE`,
        [orderId]
      );
      const order = current.rows[0];
      if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });
      const processingRoles = ['super_admin', 'store_owner', 'store_manager', 'staff'];
      if (actor.role !== 'super_admin' && actor.storeId !== order.storeId) throw Object.assign(new Error('Access denied'), { status: 403 });
      if (!processingRoles.includes(actor.role) || order.status !== 'preparing' || !order.cancellationRequestedAt || order.cancellationRequestDecision) {
        throw Object.assign(new Error('This cancellation request cannot be declined'), { status: 400 });
      }
      const actorResult = await client.query(
        `SELECT COALESCE(name, username) as name FROM mart_admins WHERE id = $1`, [actor.id]
      );
      const actorName = actorResult.rows[0]?.name || actor.username;
      await client.query(
        `UPDATE mart_orders
            SET cancellation_request_decision = 'declined',
                cancellation_request_decided_at = NOW(),
                cancellation_request_decided_by = $2,
                updated_at = NOW()
          WHERE id = $1`,
        [orderId, actorName]
      );
      return { ...order, decisionBy: actorName };
    });
  }

  static async getTopSellingProducts(
    range = '30d',
    storeIds?: string[] | null,
    from?: string,
    to?: string,
    opts?: { category?: string; limit?: number; offset?: number; sortBy?: 'units' | 'orders'; includeFulfilmentStores?: boolean },
  ) {
    const dateWindow = buildOrderWindow(range, from, to, null, { dateBasis: 'browse' });
    const baseParams: unknown[] = [...dateWindow.params];
    const baseConditions: string[] = [`o.status = 'delivered'`];
    if (dateWindow.clause) baseConditions.push(dateWindow.clause);
    if (storeIds && storeIds.length) {
      const storeParam = `$${baseParams.length + 1}`;
      baseConditions.push(opts?.includeFulfilmentStores
        ? `(o.store_id = ANY(${storeParam}::uuid[]) OR EXISTS (
            SELECT 1 FROM mart_order_store_fulfilments f
            WHERE f.order_id = o.id AND f.store_id = ANY(${storeParam}::uuid[])
          ))`
        : `o.store_id = ANY($${baseParams.length + 1}::uuid[])`);
      baseParams.push(storeIds);
    }

    const source = `FROM mart_orders o
      JOIN mart_order_items oi ON oi.order_id = o.id
      LEFT JOIN mart_products p ON p.id = oi.product_id
      LEFT JOIN mart_categories c ON c.id = p.category_id`;
    const groupBy = `p.id, COALESCE(p.name, oi.product_name), p.local_name, p.category_id, c.name, oi.product_name`;
    const scope = (includeCategory: boolean) => {
      const scopedParams = [...baseParams];
      const conditions = [...baseConditions];
      if (includeCategory && opts?.category) {
        scopedParams.push(opts.category);
        conditions.push(`COALESCE(c.name, 'Uncategorised') = $${scopedParams.length}`);
      }
      return { where: conditions.join(' AND '), params: scopedParams };
    };
    const unfiltered = scope(false);
    const filtered = scope(true);

    const productParams = [...filtered.params];
    const limitClause = opts?.limit ? `LIMIT $${productParams.length + 1}` : '';
    if (opts?.limit) productParams.push(opts.limit);
    const offsetClause = opts?.limit && opts?.offset ? ` OFFSET $${productParams.length + 1}` : '';
    if (opts?.limit && opts?.offset) productParams.push(opts.offset);

    const [categoryRows, categoryTotalsRows, countRows, result] = await Promise.all([
      query<{ categoryName: string }>(
        `SELECT DISTINCT COALESCE(c.name, 'Uncategorised') AS "categoryName"
         ${source}
         WHERE ${unfiltered.where}
         ORDER BY 1`,
        unfiltered.params
      ),
      query<{ categoryName: string; quantitySold: number; orderCount: number }>(
        `SELECT COALESCE(c.name, 'Uncategorised') AS "categoryName",
                COALESCE(SUM(oi.quantity), 0)::int AS "quantitySold",
                COUNT(DISTINCT o.id)::int AS "orderCount"
         ${source}
         WHERE ${unfiltered.where}
         GROUP BY 1
         ORDER BY "quantitySold" DESC, "categoryName" ASC`,
        unfiltered.params
      ),
      query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM (
           SELECT 1 ${source} WHERE ${filtered.where} GROUP BY ${groupBy}
         ) grouped`,
        filtered.params
      ),
      query<{
        id: string; name: string; hindiName: string | null; categoryId: string | null; categoryName: string | null; orderCount: number; quantitySold: number; revenue: number; unit: string;
      }>(
        `SELECT COALESCE(p.id::text, 'name:' || md5(oi.product_name)) AS id,
                COALESCE(p.name, oi.product_name) AS name,
                p.local_name AS "hindiName",
                p.category_id AS "categoryId",
                COALESCE(c.name, 'Uncategorised') AS "categoryName",
                COUNT(DISTINCT o.id)::int AS "orderCount",
                COALESCE(SUM(oi.quantity), 0)::int AS "quantitySold",
                COALESCE(SUM(oi.total), 0)::float AS revenue,
                COALESCE(MAX(oi.unit), '') AS "unit"
           ${source}
          WHERE ${filtered.where}
          GROUP BY ${groupBy}
          ORDER BY ${opts?.sortBy === 'units' ? '"quantitySold"' : '"orderCount"'} DESC, name ASC
          ${limitClause}${offsetClause}`,
        productParams
      ),
    ]);

    const total = Number(countRows.rows[0]?.total) || 0;
    const limit = opts?.limit || 0;
    const offset = opts?.offset || 0;
    return {
      categories: categoryRows.rows.map(r => r.categoryName || 'Uncategorised'),
      categoryTotals: categoryTotalsRows.rows.map(r => ({
        categoryName: r.categoryName || 'Uncategorised',
        quantitySold: Number(r.quantitySold || 0),
        orderCount: Number(r.orderCount || 0),
      })),
      products: result.rows.map(r => ({
        id: r.id,
        name: r.name,
        hindiName: r.hindiName,
        categoryId: r.categoryId,
        categoryName: r.categoryName || 'Uncategorised',
        orderCount: Number(r.orderCount || 0),
        quantitySold: Number(r.quantitySold || 0),
        revenue: Number(r.revenue || 0),
        unit: r.unit || '',
      })),
      pagination: {
        limit,
        offset,
        total,
        hasMore: limit ? offset + result.rows.length < total : false,
      },
    };
  }

  static async trackByPhone(phone: string) {
    return this.findAll({ phone, limit: 10 });
  }

  /**
   * Public order lookup for guests who never created an account.
   *
   * The tracking token is an unguessable uuid issued at order creation, so
   * possession of the token is the credential. Invalid shapes are dropped in
   * SQL rather than surfacing as a Postgres cast error.
   */
  static async trackByTokens(tokens: string[]) {
    const clean = [...new Set(tokens.map(t => String(t).trim()).filter(Boolean))].slice(0, 20);
    if (!clean.length) return [];

    const placeholders = clean.map((_, i) => `$${i + 1}`).join(',');
    const result = await query(
      `${ORDER_LIST_PROJECTION},
              -- Returned only here: the caller already proved possession by
              -- supplying this token, and the client needs it to cancel its own
              -- order later. Kept out of the admin projection so the credential
              -- never lands in the staff order list.
              o.tracking_token as "trackingToken"
       FROM mart_orders o
       LEFT JOIN mart_order_items oi ON oi.order_id = o.id
       LEFT JOIN mart_products p ON p.id = oi.product_id
       WHERE o.tracking_token IN (${placeholders})
       GROUP BY o.id
       ORDER BY o.created_at DESC`,
      clean
    );
    // Same IST formatting as the admin hub so both surfaces agree on timestamps.
    return result.rows.map(row => ({
      ...row,
      scheduledForLabel: row.scheduledLabel || formatIstScheduledRange(row.scheduledFor),
      cancellationPolicy: getCancellationPolicy(row),
    }));
  }
}
