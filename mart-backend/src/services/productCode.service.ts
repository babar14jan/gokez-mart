const LEGACY_PRODUCT_CODE_PATTERN = /^[A-Z]{2,6}-[0-9]{4,}$/;
const NEW_PRODUCT_CODE_PATTERN = /^GM-([A-Z]{2,6})-([A-Z]{2,6})-([0-9]{6,})$/;

export interface ParsedProductCode {
  categorySegment: string;
  subcategorySegment: string;
  sequence: number;
}

export async function allocateProductCode(
  client: any,
  categoryId: string | null,
  subcategoryId: string | null
): Promise<string> {
  const result = await client.query('SELECT mart_allocate_product_code($1, $2)', [categoryId, subcategoryId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  const code = row?.mart_allocate_product_code ?? row?.allocate_product_code ?? row?.code ?? row?.[0];
  return typeof code === 'string' ? code : String(code ?? '');
}

export function normalizeLegacyProductCode(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const code = value.trim().toUpperCase();
  return LEGACY_PRODUCT_CODE_PATTERN.test(code) || NEW_PRODUCT_CODE_PATTERN.test(code) ? code : null;
}

export function parseProductCode(value: unknown): ParsedProductCode | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().toUpperCase().match(NEW_PRODUCT_CODE_PATTERN);
  if (!match) return null;
  return {
    categorySegment: match[1],
    subcategorySegment: match[2],
    sequence: Number(match[3]),
  };
}
