// The store's own arithmetic and readers: currencies, the rate card, the
// workers list, payment page addresses, and Revolut's signature.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { businessPrice, convert, currencyOfCountry, parseEcb, ratesFresh } from '../src/lib/fx.ts';
import { parseRateCard } from '../src/lib/firsty/rate-card-parse.ts';
import { isPaymentPage, parseWorkers } from '../src/lib/checkout-url.ts';
import { verifyRevolutDelivery } from '../src/lib/firsty/revolut.ts';

const XML = "<Cube time='2026-12-24'><Cube currency='USD' rate='1.10'/><Cube currency='CZK' rate='25'/><Cube currency='JPY' rate='160'/></Cube>";

test('reads the ECB file and keeps only the currencies of the store', () => {
  const r = parseEcb(XML);
  assert.deepEqual(r, { day: '2026-12-24', perEuro: { eur: 1, usd: 1.1, czk: 25 } });
  assert.equal(parseEcb('<html>maintenance</html>'), null);
  assert.equal(parseEcb("<Cube time='2026-12-24'><Cube currency='CZK' rate='25'/></Cube>"), null);
});

test('converts with the margin and never rounds down', () => {
  const r = parseEcb(XML);
  assert.equal(convert(1000, 'eur', 'eur', r, 2), 1000);
  assert.equal(convert(1000, 'eur', 'usd', r, 0), 1100);
  assert.equal(convert(1000, 'eur', 'usd', r, 2), 1130); // 11.22 -> next 0.10
  assert.equal(convert(1000, 'eur', 'czk', r, 0), 25000);
  assert.equal(convert(1000, 'eur', 'gbp', r, 0), null);
  assert.equal(convert(1000, 'eur', 'usd', null, 0), null);
});

test('old rates are not used', () => {
  const r = parseEcb(XML);
  assert.equal(ratesFresh(r, Date.parse('2027-01-02T00:00:00Z')), true);
  assert.equal(ratesFresh(r, Date.parse('2027-01-04T00:00:00Z')), false);
});

test('the business discount starts at the set number of eSIMs', () => {
  assert.equal(businessPrice(1000, 9, 10, 15), 1000);
  assert.equal(businessPrice(1000, 10, 10, 15), 850);
  assert.equal(businessPrice(1000, 50, 10, 0), 1000);
  assert.equal(currencyOfCountry('il'), 'ils');
});

test('reads a pasted rate card in both shapes, and says which names it does not know', () => {
  const cells = 'Country\n1 GB\n2 GB\nFrance\n€1.00\n€2.50\nAtlantis\n€3.00\n€4.00\nCzech Republic\n€1,234.50\n€5.00\n';
  const r = parseRateCard(cells);
  assert.deepEqual(r.costs.filter((c) => c.country === 'FR'), [{ country: 'FR', megabytes: 1000, cents: 100 }, { country: 'FR', megabytes: 2000, cents: 250 }]);
  assert.equal(r.costs.find((c) => c.country === 'CZ').cents, 123450);
  assert.deepEqual(r.unknown, ['Atlantis']);
  const tabs = parseRateCard('Country\t1 GB\t2 GB\nFrance\t€1.00\t€2.50');
  assert.equal(tabs.costs.length, 2);
  assert.equal(parseRateCard('hello').costs.length, 0);
});

test('reads workers as pasted from a list or a spreadsheet', () => {
  assert.deepEqual(parseWorkers('Anna Example, anna@example.com\n\nben@example.com;Ben  Example\nCy Example <cy@example.com>\nNobody'), [
    { name: 'Anna Example', email: 'anna@example.com' }, { name: 'Ben Example', email: 'ben@example.com' }, { name: 'Cy Example', email: 'cy@example.com' }, { name: 'Nobody', email: '' },
  ]);
});

test('only the payment pages of Stripe and Revolut are opened', () => {
  assert.equal(isPaymentPage('https://checkout.stripe.com/c/pay/x'), true);
  assert.equal(isPaymentPage('https://sandbox-checkout.revolut.com/payment-link/x'), true);
  for (const bad of ['http://checkout.stripe.com/x', 'https://checkout.stripe.com.evil.example/x', 'https://evil.example/https://checkout.stripe.com/', 'javascript:alert(1)', '', undefined]) assert.equal(isPaymentPage(bad), false);
});

test('a Revolut delivery needs a fresh, matching signature', () => {
  const secret = 'wsk_test';
  const body = '{"event":"ORDER_COMPLETED","order_id":"x"}';
  const now = String(Date.now());
  const sign = (ts, b = body, s = secret) => `v1=${crypto.createHmac('sha256', s).update(`v1.${ts}.${b}`).digest('hex')}`;
  assert.equal(verifyRevolutDelivery(sign(now), now, body, secret), true);
  assert.equal(verifyRevolutDelivery(`v1=${'0'.repeat(64)},${sign(now)}`, now, body, secret), true);
  assert.equal(verifyRevolutDelivery(sign(now), now, `${body} `, secret), false);
  assert.equal(verifyRevolutDelivery(sign(now, body, 'other'), now, body, secret), false);
  const old = String(Date.now() - 60 * 60_000);
  assert.equal(verifyRevolutDelivery(sign(old), old, body, secret), false);
  assert.equal(verifyRevolutDelivery(null, now, body, secret), false);
});
