// Where sign-in may lead, the Zoho client, and the plans in Stripe and Revolut.
// Nothing here reaches a real service: the requests go to a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { safeNext } from '../src/lib/checkout-url.ts';
import { createZoho, readZohoFile } from '../src/lib/zoho.ts';
import { createStripe } from '../src/lib/firsty/stripe.ts';
import { createRevolut } from '../src/lib/firsty/revolut.ts';

const ID = '34493cf6-ffcd-441c-8dd7-d50d458f8e54';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers from `answer(method, path, body)` and remembers every call. */
function standIn(answer) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const raw = init.body ? String(init.body) : '';
    const body = raw.startsWith('{') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    const u = new URL(url);
    calls.push({ method: init.method, host: u.host, path: u.pathname, body, headers: init.headers });
    return answer(init.method, u.pathname, body);
  };
  return { calls, fetch };
}

test('after signing in only the store and the account are opened', () => {
  for (const good of [`/esim/france?plan=${ID}`, '/de/esim/france', '/account', '/account/orders', `/account/plan/${ID}`]) assert.equal(safeNext(good), good);
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '/admin', '/api/account', '/account/login', '/esim/../admin', `/esim/france?plan=${ID}&x=1`, null, undefined, ['/account']]) assert.equal(safeNext(bad), '/account');
});

const zoho = (s, extra = {}) => createZoho({ region: () => 'eu', clientId: () => 'id', clientSecret: () => 'secret', refreshToken: () => 'refresh', fetch: s.fetch, ...extra });

test('Zoho: one token serves many calls, and a refused token is renewed once', async () => {
  let tokens = 0;
  const s = standIn((m, p) => (p.endsWith('/token') ? json({ access_token: `t${++tokens}`, expires_in: 3600 }) : json({ data: [{ status: 'success', details: { id: '1' } }] })));
  const z = zoho(s);
  await z.upsert('Contacts', [{ Email: 'a@example.com' }], 'Email');
  await z.update('Contacts', [{ id: '1' }]);
  assert.equal(tokens, 1);
  const refused = standIn((m, p) => (p.endsWith('/token') ? json({ access_token: 't', expires_in: 3600 }) : json({ code: 'INVALID_TOKEN' }, 401)));
  await assert.rejects(zoho(refused).ping(), /401/);
  assert.equal(refused.calls.filter((c) => c.path.endsWith('/token')).length, 2);
});

test('Zoho: a refusal sent with status 200 is a refusal, and secrets stay out of the address', async () => {
  const s = standIn(() => json({ error: 'invalid_code' }));
  await assert.rejects(zoho(s).exchange('code'), /invalid_code/);
  assert.equal(s.calls[0].path, '/oauth/v2/token');
  assert.equal(s.calls[0].body.client_secret, 'secret');
});

test('Zoho: each record has its own answer', async () => {
  const s = standIn((m, p) => (p.endsWith('/token') ? json({ access_token: 't' }) : json({ data: [{ status: 'success', details: { id: '7' } }, { status: 'error', code: 'MANDATORY_NOT_FOUND', message: 'required', details: { api_name: 'Last_Name' } }] }, 207)));
  const r = await zoho(s).upsert('Contacts', [{}, {}], 'Email');
  assert.equal(r[0].id, '7');
  assert.match(r[1].error, /Last_Name/);
});

test('Zoho: the region is the one that knows the client ID, and the real secret is not sent to look', async () => {
  const s = { calls: [], fetch: async (url, init) => { s.calls.push(String(init.body)); return json({ error: url.includes('accounts.zoho.com/') ? 'invalid_code' : 'invalid_client' }); } };
  assert.equal(await zoho(s).findRegion(), 'com');
  assert.ok(s.calls.every((b) => !b.includes('client_secret=secret')));
  await assert.rejects(zoho(standIn(() => json({ error: 'invalid_client' }))).findRegion(), /any region/);
});

test('Zoho: its file is read, anything else is not', () => {
  assert.deepEqual(readZohoFile('{"client_id":" a ","client_secret":"b","code":"c","scope":["x"]}'), { ZOHO_CLIENT_ID: 'a', ZOHO_CLIENT_SECRET: 'b', ZOHO_GRANT_CODE: 'c' });
  for (const bad of ['', '1000.abc', 'null', '[]', '{"client_id":"a","client_secret":"b"}', '{"client_id":1,"client_secret":"b","code":"c"}']) assert.equal(readZohoFile(bad), null);
});

const plan = { id: 'esim_1', name: 'Travel eSIM', description: '1 GB', active: true, amount: 990, currency: 'eur', url: 'https://example.com', metadata: {} };
const stripe = (s) => createStripe({ secretKey: () => ['sk', 'test', 'abcdefghij1234'].join('_'), fetch: s.fetch });

test('Stripe: a plan that is not there yet is made with its price', async () => {
  const s = standIn((m) => (m === 'GET' ? json({ error: {} }, 404) : json({ id: 'x' })));
  await stripe(s).saveProduct(plan);
  assert.equal(s.calls.at(-1).path, '/v1/products');
  assert.equal(s.calls.at(-1).body['default_price_data[unit_amount]'], '990');
});

test('Stripe: a new price replaces the old one, the same price makes none', async () => {
  const at = (amount) => standIn((m, p) => (m === 'GET' ? json({ default_price: { id: 'old', unit_amount: amount, currency: 'eur' } }) : json({ id: p === '/v1/prices' ? 'new' : 'x' })));
  const moved = at(500);
  await stripe(moved).saveProduct(plan);
  assert.deepEqual(moved.calls.map((c) => c.path), ['/v1/products/esim_1', '/v1/prices', '/v1/products/esim_1', '/v1/prices/old']);
  assert.equal(moved.calls[2].body.default_price, 'new');
  assert.equal(moved.calls[3].body.active, 'false');
  const same = at(990);
  await stripe(same).saveProduct(plan);
  assert.equal(same.calls.length, 2);
});

test('Revolut: the order names the plan, and its lines add up', async () => {
  const s = standIn(() => json({ id: 'o', checkout_url: 'https://sandbox-checkout.revolut.com/payment-link/x' }));
  await createRevolut({ secretKey: () => 'made-up', mode: () => 'test', fetch: s.fetch }).createOrder({ reference: 'r', amount: 1980, currency: 'eur', description: 'd', email: 'a@example.com', name: 'A', redirectUrl: 'https://example.com', item: { id: ID, name: 'Travel eSIM', description: '1 GB', unit: 990, quantity: 2, url: 'https://example.com' } });
  const { amount, line_items: [line] } = s.calls[0].body;
  assert.equal(line.total_amount, amount);
  assert.equal(line.external_id, ID);
});

test('every language has every text, with its {placeholders}, or says it the English way', () => {
  const read = (f) => JSON.parse(fs.readFileSync(new URL(`../i18n/${f}`, import.meta.url)));
  const keys = read('strings.json');
  const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const f of fs.readdirSync(new URL('../i18n/', import.meta.url)).filter((f) => f !== 'strings.json')) {
    const d = read(f);
    for (const k of Object.keys(d)) {
      assert.ok(keys.includes(k), `${f}: ${k} is not in strings.json`);
      assert.equal(holes(d[k]), holes(k), `${f}: ${k}`);
    }
    // One word may be the same in both languages; a sentence is not.
    for (const k of keys) assert.ok(d[k] || !k.includes(' '), `${f} lacks: ${k}`);
  }
});
