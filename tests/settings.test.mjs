import assert from 'node:assert/strict';
import test from 'node:test';
import { isNif } from '../src/lib/nif.ts';
import { secretEnds } from '../src/lib/secret-ends.ts';

test('a stored key shows its first and last 4 characters, a short one nothing', () => {
  assert.equal(secretEnds('sk_test_abcdefghijklWXYZ'), 'sk_t…WXYZ');
  assert.equal(secretEnds('abcdefghijklmnop'), 'abcd…mnop');
  assert.equal(secretEnds('abcdefghijklmno'), '');
  assert.equal(secretEnds(''), '');
});

test('a tax number with a typing mistake is noticed', () => {
  for (const ok of ['123456789', '500000000']) assert.ok(isNif(ok), ok);
  for (const bad of ['123456780', '213456789', '12345678', 'PT123456789', '']) assert.ok(!isNif(bad), bad);
});
