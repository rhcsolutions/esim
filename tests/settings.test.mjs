import assert from 'node:assert/strict';
import test from 'node:test';
import { secretEnds } from '../src/lib/secret-ends.ts';

test('a stored key shows its first and last 4 characters, a short one nothing', () => {
  assert.equal(secretEnds('sk_test_abcdefghijklWXYZ'), 'sk_t…WXYZ');
  assert.equal(secretEnds('abcdefghijklmnop'), 'abcd…mnop');
  assert.equal(secretEnds('abcdefghijklmno'), '');
  assert.equal(secretEnds(''), '');
});
