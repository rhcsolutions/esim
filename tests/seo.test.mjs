// Payment logos, and the languages written out in the addresses.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { methodsOn, payLogos } from '../src/lib/pay-methods.ts';
import { LANGUAGES } from '../src/lib/languages.ts';

const on = (value, available = true) => ({ available, display_preference: { value } });
const ANSWER = { data: [{ id: 'other', is_default: false, active: true, bizum: on('on') }, { id: 'pmc', is_default: true, active: true, card: on('on'), blik: on('on'), kakao_pay: on('on'), ideal: on('off'), giropay: on('on', false), klarna: on('on') }] };
const ids = (l) => l.map((m) => m.id);

test('reads what is switched on and available in the default configuration', () => {
  assert.deepEqual(methodsOn(ANSWER), ['card', 'blik', 'kakao_pay', 'klarna']);
  assert.deepEqual(methodsOn(null), []);
  assert.deepEqual(methodsOn({ data: [] }), []);
});

test('shows only what can be paid with in the currency', () => {
  const m = methodsOn(ANSWER);
  assert.ok(ids(payLogos(m, ['stripe'], ['pln'])).includes('blik'));
  assert.ok(!ids(payLogos(m, ['stripe'], ['eur'])).includes('blik'));
  assert.ok(!ids(payLogos(m, ['stripe'], ['eur', 'pln', 'usd'])).includes('kakao_pay'));
  assert.ok(!ids(payLogos(m, ['stripe'], ['ils'])).includes('klarna'));
  assert.deepEqual(payLogos(m, [], ['eur']), []);
  assert.deepEqual(ids(payLogos(null, ['revolut'], ['eur'])), ['visa', 'mastercard', 'revolut_pay']);
  assert.ok(!ids(payLogos(null, ['stripe'], ['eur'])).includes('klarna'));
});

test('every logo that is shown has its file', () => {
  const every = ['card', 'apple_pay', 'google_pay', 'link', 'revolut_pay', 'klarna', 'amazon_pay', 'alipay', 'ideal', 'wero', 'bancontact', 'eps', 'blik', 'p24', 'twint', 'bizum', 'mb_way', 'multibanco', 'satispay', 'mobilepay', 'pay_by_bank', 'sepa_debit', 'bacs_debit', 'us_bank_account', 'acss_debit'];
  const shown = payLogos(every, ['stripe'], ['eur', 'usd', 'gbp', 'chf', 'pln', 'cad']);
  assert.equal(shown.length, 31);
  for (const m of shown) assert.equal(fs.existsSync(new URL(`../public/pay/${m.id}.svg`, import.meta.url)), m.logo, m.id);
});

test('the addresses know every language', () => {
  const proxy = fs.readFileSync(new URL('../src/proxy.ts', import.meta.url), 'utf8');
  const lists = [...proxy.matchAll(/'\/\(([a-z|]+)\)/g)].map((m) => m[1].split('|').sort());
  const want = Object.keys(LANGUAGES).filter((l) => l !== 'en').sort();
  assert.equal(lists.length, 2);
  const config = fs.readFileSync(new URL('../next.config.mjs', import.meta.url), 'utf8');
  lists.push(/:lang\(([a-z|]+)\)/.exec(config)[1].split('|').sort());
  for (const l of lists) assert.deepEqual(l, want);
});
