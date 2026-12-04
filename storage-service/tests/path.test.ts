import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { normalizeRelativeKey, safeResolve } from '../src/utils/path';

test('normalizeRelativeKey keeps file extensions', () => {
  assert.equal(normalizeRelativeKey('image.webp'), 'image.webp');
  assert.equal(normalizeRelativeKey('products/hero-banner.png'), 'products/hero-banner.png');
  assert.equal(normalizeRelativeKey('a/b/c.MY-FILE_2.webp'), 'a/b/c.MY-FILE_2.webp');
});

test('normalizeRelativeKey strips traversal and junk', () => {
  assert.throws(() => normalizeRelativeKey('../secrets'), /Invalid file key/);
  assert.throws(() => normalizeRelativeKey('a/../../b'), /Invalid file key/);
  assert.equal(normalizeRelativeKey('/leading/slash.webp'), 'leading/slash.webp');
  assert.equal(normalizeRelativeKey('weird name!.webp'), 'weird-name-.webp');
  assert.equal(normalizeRelativeKey(''), '');
});

test('safeResolve keeps the extension and stays inside the root', () => {
  const target = safeResolve('category', 'photo.webp');
  assert.equal(path.basename(target), 'photo.webp');
  assert.ok(target.startsWith(path.resolve(process.env.STORAGE_ROOT || '/opt/gokez-mart')));
});

test('safeResolve rejects traversal and unknown folders', () => {
  assert.throws(() => safeResolve('category', '../../etc/passwd'), /Invalid file key|Path traversal/);
  assert.throws(() => safeResolve('not-a-folder', 'photo.webp'), /Invalid folder/);
});
