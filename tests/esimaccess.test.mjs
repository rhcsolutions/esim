// The second supplier's client, with a stand-in for its server: nothing here reaches eSIM Access.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessBalance, accessCancel, accessEsim, accessOrder, accessPlan, accessPlans, accessTopUp, accessTopUps, callAccess, readAccessDelivery, signAccess, toAccessPlan, toMegabytes } from '../src/lib/firsty/esimaccess.ts';
import { isFirstyError } from '../src/lib/firsty/client.ts';

const KEYS = { accessCode: 'ak_demo_0123456789', secretKey: 'sk_demo_abcdef123456' };
const answer = (body, seen = [], status = 200) => async (url, init) => { seen.push({ url, headers: init.headers, body: init.body }); return new Response(JSON.stringify(body), { status }); };
const good = (obj, seen) => answer({ success: true, errorCode: '0', obj }, seen);
const bad = (errorCode, status) => answer({ success: false, errorCode, errorMsg: 'no' }, [], status);

test('signs as in the example of its documentation', async () => {
  const s = await signAccess(KEYS, '1796083200000', '7f3e2a1b-9c4d-4e5f-8a6b-1c2d3e4f5a6b', '{"iccid":"8986000000000000001"}');
  assert.equal(s.toUpperCase(), '68027DCBEDF71B8AAD3B6A6C473A74E018147ACAD2627B8EC1E7D5E0A4473AB7');
});

test('the signature covers the body as sent, and the secret key is never sent', async () => {
  const seen = [];
  assert.equal(await accessBalance(KEYS, good({ balance: 1234500 }, seen)), 12345);
  const h = seen[0].headers;
  assert.equal(h['RT-Signature'], await signAccess(KEYS, h['RT-Timestamp'], h['RT-RequestID'], seen[0].body));
  assert.ok(!JSON.stringify(seen).includes(KEYS.secretKey));
});

test('a refusal is a refusal; silence, a server fault and “busy” are no answer', async () => {
  const is = (unknown, status) => (e) => isFirstyError(e) && e.unknownOutcome === unknown && e.status === status;
  await assert.rejects(accessOrder(KEYS, 't', 'P', bad('200007')), is(false, 402));
  await assert.rejects(accessOrder(KEYS, 't', 'P', bad('310241')), is(false, 400));
  await assert.rejects(accessOrder(KEYS, 't', 'P', bad('900001')), is(true, 0));
  await assert.rejects(accessOrder(KEYS, 't', 'P', bad('x', 503)), is(true, 0));
  await assert.rejects(accessOrder(KEYS, 't', 'P', answer({}, [], 200)), is(true, 0));
  await assert.rejects(accessOrder(KEYS, 't', 'P', good({})), is(true, 0));
  await assert.rejects(accessOrder(KEYS, 't', 'P', async () => { throw new Error('gone'); }), is(true, 0));
  await assert.rejects(accessOrder(KEYS, 't', 'P', async () => new Response('<html>')), is(true, 0));
  await assert.rejects(callAccess({ accessCode: '', secretKey: '' }, '/x', {}, good({})), /Settings/);
});

test('an order carries its number, one eSIM and nothing about the customer', async () => {
  const seen = [];
  assert.equal(await accessOrder(KEYS, 'abc', 'JC063', good({ orderNo: 'B1' }, seen)), 'B1');
  assert.deepEqual(JSON.parse(seen[0].body), { transactionId: 'abc', packageInfoList: [{ packageCode: 'JC063', count: 1 }] });
  await accessTopUp(KEYS, '26', 'JC063', 'k', good({}, seen));
  assert.deepEqual(JSON.parse(seen[1].body), { esimTranNo: '26', packageCode: 'TOPUP_JC063', transactionId: 'k' });
  await accessCancel(KEYS, '26', good({}, seen));
  assert.deepEqual(JSON.parse(seen[2].body), { esimTranNo: '26' });
});

const PKG = { packageCode: 'JC063', name: 'Japan 1GB 7Days', price: 70100, volume: 1073741824, dataType: 1, duration: 7, durationUnit: 'DAY', location: 'JP' };

test('reads plans: size, days, countries, cost, and leaves out what the store cannot sell', async () => {
  assert.equal(toMegabytes(1073741824), 1000);
  assert.equal(toMegabytes(104857600), 100);
  assert.equal(toMegabytes(5368709120), 5000);
  assert.deepEqual(toAccessPlan(PKG), { planReference: 'JC063', name: 'Japan 1GB 7Days', megabytes: 1000, days: 7, coverage: ['JP'], region: '', cost: 701 });
  assert.equal(toAccessPlan({ ...PKG, dataType: 2 }), null);
  assert.equal(toAccessPlan({ ...PKG, durationUnit: 'MONTH' }), null);
  const seen = [];
  const list = [{ ...PKG, packageCode: 'ASIA', location: 'JP,KR' }, { ...PKG, packageCode: 'BIG', volume: 3221225472 }, PKG, { ...PKG, packageCode: 'KR', location: 'KR' }];
  assert.deepEqual((await accessPlans(KEYS, 'jp', good({ packageList: list }, seen))).map((p) => p.planReference), ['JC063', 'BIG', 'ASIA']);
  assert.equal(JSON.parse(seen[0].body).locationCode, 'JP');
  assert.equal((await accessPlan(KEYS, 'JC063', good({ packageList: list }))).cost, 701);
  assert.equal(await accessPlan(KEYS, 'NOPE', good({ packageList: list })), null);
  assert.equal(await accessPlan(KEYS, 'a b"', good({ packageList: list })), null);
  assert.deepEqual([...(await accessTopUps(KEYS, '89', good({ packageList: [{ packageCode: 'TOPUP_JC063' }, { packageCode: 'X' }] })))], ['JC063']);
});

const ESIM = { esimTranNo: '26', iccid: '89', ac: 'LPA:1$a.example$M', esimStatus: 'GOT_RESOURCE', smdpStatus: 'RELEASED', totalVolume: 1073741824, orderUsage: 0, expiredTime: '2027-05-29T18:34:17+0000' };

test('reads an eSIM: waiting, new, in use, ended', async () => {
  assert.equal(await accessEsim(KEYS, { orderNo: 'B' }, bad('200010')), null);
  assert.equal(await accessEsim(KEYS, { orderNo: 'B' }, good({ esimList: [] })), null);
  const fresh = await accessEsim(KEYS, { orderNo: 'B' }, good({ esimList: [ESIM] }));
  assert.ok(fresh.untouched && !fresh.started && !fresh.ended);
  assert.equal(fresh.expiresAt, '');
  const used = await accessEsim(KEYS, { esimTranNo: '26' }, good({ esimList: [{ ...ESIM, esimStatus: 'IN_USE', smdpStatus: 'ENABLED', orderUsage: 536870912 }] }));
  assert.ok(used.started && !used.untouched);
  assert.equal(used.used, 512);
  assert.equal(used.expiresAt, '2027-05-29T18:34:17.000Z');
  assert.ok((await accessEsim(KEYS, { esimTranNo: '26' }, good({ esimList: [{ ...ESIM, esimStatus: 'CANCEL' }] }))).ended);
});

test('puts deliveries into the store’s own words', () => {
  const d = (notifyType, content, notifyId = 'n1') => readAccessDelivery({ notifyType, notifyId, eventGenerateTime: '2026-04-22T17:27:44Z', content: { esimTranNo: '26', iccid: '89', ...content } });
  assert.equal(d('SMDP_EVENT', { smdpStatus: 'INSTALLATION' }).type, 'esim.installed');
  assert.equal(d('SMDP_EVENT', { smdpStatus: 'ENABLED' }, 'a').webhookId, d('SMDP_EVENT', { smdpStatus: 'ENABLED' }, 'b').webhookId);
  assert.equal(d('ESIM_STATUS', { esimStatus: 'IN_USE' }).type, 'esim.lifecycle.activated');
  assert.equal(d('ESIM_STATUS', { esimStatus: 'IN_USE' }).webhookId, 'ea:n1');
  assert.equal(d('DATA_USAGE', { remainThreshold: 0.2, remain: 1073741824, orderUsage: 4294967296 }).payload.percentageUsed, 80);
  assert.equal(d('VALIDITY_USAGE', {}), null);
  assert.equal(readAccessDelivery({ notifyType: 'CHECK_HEALTH', content: {} }), null);
  assert.equal(readAccessDelivery(null), null);
});
