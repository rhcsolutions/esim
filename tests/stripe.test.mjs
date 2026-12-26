// The Stripe helper behind card payment on /esim: `node --test tests/stripe.test.mjs`
// Nothing here reaches Stripe: the requests go to a stand-in, and the keys are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createStripe, stripeKeyMode, verifyStripeDelivery, StripeError } from '../src/lib/firsty/stripe.ts';

// Made up for these tests, and written in parts so that secret scanners do not take them for real ones.
const SECRET = ['whsec', 'madeUpForTheTest'].join('_');
const TEST_KEY = ['sk', 'test', 'abcdefghij1234'].join('_');
const BODY = '{"id":"evt_1","type":"checkout.session.completed"}';
const NOW = 1767225600;
const sign = (body, t = NOW, secret = SECRET) => `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

test('a signed delivery verifies', () => {
  assert.equal(verifyStripeDelivery(sign(BODY), BODY, SECRET, NOW), true);
});

test('one changed byte of the body fails', () => {
  assert.equal(verifyStripeDelivery(sign(BODY), BODY.replace('evt_1', 'evt_2'), SECRET, NOW), false);
});

test('another secret fails', () => {
  assert.equal(verifyStripeDelivery(sign(BODY, NOW, ['whsec', 'other'].join('_')), BODY, SECRET, NOW), false);
});

test('ten minutes old fails, and so does a missing or malformed header', () => {
  assert.equal(verifyStripeDelivery(sign(BODY), BODY, SECRET, NOW + 600), false);
  assert.equal(verifyStripeDelivery('', BODY, SECRET, NOW), false);
  assert.equal(verifyStripeDelivery(null, BODY, SECRET, NOW), false);
  assert.equal(verifyStripeDelivery(`t=${NOW},v1=nothex`, BODY, SECRET, NOW), false);
  assert.equal(verifyStripeDelivery(`v1=${'a'.repeat(64)}`, BODY, SECRET, NOW), false);
});

test('a second v1 signature (secret being rolled) is accepted', () => {
  const good = sign(BODY).split(',')[1];
  assert.equal(verifyStripeDelivery(`t=${NOW},v1=${'0'.repeat(64)},${good}`, BODY, SECRET, NOW), true);
});

test('the mode is read from the key', () => {
  assert.equal(stripeKeyMode(TEST_KEY), 'test');
  assert.equal(stripeKeyMode(['rk', 'live', 'abcdefghij1234'].join('_')), 'live');
  assert.equal(stripeKeyMode(['pk', 'live', 'abcdefghij1234'].join('_')), '');
  assert.equal(stripeKeyMode('admin@example.com'), '');
});

const KEY = TEST_KEY;
function standIn(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, headers: init.headers, body: String(init.body || '') });
    const a = answer(calls.length);
    return new Response(JSON.stringify(a.body), { status: a.status || 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, stripe: createStripe({ secretKey: () => KEY, fetch }) };
}

test('a checkout is opened for the listed price, with a key that makes a repeat safe', async () => {
  const { calls, stripe } = standIn(() => ({ body: { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' } }));
  const out = await stripe.checkout({
    reference: 'p1', name: 'France 1 GB 7 days', description: '1 GB, valid 7 days', amount: 990, currency: 'eur',
    email: 'buyer@example.com', successUrl: 'https://example.com/ok', cancelUrl: 'https://example.com/esim', metadata: { esim_purchase: 'p1' },
  });
  assert.deepEqual(out, { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.match(calls[0].url, /\/v1\/checkout\/sessions$/);
  assert.equal(calls[0].headers['Idempotency-Key'], 'esim-checkout-p1');
  const form = new URLSearchParams(calls[0].body);
  assert.equal(form.get('mode'), 'payment');
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '990');
  assert.equal(form.get('line_items[0][price_data][currency]'), 'eur');
  assert.equal(form.get('line_items[0][quantity]'), '1');
  assert.equal(form.get('customer_email'), 'buyer@example.com');
  assert.equal(form.get('metadata[esim_purchase]'), 'p1');
});

test('a refusal from Stripe never shows the key', async () => {
  const { stripe } = standIn(() => ({ status: 403, body: { error: { type: 'invalid_request_error', message: `The provided key '${KEY}' does not have the required permissions.` } } }));
  await assert.rejects(stripe.listEndpoints(), (e) => e instanceof StripeError && !String(e.message).includes(KEY) && !/sk_test_/.test(String(e.message)));
});

test('without a Stripe key nothing is sent', async () => {
  let sent = 0;
  const stripe = createStripe({ secretKey: () => '', fetch: async () => { sent += 1; return new Response('{}'); } });
  await assert.rejects(stripe.ping(), StripeError);
  assert.equal(sent, 0);
});
