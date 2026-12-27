import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGemini, geminiProblem, goodTranslation, makeImage, translateTexts } from '../src/lib/gemini.ts';
import { placePrompt } from '../src/lib/place-prompt.ts';

const answer = (status, body, seen = []) => async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify(body), { status }); };

test('asks for one wide picture, keeps nothing at Google and sends the key in a header', async () => {
  const seen = [];
  const out = await makeImage('KEY', 'm', 'a beach', '2K', answer(200, { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: 'Here' }, { type: 'image', data: Buffer.from('picture').toString('base64') }] }] }, seen));
  assert.equal(out.toString(), 'picture');
  assert.equal(seen.length, 1);
  assert.ok(!seen[0].url.includes('KEY'));
  assert.equal(seen[0].init.headers['x-goog-api-key'], 'KEY');
  const body = JSON.parse(seen[0].init.body);
  assert.equal(body.store, false);
  assert.equal(body.response_format.aspect_ratio, '16:9');
  assert.equal(body.response_format.image_size, '2K');
});

test('a refusal, a missing picture and a wrong key are said plainly, and asked once only', async () => {
  const seen = [];
  await assert.rejects(makeImage('K', 'm', 'x', '1K', answer(400, { error: { code: 'image_other', message: 'blocked' } }, seen)), (e) => e.refused === true && /filter refused/.test(e.message));
  assert.equal(seen.length, 1);
  await assert.rejects(makeImage('K', 'm', 'x', '1K', answer(200, { status: 'completed', steps: [] })), /no picture/);
  await assert.rejects(checkGemini('K', 'm', answer(400, { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT' } })), /did not accept the API key/);
  await assert.rejects(makeImage('K', 'm', 'x', '1K', answer(429, { error: { code: 'quota_exceeded' } })), (e) => !e.refused);
  await assert.rejects(makeImage('', 'm', 'x', '1K', answer(200, {})), /Add the Gemini API key/);
  assert.match(geminiProblem(429, { code: 'quota_exceeded' }), /limit/);
  assert.match(geminiProblem(429, { message: 'Quota exceeded for free_tier_requests, limit: 0' }), /free plan.*Google says: Quota exceeded/);
  assert.doesNotMatch(geminiProblem(429, { message: 'Quota exceeded for paid_tier_requests, limit: 0' }), /free plan/);
});

test('the description names the place and forbids flags and writing', () => {
  const p = placePrompt('country', 'Japan', '  snow\n on the roofs ');
  assert.match(p, /Japan/);
  assert.match(p, /Also: snow on the roofs\./);
  assert.match(p, /no flags/);
  assert.ok(placePrompt('global', 'Worldwide', 'x'.repeat(900)).length < 800);
});

test('translations: names in brackets have to survive, and wrong ones are left out', async () => {
  const seen = [];
  const list = ['Valid for {days} days', 'Save', 'Paid', 'Plan'];
  const rows = [{ n: 0, text: '{days} Tage gültig' }, { n: 1, text: '<b>Speichern</b>' }, { n: 2, text: ' Bezahlt ' }, { n: 9, text: 'x' }];
  const got = await translateTexts('KEY', 'German', list, answer(200, { steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(rows) }] }] }, seen));
  assert.deepEqual(got, { 'Valid for {days} days': '{days} Tage gültig', Paid: 'Bezahlt' });
  assert.equal(JSON.parse(seen[0].init.body).store, false);
  assert.ok(!goodTranslation('Valid for {days} days', 'Gültig für {Tage} Tage'));
  assert.ok(!goodTranslation('Save', 'x'.repeat(90)));
  await assert.rejects(translateTexts('K', 'German', list, answer(200, { steps: [] })), (e) => e.refused === true);
});
