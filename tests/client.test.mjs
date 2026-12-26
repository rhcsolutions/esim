// Tests for the Firsty API client (src/lib/firsty/client.ts), with the token
// endpoint and the API stubbed. Run: node --test tests/client.test.mjs
// These are the checks of Firsty's "token" recipe, plus the retry rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirstyClient, FirstyError, FIRSTY_BASE_URL, isFirstyError } from '../src/lib/firsty/client.ts';

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** A stub Firsty: counts token requests and answers API calls from `api(call)`. */
function stub({ api, tokenDelay = 0, expiresIn = 86400 } = {}) {
  const s = { tokenRequests: 0, calls: [], clock: 1_000_000 };
  s.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/auth/token')) {
      s.tokenRequests++;
      s.lastTokenBody = String(init.body);
      s.lastTokenType = init.headers['Content-Type'];
      const n = s.tokenRequests;
      if (tokenDelay) await new Promise((r) => setTimeout(r, tokenDelay));
      return json(200, { access_token: `tok${n}`, token_type: 'Bearer', expires_in: expiresIn });
    }
    const call = { url: String(url), method: init.method, auth: init.headers.Authorization, key: init.headers['X-Idempotency-Key'], body: init.body };
    s.calls.push(call);
    return api ? api(call, s) : json(200, { data: [] });
  };
  s.client = createFirstyClient({
    credentials: () => ({ clientId: '123456', clientSecret: 'secret-secret-secret-secret', mode: 'test' }),
    fetch: s.fetch,
    now: () => s.clock,
    sleep: async () => {},
  });
  return s;
}

test('three calls in a row make one token request', async () => {
  const s = stub();
  for (let i = 0; i < 3; i++) await s.client.request('GET', '/catalog/packages');
  assert.equal(s.tokenRequests, 1);
  assert.equal(s.calls.length, 3);
  assert.ok(s.calls.every((c) => c.auth === 'Bearer tok1'));
  assert.equal(s.calls[0].url, `${FIRSTY_BASE_URL.test}/catalog/packages`);
});

test('the token request is form-encoded client credentials', async () => {
  const s = stub();
  await s.client.request('GET', '/catalog/packages');
  assert.equal(s.lastTokenType, 'application/x-www-form-urlencoded');
  const form = new URLSearchParams(s.lastTokenBody);
  assert.equal(form.get('grant_type'), 'client_credentials');
  assert.equal(form.get('client_id'), '123456');
  assert.equal(form.get('client_secret'), 'secret-secret-secret-secret');
});

test('two calls at once, with no token yet, make one token request', async () => {
  const s = stub({ tokenDelay: 20 });
  await Promise.all([s.client.request('GET', '/catalog/packages'), s.client.request('GET', '/profiles')]);
  assert.equal(s.tokenRequests, 1);
  assert.equal(s.calls.length, 2);
});

test('a 401 makes one more token request, and the call is retried once and succeeds', async () => {
  const s = stub({ api: (call) => (call.auth === 'Bearer tok1' ? json(401, { code: 'unauthorized', title: 'Unauthorized', status: 401 }) : json(200, { data: 'ok' })) });
  const res = await s.client.request('GET', '/catalog/packages');
  assert.deepEqual(res, { data: 'ok' });
  assert.equal(s.tokenRequests, 2);
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].auth, 'Bearer tok2');
});

test('a second 401 in a row fails the call, without a third token request', async () => {
  const s = stub({ api: () => json(401, { code: 'unauthorized', title: 'Unauthorized', status: 401 }) });
  await assert.rejects(s.client.request('GET', '/catalog/packages'), (e) => e instanceof FirstyError && e.status === 401);
  assert.equal(s.tokenRequests, 2);
  assert.equal(s.calls.length, 2);
});

test('two calls refused at once share the one new token', async () => {
  const s = stub({ tokenDelay: 10, api: (call) => (call.auth === 'Bearer tok1' ? json(401, { code: 'unauthorized', title: 'Unauthorized' }) : json(200, { data: 'ok' })) });
  await s.client.request('GET', '/catalog/packages'); // refused, then fine with tok2
  s.tokenRequests = 0;
  s.calls.length = 0;
  await Promise.all([s.client.request('GET', '/a'), s.client.request('GET', '/b')]);
  assert.equal(s.tokenRequests, 0);
});

test('a token is replaced a minute before it expires', async () => {
  const s = stub({ expiresIn: 3600 });
  await s.client.request('GET', '/catalog/packages');
  s.clock += (3600 - 61) * 1000;
  await s.client.request('GET', '/catalog/packages');
  assert.equal(s.tokenRequests, 1);
  s.clock += 2000;
  await s.client.request('GET', '/catalog/packages');
  assert.equal(s.tokenRequests, 2);
});

test('a write sends its idempotency key and JSON body', async () => {
  const s = stub({ api: () => json(201, { data: { esimReference: 'e' } }) });
  await s.client.request('POST', '/esims', { idempotencyKey: 'key-1', body: { esimVariant: 'sandbox' } });
  assert.equal(s.calls[0].key, 'key-1');
  assert.deepEqual(JSON.parse(s.calls[0].body), { esimVariant: 'sandbox' });
});

test('a write that gets no answer is reported as an unknown outcome', async () => {
  const s = stub({ api: () => { throw new Error('socket hang up'); } });
  await assert.rejects(
    s.client.request('POST', '/esims', { idempotencyKey: 'key-1', body: {} }),
    (e) => e instanceof FirstyError && e.unknownOutcome === true && e.code === 'network',
  );
  await assert.rejects(s.client.request('GET', '/profiles'), (e) => e instanceof FirstyError && e.unknownOutcome === false);
});

test('429 and 423 are repeated with the same key', async () => {
  let n = 0;
  const s = stub({ api: () => (++n === 1 ? json(429, {}, { 'retry-after': '1' }) : n === 2 ? json(423, {}) : json(200, { data: 'done' })) });
  const res = await s.client.request('POST', '/esims', { idempotencyKey: 'key-9', body: {} });
  assert.deepEqual(res, { data: 'done' });
  assert.equal(s.calls.length, 3);
  assert.ok(s.calls.every((c) => c.key === 'key-9'));
});

test('an API error carries its code, title, detail and field errors', async () => {
  const s = stub({ api: () => json(400, { code: 'bad_request', title: 'Bad request', status: 400, detail: 'esimVariant is required', requestId: 'req_1', errors: [{ field: 'esimVariant', detail: 'required' }] }) });
  await assert.rejects(s.client.request('POST', '/esims', { body: {} }), (e) => {
    assert.equal(e.status, 400);
    assert.equal(e.code, 'bad_request');
    assert.equal(e.requestId, 'req_1');
    assert.deepEqual(e.fieldErrors, [{ field: 'esimVariant', detail: 'required' }]);
    assert.match(e.message, /esimVariant is required/);
    return true;
  });
});

test('without credentials nothing is sent', async () => {
  let sent = 0;
  const client = createFirstyClient({ credentials: () => ({ clientId: '', clientSecret: '', mode: 'test' }), fetch: async () => { sent++; return json(200, {}); } });
  await assert.rejects(client.request('GET', '/catalog/packages'), (e) => e.code === 'not_configured');
  assert.equal(sent, 0);
  assert.equal(client.describe().configured, false);
});

test('live mode uses the live host, anything else the test host', () => {
  const at = (mode) => createFirstyClient({ credentials: () => ({ clientId: 'a', clientSecret: 'b', mode }) }).describe().baseUrl;
  assert.equal(at('live'), 'https://connect.firsty.app/api/v3');
  assert.equal(at('test'), 'https://connect.test.firsty.app/api/v3');
  assert.equal(at('https://evil.example'), 'https://connect.test.firsty.app/api/v3');
});

// Each route of the app is built with its own copy of the client module, and
// they share one client: an error can come from another copy of the class.
test('an error made by another copy of the module is still recognised, with its "no answer" mark', async () => {
  const other = await import('../src/lib/firsty/client.ts?another-copy');
  const e = new other.FirstyError({ status: 0, code: 'network', title: 'Could not reach Firsty', unknownOutcome: true });
  assert.equal(e instanceof FirstyError, false);
  assert.equal(isFirstyError(e), true);
  assert.equal(e.unknownOutcome, true);
  assert.equal(isFirstyError(new Error('Could not reach Firsty')), false);
  assert.equal(isFirstyError(null), false);
});
