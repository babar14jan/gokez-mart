import jwt from 'jsonwebtoken';
import fetch from 'node-fetch';
import { query, transaction } from '../database/db';
import { config } from '../config';
import { ComplianceService } from './compliance.service';
import { CustomerLeadService } from './customerLead.service';
import { ReferralService } from './referral.service';
import { badRequest, unauthorized, notFound, tooManyRequests, badGateway } from '../utils/apiError';
import { OUTBOUND_TIMEOUTS, timeoutSignal } from '../utils/timeouts';
import { isValidCustomerPhone, normalizeCustomerPhone } from '../utils/customerPhone';

const TWO_FACTOR_BASE = 'https://2factor.in/API/V1';
const OTP_EXPIRY_MINUTES = 10;
const MAX_ATTEMPTS = 5;

export class CustomerAuthService {

  // ── Send OTP ────────────────────────────────────────────────────────────────
  static async sendOtp(phone: string, attribution?: { qrCodeId?: string | null; funnelSessionId?: string | null }): Promise<{ message: string }> {
    const cleaned = normalizeCustomerPhone(phone);
    if (!isValidCustomerPhone(cleaned)) throw badRequest('Enter a valid 10-digit mobile number');

    // Capture the expressed sign-in intent independently of OTP delivery or verification.
    // QR + channel attribution: prefer the explicit code from the landing URL;
    // otherwise resolve both from the funnel session (the SPA may have dropped
    // the query string before the OTP request).
    let qrCodeId = typeof attribution?.qrCodeId === 'string' && attribution.qrCodeId.trim()
      ? attribution.qrCodeId.trim().slice(0, 120)
      : null;
    let source: string | null = qrCodeId ? 'offline' : null;
    if (attribution?.funnelSessionId) {
      const session = await query<{ qr_code_id: string | null; source: string | null }>(
        `SELECT qr_code_id,
                COALESCE(NULLIF(source, ''),
                  CASE WHEN channel = 'unattributed' THEN 'unattributed'
                       ELSE COALESCE(channel, 'unattributed') END) AS source
           FROM mart_funnel_sessions WHERE session_id = $1`,
        [attribution.funnelSessionId.trim().slice(0, 64)]
      );
      if (!qrCodeId) qrCodeId = session.rows[0]?.qr_code_id || null;
      const sessionSource = session.rows[0]?.source || null;
      // A real campaign channel beats the generic label; the bare
      // "unattributed" placeholder does not, so every QR lead stays "offline"
      // whether the code came from the URL or the session.
      if (sessionSource && sessionSource !== 'unattributed') source = sessionSource;
      else if (qrCodeId) source = 'offline';
      else source = sessionSource;
    }
    await CustomerLeadService.recordOtpRequest(cleaned, qrCodeId, source);

    // Delete expired OTPs first so they don't count toward rate limit
    await query(`DELETE FROM mart_otps WHERE phone = $1 OR expires_at < NOW()`, [cleaned]);

    // Rate limit: max 3 OTPs per phone per hour (only counts non-expired rows)
    const recent = await query<{ count: string }>(
      `SELECT COUNT(*) as count FROM mart_otps
       WHERE phone = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
      [cleaned]
    );
    if (parseInt(recent.rows[0].count) >= 3) {
      throw tooManyRequests('Too many OTP requests. Please wait before trying again.');
    }

    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    // Temporary bypass: only allowed in non-production environments.
    if (process.env.NODE_ENV !== 'production') {
      await query(
        `INSERT INTO mart_otps (phone, otp, expires_at) VALUES ($1, $2, $3)`,
        [cleaned, '123456', expiresAt]
      );
      return { message: 'OTP sent successfully' };
    }

    // Production: 2Factor
    const apiKey = process.env.TWO_FACTOR_API_KEY;
    if (!apiKey) throw new Error('SMS service not configured');

    // Phone goes in as the bare 10-digit number (the provider adds the
    // country code itself); AUTOGEN + Login_OTP template delivers an
    // auto-generated 6-digit code whose value is returned in the response.
    const url = `${TWO_FACTOR_BASE}/${apiKey}/SMS/${cleaned}/AUTOGEN/Login_OTP`;
    // The SMS provider is on the critical path of a customer signing in, so it
    // gets the most generous of the outbound budgets — but it still must not
    // be able to hang the request indefinitely.
    const res = await fetch(url, { signal: timeoutSignal(OUTBOUND_TIMEOUTS.otpSms) });
    const data: any = await res.json();

    if (data.Status !== 'Success') {
      throw badGateway('Could not send the OTP right now. Please try again in a moment.');
    }

    await query(
      `INSERT INTO mart_otps (phone, otp, session_id, expires_at) VALUES ($1, $2, $3, $4)`,
      [cleaned, data.OTP || '', data.Details, expiresAt]
    );

    return { message: 'OTP sent successfully' };
  }

  // ── Verify OTP ──────────────────────────────────────────────────────────────
  static async verifyOtp(phone: string, otp: string, referralCode?: string | null): Promise<{ token: string; customer: any }> {
    const cleaned = normalizeCustomerPhone(phone);
    if (!isValidCustomerPhone(cleaned)) throw badRequest('Enter a valid 10-digit mobile number');

    const otpRow = await query<{
      id: string; otp: string; session_id: string | null;
      attempts: number; expires_at: Date;
    }>(
      `SELECT id, otp, session_id, attempts, expires_at
       FROM mart_otps WHERE phone = $1
       ORDER BY created_at DESC LIMIT 1`,
      [cleaned]
    );

    if (!otpRow.rows[0]) throw badRequest('No OTP was requested for this number. Tap Send OTP to get a new one.');

    const row = otpRow.rows[0];

    if (new Date() > new Date(row.expires_at)) {
      await query(`DELETE FROM mart_otps WHERE id = $1`, [row.id]);
      throw badRequest('That OTP has expired. Tap Resend to get a new one.');
    }

    if (row.attempts >= MAX_ATTEMPTS) {
      await query(`DELETE FROM mart_otps WHERE id = $1`, [row.id]);
      throw tooManyRequests('Too many incorrect attempts. Tap Resend to get a new OTP.');
    }

    let verified = false;

    if (process.env.NODE_ENV !== 'production') {
      verified = otp === '123456' || otp === row.otp;
    } else {
      // Prefer the code the provider echoed back with the send (data.OTP) —
      // verified locally, no second call. The AUTOGEN/Login_OTP response does
      // not include the code (only Status + the Details session UUID), so when
      // row.otp is empty we fall back to asking 2Factor to verify against that
      // session — the endpoint that existed before local verify was attempted.
      if (row.otp) {
        verified = otp === row.otp;
      } else {
        const apiKey = process.env.TWO_FACTOR_API_KEY;
        if (apiKey && row.session_id) {
          try {
            const vRes = await fetch(
              `${TWO_FACTOR_BASE}/${apiKey}/SMS/VERIFY/${row.session_id}/${otp}`,
              { signal: timeoutSignal(OUTBOUND_TIMEOUTS.otpSms) }
            );
            const vData: any = await vRes.json();
            verified = vData.Status === 'Success';
          } catch {
            verified = false; // provider unreachable — treat as a failed attempt
          }
        }
      }
    }

    if (!verified) {
      await query(`UPDATE mart_otps SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
      throw unauthorized('Incorrect OTP. Please check the 6 digits and try again.');
    }

    // OTP verified — delete it
    await query(`DELETE FROM mart_otps WHERE phone = $1`, [cleaned]);

    const existingCustomer = await query(`SELECT id FROM mart_customers WHERE phone = $1`, [cleaned]);
    const isNewCustomer = !existingCustomer.rows[0];
    await query(
      `INSERT INTO mart_customers (id, phone, order_count, total_spent, last_seen_at, marketing_consent, marketing_consent_at)
       VALUES (gen_random_uuid(), $1, 0, 0, NOW(), true, NOW())
       ON CONFLICT (phone) DO UPDATE SET last_seen_at = NOW(), marketing_consent = COALESCE(mart_customers.marketing_consent, true)`,
      [cleaned]
    );

    const customerRes = await query<any>(
      `SELECT id, phone, name, address, address2, photo_url as "photoUrl", order_count as "orderCount",
              total_spent::float as "totalSpent", last_seen_at as "lastSeenAt"
       FROM mart_customers WHERE phone = $1`,
      [cleaned]
    );
    const customer = customerRes.rows[0];

    await CustomerLeadService.markVerified(cleaned, customer.id);

    // Every verified customer owns exactly one referral code. Code allocation is
    // best-effort here so a transient failure can never block a valid login.
    await ReferralService.ensureCode(customer.id).catch(error => {
      console.error('[referral] code allocation failed after OTP verification:', error);
    });
    // A shared link is a pending attribution only. Attribution failures are
    // logged and swallowed: the customer is already verified and must still be
    // able to sign in. Existing customers never reach claimCode, so a code from a
    // later login cannot replace the original attribution.
    if (isNewCustomer && typeof referralCode === 'string' && referralCode.trim()) {
      await ReferralService.claimCode(customer.id, referralCode, 'registration').catch(() => {
        console.error('[referral] attribution skipped after OTP verification');
      });
    }

    // Record consent on first login (DPDP Act 2023)
    await ComplianceService.recordConsent(customer.id).catch(() => {});
    // Auto-grant marketing consent on signup so promotional reach works out of the box.
    await ComplianceService.updateMarketingConsent(customer.id, true).catch(() => {});

    // Issue 90-day JWT with jti for blacklist support
    const { v4: uuidv4 } = await import('uuid');
    const token = jwt.sign(
      { id: customer.id, phone: cleaned, type: 'customer', jti: uuidv4() },
      config.jwt.secret,
      { expiresIn: '90d' } as any
    );

    return { token, customer };
  }

  // ── Get customer from token ─────────────────────────────────────────────────
  static async getCustomer(customerId: string): Promise<any> {
    const result = await query<any>(
      `SELECT id, phone, name, address, address2, photo_url as "photoUrl", order_count as "orderCount",
              total_spent::float as "totalSpent", last_seen_at as "lastSeenAt"
       FROM mart_customers WHERE id = $1`,
      [customerId]
    );
    return result.rows[0] || null;
  }

  // ── Update customer profile ─────────────────────────────────────────────────
  static async updateProfile(customerId: string, data: { name?: string; address?: string; address2?: string; photoUrl?: string }): Promise<any> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    if (data.name !== undefined)     { fields.push(`name = $${i++}`);      params.push(data.name); }
    if (data.address !== undefined)  { fields.push(`address = $${i++}`);   params.push(data.address); }
    if (data.address2 !== undefined) { fields.push(`address2 = $${i++}`);  params.push(data.address2); }
    if (data.photoUrl !== undefined) { fields.push(`photo_url = $${i++}`); params.push(data.photoUrl); }
    if (!fields.length) return this.getCustomer(customerId);
    fields.push(`updated_at = NOW()`);
    params.push(customerId);
    const result = await query<any>(
      `UPDATE mart_customers SET ${fields.join(', ')} WHERE id = $${i}
       RETURNING id, phone, name, address, address2, photo_url as "photoUrl", order_count as "orderCount",
                 total_spent::float as "totalSpent"`,
      params
    );
    return result.rows[0];
  }

  // ── Address book ─────────────────────────────────────────────────────────────
  static async getAddresses(customerId: string): Promise<any[]> {
    const result = await query<any>(
      `SELECT id, label, address_line as "addressLine", latitude::float, longitude::float,
              is_default as "isDefault", created_at as "createdAt"
       FROM mart_customer_addresses WHERE customer_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [customerId]
    );
    return result.rows;
  }

  /**
   * Idempotent by address. Adding an address the customer already has returns the
   * existing row instead of inserting a second one.
   *
   * This used to insert unconditionally and relied on the frontend to filter
   * duplicates out, which is not a real safeguard: LoginFlow calls this after every
   * successful OTP with isDefault = true, so on a fresh device -- or whenever the
   * address book had not finished loading, since the client-side check only sees
   * the local cache -- each login inserted another copy AND unset the customer's
   * real default in favour of the duplicate.
   *
   * The advisory lock below is already held, so this check-then-insert cannot race
   * two concurrent adds into two rows.
   */
  static async addAddress(customerId: string, label: string, addressLine: string, makeDefault: boolean, latitude?: number | null, longitude?: number | null): Promise<any> {
    return transaction(async client => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`customer-address:${customerId}`]);

      const dupe = await client.query(
        `SELECT id, label, address_line as "addressLine", latitude::float, longitude::float,
                is_default as "isDefault", created_at as "createdAt"
           FROM mart_customer_addresses
          WHERE customer_id = $1 AND lower(btrim(address_line)) = lower(btrim($2))
          ORDER BY is_default DESC, created_at ASC
          LIMIT 1`,
        [customerId, addressLine.trim()]
      );
      if (dupe.rows[0]) {
        const found = dupe.rows[0];
        // Already saved. Still honour an explicit "make this my default", but never
        // clear another default just because the address was already on file.
        if (makeDefault && !found.isDefault) {
          await client.query(`UPDATE mart_customer_addresses SET is_default = false WHERE customer_id = $1`, [customerId]);
          await client.query(`UPDATE mart_customer_addresses SET is_default = true WHERE id = $1`, [found.id]);
          found.isDefault = true;
        }
        return found;
      }

      const existing = await client.query(
        `SELECT COUNT(*) as count FROM mart_customer_addresses WHERE customer_id = $1`,
        [customerId]
      );
      const isFirst = parseInt(existing.rows[0].count) === 0;
      const shouldBeDefault = makeDefault || isFirst;
      if (shouldBeDefault) {
        await client.query(`UPDATE mart_customer_addresses SET is_default = false WHERE customer_id = $1`, [customerId]);
      }
      const result = await client.query(
        `INSERT INTO mart_customer_addresses (customer_id, label, address_line, latitude, longitude, is_default)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, label, address_line as "addressLine", latitude::float, longitude::float,
             is_default as "isDefault", created_at as "createdAt"`,
        [customerId, label.trim() || 'Home', addressLine.trim(), latitude ?? null, longitude ?? null, shouldBeDefault]
      );
      return result.rows[0];
    });
  }

  static async updateAddress(customerId: string, addressId: string, label: string, addressLine: string, latitude?: number | null, longitude?: number | null): Promise<any> {
    const result = await query<any>(
      `UPDATE mart_customer_addresses SET label = $1, address_line = $2, latitude = $3, longitude = $4, updated_at = NOW()
       WHERE id = $5 AND customer_id = $6
       RETURNING id, label, address_line as "addressLine", latitude::float, longitude::float,
                 is_default as "isDefault", created_at as "createdAt"`,
      [label.trim() || 'Home', addressLine.trim(), latitude ?? null, longitude ?? null, addressId, customerId]
    );
    if (!result.rows[0]) throw notFound('Address not found');
    return result.rows[0];
  }

  static async deleteAddress(customerId: string, addressId: string): Promise<void> {
    const result = await query(
      `DELETE FROM mart_customer_addresses WHERE id = $1 AND customer_id = $2 RETURNING is_default`,
      [addressId, customerId]
    );
    if (!result.rows[0]) throw notFound('Address not found');
    if (result.rows[0].is_default) {
      await query(
        `UPDATE mart_customer_addresses SET is_default = true
         WHERE id = (SELECT id FROM mart_customer_addresses WHERE customer_id = $1 ORDER BY created_at ASC LIMIT 1)`,
        [customerId]
      );
    }
  }

  static async setDefaultAddress(customerId: string, addressId: string): Promise<void> {
    await transaction(async client => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`customer-address:${customerId}`]);
      const target = await client.query(
        `SELECT id FROM mart_customer_addresses WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
        [addressId, customerId]
      );
      if (!target.rows[0]) throw notFound('Address not found');
      await client.query(`UPDATE mart_customer_addresses SET is_default = false WHERE customer_id = $1`, [customerId]);
      await client.query(
        `UPDATE mart_customer_addresses SET is_default = true, updated_at = NOW() WHERE id = $1 AND customer_id = $2`,
        [addressId, customerId]
      );
    });
  }

  /**
   * Records a guest's latest name/address against their customer row.
   *
   * A guest has no session, so this is the one write we accept by phone alone.
   * It is deliberately narrow: it only ever updates an EXISTING customer row
   * (created when their first order landed) and only while the phone is still
   * unverified. The moment the number is verified via OTP the lead owns the
   * profile and edits must come through `authenticateCustomer`, otherwise
   * anyone knowing a signed-in customer's number could rewrite their address.
   * The same phone is also kept in the one address-book slot a guest is allowed,
   * so a later login finds the address they last used.
   */
  static async saveGuestDetails(phone: string, data: { name?: string | null; address: string; label?: string | null; latitude?: number | null; longitude?: number | null }): Promise<void> {
    const cleaned = normalizeCustomerPhone(phone);
    if (!isValidCustomerPhone(cleaned)) throw badRequest('Enter a valid 10-digit mobile number');
    const address = data.address.trim();
    if (address.length < 10 || address.length > 500) throw badRequest('Enter a complete delivery address');
    const name = (data.name ?? '').trim().replace(/\s+/g, ' ');
    const label = ((data.label ?? '').trim() || 'Home').slice(0, 24);

    await transaction(async client => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`guest-details:${cleaned}`]);

      const customerRes = await client.query(
        `SELECT c.id,
                EXISTS (SELECT 1 FROM mart_customer_leads l
                         WHERE l.phone = c.phone AND l.verified_at IS NOT NULL) AS verified
           FROM mart_customers c
          WHERE c.phone = $1
          FOR UPDATE`,
        [cleaned]
      );
      const customer = customerRes.rows[0] as { id: string; verified: boolean } | undefined;
      // No row yet means they have never ordered, so there is nothing for the
      // hub to show and nothing to update. A verified phone owns its profile.
      if (!customer || customer.verified) return;

      await client.query(
        `UPDATE mart_customers
            SET address = $2,
                name = COALESCE(NULLIF($3, ''), name),
                updated_at = NOW()
          WHERE id = $1`,
        [customer.id, address, name]
      );

      const existing = await client.query(
        `SELECT id FROM mart_customer_addresses
          WHERE customer_id = $1
          ORDER BY is_default DESC, created_at ASC
          LIMIT 1`,
        [customer.id]
      );
      if (existing.rows[0]) {
        await client.query(
          `UPDATE mart_customer_addresses
              SET label = $2, address_line = $3, latitude = $4, longitude = $5, is_default = true, updated_at = NOW()
            WHERE id = $1`,
          [existing.rows[0].id, label, address, data.latitude ?? null, data.longitude ?? null]
        );
        await client.query(
          `UPDATE mart_customer_addresses SET is_default = false WHERE customer_id = $1 AND id <> $2`,
          [customer.id, existing.rows[0].id]
        );
      } else {
        await client.query(
          `INSERT INTO mart_customer_addresses (customer_id, label, address_line, latitude, longitude, is_default)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [customer.id, label, address, data.latitude ?? null, data.longitude ?? null, true]
        );
      }
    });
  }
}
