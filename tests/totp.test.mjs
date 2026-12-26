// Two-step sign-in codes, against the published test values of RFC 6238
// (SHA-1, secret "12345678901234567890"): `node --test tests/totp.test.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';
import { base32Decode, base32Encode, codeAt, matchTotp, newTotpSecret, totpUri } from '../src/lib/totp.ts';

const SECRET = base32Encode(Buffer.from('12345678901234567890'));
// time in seconds -> the last six digits of the RFC's eight-digit value
const VECTORS = [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']];

test('the secret is the RFC one in base32, and decodes back', () => {
  assert.equal(SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(base32Decode(SECRET).toString(), '12345678901234567890');
});

for (const [t, code] of VECTORS) {
  test(`the code at ${t} s is ${code}`, () => {
    assert.equal(codeAt(SECRET, Math.floor(t / 30)), code);
    assert.equal(matchTotp(SECRET, code, t * 1000), Math.floor(t / 30));
  });
}

test('a code is accepted one step early or late, and no further', () => {
  const t = 1234567890;
  const code = codeAt(SECRET, Math.floor(t / 30));
  assert.equal(matchTotp(SECRET, code, (t + 30) * 1000), Math.floor(t / 30));
  assert.equal(matchTotp(SECRET, code, (t - 30) * 1000), Math.floor(t / 30));
  assert.equal(matchTotp(SECRET, code, (t + 90) * 1000), -1);
  assert.equal(matchTotp(SECRET, code, (t - 90) * 1000), -1);
});

test('anything that is not six digits is refused', () => {
  const t = 59;
  for (const bad of ['', '28708', '2870822', 'abcdef', '28708x', '000000']) assert.equal(matchTotp(SECRET, bad, t * 1000), -1, bad);
});

test('a code typed the way apps show it, with a space, is accepted', () => {
  assert.equal(matchTotp(SECRET, '287 082', 59 * 1000), 1);
});

test('a new secret is 32 base32 characters and differs each time', () => {
  const a = newTotpSecret();
  const b = newTotpSecret();
  assert.match(a, /^[A-Z2-7]{32}$/);
  assert.notEqual(a, b);
});

test('the QR link names the account and the issuer', () => {
  const uri = totpUri(SECRET, 'owner@example.com', 'RHC eSIM');
  assert.ok(uri.startsWith('otpauth://totp/'));
  const u = new URL(uri);
  assert.equal(u.searchParams.get('secret'), SECRET);
  assert.equal(u.searchParams.get('issuer'), 'RHC eSIM');
  assert.ok(decodeURIComponent(u.pathname).includes('owner@example.com'));
});
