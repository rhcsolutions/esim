// The check from Firsty's `webhooks` recipe: `node --test tests/signature.test.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyDelivery } from '../src/lib/firsty/signature.ts';

// Firsty's published sample delivery and its (public, documentation-only) signing secret.
const SECRET = ['whsec', 'Di+V7KdLAuf4CeQrX0I/yhTmblnnrBdl'].join('_');
const BODY =
  '{"type":"package.usage","timestamp":"2026-01-01T00:00:00Z","data":{"packageReference":"SG050GB030DGLN_A1B2C3D4","profileReference":"1234567890123456","esimReference":"123456000000000001","iccid":"89012345678901234567","planReference":"SG050GB030DGLN","usedAmount":100,"remainingAmount":51100,"unit":"mb","percentageUsed":0}}';
const HEADERS = {
  'webhook-id': 'msg_2Vq7f1XyRcm8kT4b',
  'webhook-timestamp': '1767225600',
  'webhook-signature': 'v1,vMvpiqD5RzO0u6KHZW+rOR5KTaoZtndvDa2Nog2VDyA=',
};
const at = (h) => (name) => h[name];
const NOW = 1767225600;

test('the sample verifies with the clock at its timestamp', () => {
  assert.equal(verifyDelivery(at(HEADERS), BODY, SECRET, NOW), true);
});

test('one changed byte of the body fails', () => {
  assert.equal(verifyDelivery(at(HEADERS), BODY.replace('"usedAmount":100', '"usedAmount":101'), SECRET, NOW), false);
});

test('ten minutes after its timestamp fails', () => {
  assert.equal(verifyDelivery(at(HEADERS), BODY, SECRET, NOW + 600), false);
});

test('a timestamp far in the future fails', () => {
  assert.equal(verifyDelivery(at(HEADERS), BODY, SECRET, NOW - 600), false);
});

test('a wrong secret, a missing header and a malformed timestamp fail', () => {
  assert.equal(verifyDelivery(at(HEADERS), BODY, ['whsec', 'A'.repeat(32)].join('_'), NOW), false);
  assert.equal(verifyDelivery(at(HEADERS), BODY, '', NOW), false);
  assert.equal(verifyDelivery(at({ ...HEADERS, 'webhook-signature': undefined }), BODY, SECRET, NOW), false);
  assert.equal(verifyDelivery(at({ ...HEADERS, 'webhook-id': undefined }), BODY, SECRET, NOW), false);
  assert.equal(verifyDelivery(at({ ...HEADERS, 'webhook-timestamp': '17672256e2' }), BODY, SECRET, NOW), false);
});

test('any one of several signatures in the header passes', () => {
  const h = { ...HEADERS, 'webhook-signature': `v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= ${HEADERS['webhook-signature']}` };
  assert.equal(verifyDelivery(at(h), BODY, SECRET, NOW), true);
});
