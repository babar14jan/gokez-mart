/**
 * Product name normalisation and local name limits.
 *
 * Product names are intentionally unbounded: long scraped titles must survive
 * import intact and are clamped visually by the storefront. The local (Hindi)
 * name stays bounded because it is rendered beside the main name.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL
  || 'postgresql://postgres:postgres@localhost:5433/gokez_mart_test';
process.env.MART_JWT_SECRET = 'product-name-limits-test-secret';

import {
  MAX_LOCAL_NAME_LENGTH,
  normalizeProductName,
  normalizeLocalName,
} from '../src/services/product.service';

describe('Product name limits', () => {
  test('a long product name is accepted without truncation', () => {
    const name = 'Amul Taaza Homogenised Toned Milk 500 ml Family Pack Offer Bundle';
    assert.equal(normalizeProductName(name), name);
  });

  test('an empty or whitespace-only name is rejected', () => {
    assert.throws(() => normalizeProductName(''), /required/);
    assert.throws(() => normalizeProductName('   '), /required/);
    assert.throws(() => normalizeProductName(undefined), /required/);
  });

  test('a name is trimmed and its internal whitespace collapsed', () => {
    assert.equal(normalizeProductName('  Fresh   Yellow  Capsicum '), 'Fresh Yellow Capsicum');
  });

  test('a local name at the limit is accepted', () => {
    const localName = 'b'.repeat(MAX_LOCAL_NAME_LENGTH);
    assert.equal(normalizeLocalName(localName), localName);
  });

  test('a local name over the limit is rejected', () => {
    const localName = 'b'.repeat(MAX_LOCAL_NAME_LENGTH + 1);
    assert.throws(() => normalizeLocalName(localName), /30 characters or fewer/);
  });

  test('an absent local name becomes null rather than an empty string', () => {
    assert.equal(normalizeLocalName(undefined), null);
    assert.equal(normalizeLocalName(null), null);
    assert.equal(normalizeLocalName(''), null);
    assert.equal(normalizeLocalName('   '), null);
  });

  test('the local name limit stays bounded', () => {
    assert.ok(MAX_LOCAL_NAME_LENGTH <= 30);
  });
});
