// Google may only be told about pages without secrets or personal details in the address.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { countable, countedAddress, tagStart } from '../src/lib/track.ts';

test('only store pages, sign-in and registration are counted', () => {
  for (const p of ['/', '/de', '/esim/france', '/de/esim/france', '/account/login', '/account/register']) assert.ok(countable(p), p);
  for (const p of ['/i/abc', '/paid/abc', '/account', '/account/plan/1', '/account/settings', '/contacts', '/admin', '/admin/login', '/privacy', '/terms']) assert.ok(!countable(p), p);
  assert.ok(!countable('/', '?code=ABCD-EFGH'));
});

test('the address keeps only campaign marks', () => {
  assert.equal(countedAddress('https://x.example', '/esim/france', '?plan=1&utm_source=a&next=%2Fi%2Fsecret'), 'https://x.example/esim/france?utm_source=a');
  assert.equal(countedAddress('https://x.example', '/', '?code=A'), 'https://x.example/');
});

test('the tag refuses all storage before anything else, and sends the cut address', () => {
  const run = (agreed) => {
    const url = new URL('https://x.example/esim/france?plan=1&utm_source=a&next=%2Fi%2Fsecret');
    const box = { location: url, URLSearchParams, Date };
    box.window = box;
    vm.runInNewContext(tagStart('G-ABC1234567', agreed), box);
    return box.dataLayer.map((a) => [...a]);
  };
  const [first, ...rest] = run(false);
  assert.deepEqual(first.slice(0, 2), ['consent', 'default']);
  assert.ok(Object.values(first[2]).every((v) => v === 'denied'));
  const config = rest.find((c) => c[0] === 'config');
  assert.equal(config[1], 'G-ABC1234567');
  assert.ok(!('page_location' in config[2])); // Google does not heed it there
  assert.equal(rest.find((c) => c[0] === 'set' && c[1].page_location)[1].page_location, countedAddress('https://x.example', '/esim/france', '?plan=1&utm_source=a&next=%2Fi%2Fsecret'));
  const agreed = run(true)[0][2];
  assert.equal(agreed.analytics_storage, 'granted');
  assert.equal(agreed.ad_storage, 'denied');
});
