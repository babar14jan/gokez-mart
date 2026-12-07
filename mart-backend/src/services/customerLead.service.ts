import { query } from '../database/db';

export type LeadStatus = 'all' | 'unverified' | 'verified' | 'guest';
export type LeadRange = 'today' | '7d' | '30d' | 'custom' | 'all';

const RANGE_DAYS: Record<Exclude<LeadRange, 'custom'>, number | null> = { today: null, '7d': 7, '30d': 30, all: null };

// Orders in these states never turned into a sale, so they are excluded from
// both the "Ordered" count and Revenue. Keeping one predicate for both stops
// the KPI strip and the distribution table from disagreeing.
const COUNTED_ORDER_STATUSES = `('cancelled', 'failed_delivery', 'terminated')`;

function istRangeWhere(column: string, range: LeadRange, from?: string, to?: string): { sql: string; params: unknown[] } {
  const startOfToday = `(date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
  if (range === 'custom') {
    if (!from || !to) return { sql: 'FALSE', params: [] };
    return {
      sql: `${column} >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND ${column} < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`,
      params: [from, to],
    };
  }
  if (range === 'all') return { sql: 'TRUE', params: [] };
  if (range === 'today') return { sql: `${column} >= ${startOfToday}`, params: [] };
  return {
    sql: `${column} >= (${startOfToday} - (($1::int - 1) * INTERVAL '1 day'))`,
    params: [RANGE_DAYS[range]],
  };
}

export class CustomerLeadService {
  static async recordOtpRequest(phone: string, qrCodeId?: string | null, source?: string | null): Promise<void> {
    const qr = typeof qrCodeId === 'string' && qrCodeId.trim() ? qrCodeId.trim().slice(0, 120) : null;
    const src = typeof source === 'string' && source.trim() ? source.trim().slice(0, 120) : null;
    await query(
      `INSERT INTO mart_customer_leads (phone, first_qr_code_id, last_qr_code_id, first_source, last_source)
       VALUES ($1, $2, $2, $3, $3)
       ON CONFLICT (phone) DO UPDATE SET
         last_otp_requested_at = NOW(),
         otp_request_count = mart_customer_leads.otp_request_count + 1,
         first_qr_code_id = COALESCE(mart_customer_leads.first_qr_code_id, EXCLUDED.first_qr_code_id),
         last_qr_code_id = COALESCE(EXCLUDED.last_qr_code_id, mart_customer_leads.last_qr_code_id),
         first_source = COALESCE(mart_customer_leads.first_source, EXCLUDED.first_source),
         last_source = COALESCE(EXCLUDED.last_source, mart_customer_leads.last_source),
         updated_at = NOW()`,
      [phone, qr, src]
    );
  }

  static async markVerified(phone: string, customerId: string): Promise<void> {
    await query(
      `INSERT INTO mart_customer_leads (phone, customer_id, verified_at, last_successful_login_at)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (phone) DO UPDATE SET
         customer_id = EXCLUDED.customer_id,
         verified_at = COALESCE(mart_customer_leads.verified_at, NOW()),
         last_successful_login_at = NOW(),
         updated_at = NOW()`,
      [phone, customerId]
    );
  }

  static async findAll(status: LeadStatus, range: LeadRange = '30d', from?: string, to?: string) {
    // A guest is a plain checkout pickup: never asked for an OTP (count 0) and
    // never verified. visually the admin page renders these as their own bucket
    // so guest conversion is not hidden inside "unverified".
    const condition = status === 'unverified'
      ? 'l.verified_at IS NULL AND l.otp_request_count > 0'
      : status === 'verified'
        ? 'l.verified_at IS NOT NULL'
        : status === 'guest'
          ? 'l.verified_at IS NULL AND l.otp_request_count = 0'
          : 'TRUE';
    const dateRange = istRangeWhere('l.first_otp_requested_at', range, from, to);
    const result = await query(
      `SELECT l.id, l.phone, c.name,
              l.otp_request_count as "otpRequestCount",
              l.first_otp_requested_at as "firstOtpRequestedAt",
              l.last_otp_requested_at as "lastOtpRequestedAt",
              l.verified_at as "verifiedAt",
              l.last_successful_login_at as "lastSuccessfulLoginAt",
              l.first_qr_code_id as "firstQrCodeId",
              l.last_qr_code_id as "lastQrCodeId",
              qf.label as "firstQrLabel",
              ql.label as "lastQrLabel",
              l.first_source as "firstSource",
              COALESCE(c.marketing_consent, false) as "marketingConsent"
       FROM mart_customer_leads l
       LEFT JOIN mart_customers c ON c.id = l.customer_id
       LEFT JOIN mart_qr_codes qf ON qf.code = l.first_qr_code_id
       LEFT JOIN mart_qr_codes ql ON ql.code = l.last_qr_code_id
       WHERE ${condition} AND ${dateRange.sql}
       ORDER BY COALESCE(l.last_successful_login_at, l.last_otp_requested_at) DESC
       LIMIT 500`,
      dateRange.params
    );
    return result.rows;
  }

  static async getCounts(range: LeadRange = '30d', from?: string, to?: string) {
    const dateRange = istRangeWhere('first_otp_requested_at', range, from, to);
    const result = await query<{ total: number; unverified: number; verified: number; guest: number }>(
      `SELECT COUNT(*)::int as total,
              COUNT(*) FILTER (WHERE verified_at IS NULL AND otp_request_count > 0)::int as unverified,
              COUNT(*) FILTER (WHERE verified_at IS NOT NULL)::int as verified,
              COUNT(*) FILTER (WHERE verified_at IS NULL AND otp_request_count = 0)::int as guest
      FROM mart_customer_leads
      WHERE ${dateRange.sql}`,
          dateRange.params
    );
    return result.rows[0];
  }

  static async getMarketingExport() {
    const result = await query<{ name: string | null; phone: string; last_successful_login_at: Date }>(
      `SELECT c.name, l.phone, l.last_successful_login_at
       FROM mart_customer_leads l
       INNER JOIN mart_customers c ON c.id = l.customer_id
       WHERE l.verified_at IS NOT NULL AND c.marketing_consent = true
       ORDER BY l.last_successful_login_at DESC`
    );
    return result.rows;
  }

  /**
   * One-shot Leads overview: KPI strip, a nested session funnel, and both source
   * distributions (by QR code and by channel) so the page can toggle the table
   * without another round-trip and no two panels can disagree on totals.
   *
   * Each range clause binds $1/$2 from the same range/from/to, so a statement
   * can repeat several clauses and still share the one set of params.
   */
  static async getOverview(range: LeadRange, from?: string, to?: string) {
    const leadWhere = istRangeWhere('first_otp_requested_at', range, from, to);
    const verifiedWhere = istRangeWhere('verified_at', range, from, to);
    const sessionWhere = istRangeWhere('first_seen_at', range, from, to);
    const orderWhere = istRangeWhere('created_at', range, from, to);

    const leadWhereL = leadWhere.sql.replace(/\bfirst_otp_requested_at\b/g, 'l.first_otp_requested_at');
    const orderWhereO = orderWhere.sql.replace(/\bcreated_at\b/g, 'o.created_at');

    // Same source expression the marketing-attribution table uses, so channel
    // rows line up with sessions and orders.
    const sourceExpr = `COALESCE(NULLIF(s.source, ''), CASE WHEN s.channel = 'unattributed' THEN 'unattributed' ELSE COALESCE(s.channel, 'unattributed') END)`;

    // Each range clause is its own query — istRangeWhere always binds $1/$2, so
    // concatenating several clauses into one statement would collide. Every
    // statement below reuses the same params for the same placeholders.
    const rangeParams = sessionWhere.params;

    const [sessionKpi, leadKpi, verifiedKpi, orderKpi, leadOrderedKpi, funnel, byQr, byChannel] = await Promise.all([
      query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM mart_funnel_sessions WHERE ${sessionWhere.sql}`, sessionWhere.params),
      query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM mart_customer_leads WHERE ${leadWhere.sql}`, leadWhere.params),
      query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM mart_customer_leads WHERE ${verifiedWhere.sql}`, verifiedWhere.params),
      query<{ n: number; revenue: string | number }>(
        `SELECT (COUNT(*) FILTER (WHERE status NOT IN ${COUNTED_ORDER_STATUSES}))::int AS n,
                COALESCE(SUM(total) FILTER (WHERE status NOT IN ${COUNTED_ORDER_STATUSES}), 0)::numeric AS revenue
           FROM mart_orders WHERE ${orderWhere.sql}`,
        orderWhere.params,
      ),
      // A lead converts when any of its own orders (signed-in or guest-by-phone)
      // landed after it first asked for an OTP. EXISTS avoids the fan-out of a
      // customer/order join and still catches leads that never got a customer row.
      query<{ n: number }>(
        `SELECT COUNT(*)::int AS n
           FROM mart_customer_leads l
          WHERE ${leadWhereL}
            AND EXISTS (
              SELECT 1 FROM mart_orders o
               WHERE (o.customer_id = l.customer_id OR o.guest_phone = l.phone)
                 AND o.status NOT IN ${COUNTED_ORDER_STATUSES}
                 AND o.created_at >= l.first_otp_requested_at
            )`,
        leadWhere.params,
      ),
      // A true ladder: every stage counts the sessions that reached it, and
      // deeper stages are folded into shallower ones (a session that ordered is
      // also a checkout, cart and visit) so a bar can never grow going down.
      query<{ key: string; label: string; count: number }>(
        `WITH scoped AS (
           SELECT s.session_id,
             EXISTS (
               SELECT 1 FROM mart_carts c WHERE c.session_id = s.session_id AND c.item_count > 0
             ) OR EXISTS (
               SELECT 1 FROM mart_funnel_events e WHERE e.session_id = s.session_id
                AND e.event_name IN ('cart_started','cart_added','cart_updated','cart_removed','cart_cleared')
             ) AS cart_flag,
             EXISTS (
               SELECT 1 FROM mart_carts c WHERE c.session_id = s.session_id AND c.reached_checkout
             ) AS checkout_flag,
             EXISTS (
               SELECT 1 FROM mart_orders o
                WHERE o.funnel_session_id = s.session_id
                  AND o.status NOT IN ${COUNTED_ORDER_STATUSES}
                  AND ${orderWhereO}
             ) AS ordered
           FROM mart_funnel_sessions s WHERE ${sessionWhere.sql}
         )
         SELECT key, label, count FROM (
           SELECT 'visits' AS key, 'Visits' AS label, COUNT(*)::int AS count, 1 AS sort_order FROM scoped
           UNION ALL
           SELECT 'cart', 'Cart', (COUNT(*) FILTER (WHERE cart_flag OR checkout_flag OR ordered))::int, 2 FROM scoped
           UNION ALL
           SELECT 'checkout', 'Checkout', (COUNT(*) FILTER (WHERE checkout_flag OR ordered))::int, 3 FROM scoped
           UNION ALL
           SELECT 'ordered', 'Ordered', (COUNT(*) FILTER (WHERE ordered))::int, 4 FROM scoped
         ) funnel
         ORDER BY sort_order`,
        rangeParams,
      ),
      // Group only by registered codes; unregistered/residual codes collapse
      // into one bucket, so the row count stays bounded and still reconciles.
      query<{ key: string; label: string; visits: number; leads: number; verified: number; ordered: number; revenue: string | number }>(
        `WITH session_rows AS (
           SELECT COALESCE(q.code, '') AS key, COUNT(*)::int AS visits
           FROM mart_funnel_sessions s
           LEFT JOIN mart_qr_codes q ON q.code = s.qr_code_id
           WHERE ${sessionWhere.sql}
           GROUP BY 1
         ), lead_rows AS (
           SELECT COALESCE(q.code, '') AS key,
                  COUNT(*)::int AS leads,
                  (COUNT(*) FILTER (WHERE l.verified_at IS NOT NULL))::int AS verified
           FROM mart_customer_leads l
           LEFT JOIN mart_qr_codes q ON q.code = l.first_qr_code_id
           WHERE ${leadWhereL}
           GROUP BY 1
         ), order_rows AS (
           SELECT COALESCE(q.code, '') AS key,
                  (COUNT(*) FILTER (WHERE o.status NOT IN ${COUNTED_ORDER_STATUSES}))::int AS ordered,
                  COALESCE(SUM(o.total) FILTER (WHERE o.status NOT IN ${COUNTED_ORDER_STATUSES}), 0)::numeric AS revenue
           FROM mart_orders o
           LEFT JOIN mart_qr_codes q ON q.code = o.attribution_qr_code_id
           WHERE ${orderWhereO}
           GROUP BY 1
         ), keys AS (
           SELECT key FROM session_rows UNION SELECT key FROM lead_rows UNION SELECT key FROM order_rows
         )
         SELECT k.key,
                CASE WHEN k.key = '' THEN 'Direct / unregistered' ELSE COALESCE(qc.label, k.key) END AS label,
                COALESCE(sr.visits, 0)::int AS visits,
                COALESCE(lr.leads, 0)::int AS leads,
                COALESCE(lr.verified, 0)::int AS verified,
                COALESCE(orow.ordered, 0)::int AS ordered,
                COALESCE(orow.revenue, 0)::numeric AS revenue
         FROM keys k
         LEFT JOIN session_rows sr ON sr.key = k.key
         LEFT JOIN lead_rows lr ON lr.key = k.key
         LEFT JOIN order_rows orow ON orow.key = k.key
         LEFT JOIN mart_qr_codes qc ON qc.code = k.key
         WHERE k.key <> '' OR COALESCE(sr.visits,0) > 0 OR COALESCE(lr.leads,0) > 0 OR COALESCE(orow.ordered,0) > 0
         ORDER BY leads DESC, visits DESC, ordered DESC, label ASC`,
        rangeParams,
      ),
      query<{ key: string; label: string; visits: number; leads: number; verified: number; ordered: number; revenue: string | number }>(
        `WITH session_rows AS (
           SELECT ${sourceExpr} AS key, COUNT(*)::int AS visits
           FROM mart_funnel_sessions s WHERE ${sessionWhere.sql} GROUP BY 1
         ), lead_rows AS (
           SELECT COALESCE(NULLIF(l.first_source, ''), 'unattributed') AS key,
                  COUNT(*)::int AS leads,
                  (COUNT(*) FILTER (WHERE l.verified_at IS NOT NULL))::int AS verified
           FROM mart_customer_leads l
           WHERE ${leadWhereL}
           GROUP BY 1
         ), order_rows AS (
           SELECT COALESCE(
                    NULLIF(o.attribution_source, ''),
                    COALESCE(NULLIF(s.source, ''),
                      CASE WHEN s.channel = 'unattributed' THEN 'unattributed'
                           ELSE COALESCE(s.channel, 'unattributed') END)
                  ) AS key,
                  (COUNT(*) FILTER (WHERE o.status NOT IN ${COUNTED_ORDER_STATUSES}))::int AS ordered,
                  COALESCE(SUM(o.total) FILTER (WHERE o.status NOT IN ${COUNTED_ORDER_STATUSES}), 0)::numeric AS revenue
           FROM mart_orders o
           LEFT JOIN mart_funnel_sessions s ON s.session_id = o.funnel_session_id
           WHERE ${orderWhereO}
           GROUP BY 1
         ), keys AS (
           SELECT key FROM session_rows UNION SELECT key FROM lead_rows UNION SELECT key FROM order_rows
         )
         SELECT k.key, k.key AS label,
                COALESCE(sr.visits, 0)::int AS visits,
                COALESCE(lr.leads, 0)::int AS leads,
                COALESCE(lr.verified, 0)::int AS verified,
                COALESCE(orow.ordered, 0)::int AS ordered,
                COALESCE(orow.revenue, 0)::numeric AS revenue
         FROM keys k
         LEFT JOIN session_rows sr ON sr.key = k.key
         LEFT JOIN lead_rows lr ON lr.key = k.key
         LEFT JOIN order_rows orow ON orow.key = k.key
         ORDER BY leads DESC, visits DESC, ordered DESC, label ASC`,
        rangeParams,
      ),
    ]);

    const sessions = Number(sessionKpi.rows[0]?.n) || 0;
    const leads = Number(leadKpi.rows[0]?.n) || 0;
    const verified = Number(verifiedKpi.rows[0]?.n) || 0;
    const ordered = Number(orderKpi.rows[0]?.n) || 0;
    const revenue = Number(orderKpi.rows[0]?.revenue) || 0;
    const leadOrdered = Number(leadOrderedKpi.rows[0]?.n) || 0;

    const toDistribution = (rows: Array<{ key: string; label: string; visits: number; leads: number; verified: number; ordered: number; revenue: string | number }>) =>
      rows.map(row => ({
        ...row,
        visits: Number(row.visits) || 0,
        leads: Number(row.leads) || 0,
        verified: Number(row.verified) || 0,
        ordered: Number(row.ordered) || 0,
        revenue: Number(row.revenue) || 0,
      }));

    return {
      kpis: {
        sessions,
        leads,
        verified,
        ordered,
        leadOrdered,
        leadToOrderPct: leads > 0 ? Math.round((leadOrdered / leads) * 100) : 0,
        revenue,
      },
      funnel: funnel.rows,
      distributions: {
        qr: toDistribution(byQr.rows),
        channel: toDistribution(byChannel.rows),
      },
    };
  }
}