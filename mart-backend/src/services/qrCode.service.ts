import { randomBytes, createHash } from 'crypto';
import { query } from '../database/db';

export type QrType = 'campaign' | 'store' | 'event' | 'general' | 'custom';
export type QrStatus = 'active' | 'paused' | 'archived';

export interface QrCodeInput {
  code?: unknown;
  label?: unknown;
  qrType?: unknown;
  campaignId?: unknown;
  storeId?: unknown;
  zoneId?: unknown;
  landingPath?: unknown;
  status?: unknown;
  expiresAt?: unknown;
}

export interface QrCodeListFilters {
  status?: QrStatus | 'all';
  qrType?: QrType | 'all';
  search?: string;
  limit?: number;
  offset?: number;
}

export interface QrCodeRow {
  id: string;
  code: string;
  label: string;
  qrType: QrType;
  campaignId: string | null;
  campaignTitle: string | null;
  storeId: string | null;
  storeName: string | null;
  zoneId: string | null;
  zoneName: string | null;
  landingPath: string;
  status: QrStatus;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  shortUrl: string;
}

const QR_TYPES: QrType[] = ['campaign', 'store', 'event', 'general', 'custom'];
const QR_STATUSES: QrStatus[] = ['active', 'paused', 'archived'];
const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function uuid(value: unknown): string | null {
  const candidate = text(value, 40);
  return candidate && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate)
    ? candidate
    : null;
}

function qrType(value: unknown, fallback: QrType = 'general'): QrType {
  return typeof value === 'string' && QR_TYPES.includes(value as QrType) ? value as QrType : fallback;
}

function qrStatus(value: unknown, fallback: QrStatus = 'active'): QrStatus {
  return typeof value === 'string' && QR_STATUSES.includes(value as QrStatus) ? value as QrStatus : fallback;
}

function landingPath(value: unknown): string {
  const candidate = text(value, 500) ?? '/';
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\') || /[\s]/.test(candidate)) return '/';
  return candidate;
}

function expiresAt(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T23:59:59.999+05:30`)
    : new Date(raw);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
}

function newCode(): string {
  return Array.from(randomBytes(9))
    .map(byte => CODE_ALPHABET[byte % CODE_ALPHABET.length])
    .join('');
}

function hashIp(ip: string | undefined): string | null {
  if (!ip) return null;
  return createHash('sha256').update(ip).digest('hex');
}

export class QrCodeService {
  static async list(filters: QrCodeListFilters, origin: string) {
    const params: unknown[] = [];
    const conditions = ['TRUE'];

    if (filters.status && filters.status !== 'all') {
      params.push(filters.status);
      conditions.push(`qc.status = $${params.length}`);
    }
    if (filters.qrType && filters.qrType !== 'all') {
      params.push(filters.qrType);
      conditions.push(`qc.qr_type = $${params.length}`);
    }
    const search = text(filters.search, 120);
    if (search) {
      const pattern = search.replace(/[%_]/g, '\\$&');
      params.push(`%${pattern}%`);
      conditions.push(`(qc.label ILIKE $${params.length} OR qc.code ILIKE $${params.length})`);
    }

    const listWhere = conditions.join(' AND ');
    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 200);
    const offset = Math.max(filters.offset ?? 0, 0);
    const [countResult, codesResult] = await Promise.all([
      query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM mart_qr_codes qc WHERE ${listWhere}`,
        params,
      ),
      query<Omit<QrCodeRow, 'shortUrl'>>(
        `SELECT qc.id, qc.code, qc.label, qc.qr_type AS "qrType",
                qc.campaign_id AS "campaignId", c.title AS "campaignTitle",
                qc.store_id AS "storeId", s.name AS "storeName",
                qc.zone_id AS "zoneId", z.name AS "zoneName",
                qc.landing_path AS "landingPath", qc.status,
                qc.expires_at AS "expiresAt", qc.created_at AS "createdAt", qc.updated_at AS "updatedAt"
           FROM mart_qr_codes qc
           LEFT JOIN mart_campaigns c ON c.id = qc.campaign_id
           LEFT JOIN mart_stores s ON s.id = qc.store_id
           LEFT JOIN mart_zones z ON z.id = qc.zone_id
          WHERE ${listWhere}
          ORDER BY qc.created_at DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      ),
    ]);

    const total = countResult.rows[0]?.count ?? 0;
    const rows: QrCodeRow[] = codesResult.rows.map(row => ({
      ...row,
      shortUrl: `${origin}/q/${row.code}`,
    }));

    return {
      rows,
      pagination: { total, limit, offset, hasMore: offset + rows.length < total },
    };
  }

  static async create(input: QrCodeInput, adminId: string | null) {
    const label = text(input.label, 120);
    if (!label) throw new Error('Label is required');
    const type = qrType(input.qrType);
    const status = qrStatus(input.status);
    const path = landingPath(input.landingPath);
    const expiry = expiresAt(input.expiresAt);
    const campaignId = uuid(input.campaignId);
    const storeId = uuid(input.storeId);
    const zoneId = uuid(input.zoneId);
    const requestedCode = text(input.code, 120)?.toLowerCase().replace(/[^a-z0-9-_]/g, '') || '';

    if (requestedCode) {
      if (requestedCode.length < 3 || requestedCode.length > 120) {
        throw new Error('Code must be 3–120 characters (letters, numbers, - or _)');
      }
      try {
        const { rows } = await query(
          `INSERT INTO mart_qr_codes
             (code, label, qr_type, campaign_id, store_id, zone_id, landing_path, status, expires_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id`,
          [requestedCode, label, type, campaignId, storeId, zoneId, path, status, expiry, adminId],
        );
        return this.findById(rows[0].id);
      } catch (error: any) {
        if (error?.code === '23505') throw new Error('That code is already in use');
        throw error;
      }
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const { rows } = await query(
          `INSERT INTO mart_qr_codes
             (code, label, qr_type, campaign_id, store_id, zone_id, landing_path, status, expires_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id`,
          [newCode(), label, type, campaignId, storeId, zoneId, path, status, expiry, adminId],
        );
        return this.findById(rows[0].id);
      } catch (error: any) {
        if (error?.code !== '23505') throw error;
      }
    }
    throw new Error('Could not allocate a unique QR code');
  }

  static async update(id: string, input: QrCodeInput) {
    const sets: string[] = ['updated_at = NOW()'];
    const params: unknown[] = [];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    if ('label' in input) {
      const label = text(input.label, 120);
      if (!label) throw new Error('Label is required');
      set('label', label);
    }
    if ('qrType' in input) set('qr_type', qrType(input.qrType));
    if ('landingPath' in input) set('landing_path', landingPath(input.landingPath));
    if ('campaignId' in input) set('campaign_id', uuid(input.campaignId));
    if ('storeId' in input) set('store_id', uuid(input.storeId));
    if ('zoneId' in input) set('zone_id', uuid(input.zoneId));
    if ('status' in input) set('status', qrStatus(input.status));
    if ('expiresAt' in input) set('expires_at', expiresAt(input.expiresAt));

    params.push(id);
    const { rows } = await query(`UPDATE mart_qr_codes SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id`, params);
    if (rows.length === 0) return null;
    return this.findById(id);
  }

  static async archive(id: string) {
    const { rows } = await query(`UPDATE mart_qr_codes SET status = 'archived', updated_at = NOW() WHERE id = $1 RETURNING id`, [id]);
    return rows.length > 0;
  }

  static async findById(id: string, origin = ''): Promise<(Record<string, any> & { shortUrl?: string }) | null> {
    const { rows } = await query<Record<string, any>>(
      `SELECT qc.id, qc.code, qc.label, qc.qr_type AS "qrType",
              qc.campaign_id AS "campaignId", c.title AS "campaignTitle",
              qc.store_id AS "storeId", s.name AS "storeName",
              qc.zone_id AS "zoneId", z.name AS "zoneName",
              qc.landing_path AS "landingPath", qc.status,
              qc.expires_at AS "expiresAt", qc.created_at AS "createdAt", qc.updated_at AS "updatedAt"
         FROM mart_qr_codes qc
         LEFT JOIN mart_campaigns c ON c.id = qc.campaign_id
         LEFT JOIN mart_stores s ON s.id = qc.store_id
         LEFT JOIN mart_zones z ON z.id = qc.zone_id
        WHERE qc.id = $1`,
      [id],
    );
    if (rows.length === 0) return null;
    return { ...rows[0], shortUrl: origin ? `${origin}/q/${rows[0].code}` : undefined };
  }

  static async findByCode(code: string) {
    const { rows } = await query<{ code: string; landingPath: string; status: QrStatus; expiresAt: string | null; id: string }>(
      `SELECT id, code, landing_path AS "landingPath", status, expires_at AS "expiresAt"
         FROM mart_qr_codes
        WHERE code = $1
        LIMIT 1`,
      [code],
    );
    return rows[0] ?? null;
  }

  static async recordScan(params: {
    qrCodeId?: string | null;
    code: string;
    sessionId?: string;
    userAgent?: string;
    referrer?: string;
    ip?: string;
  }) {
    await query(
      `INSERT INTO mart_qr_scans (qr_code_id, code, session_id, user_agent, referrer, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        params.qrCodeId || null,
        params.code.slice(0, 120),
        text(params.sessionId, 64),
        text(params.userAgent, 300),
        text(params.referrer, 300),
        hashIp(params.ip),
      ],
    );
  }
}
