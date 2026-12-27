// Google may only be told about pages without secrets or personal details in the address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countable, countedAddress } from '../src/lib/track.ts';

test('only store pages, sign-in and registration are counted', () => {
  for (const p of ['/', '/de', '/esim/france', '/de/esim/france', '/account/login', '/account/register']) assert.ok(countable(p), p);
  for (const p of ['/i/abc', '/paid/abc', '/account', '/account/plan/1', '/account/settings', '/contacts', '/admin', '/admin/login', '/privacy', '/terms']) assert.ok(!countable(p), p);
  assert.ok(!countable('/', '?code=ABCD-EFGH'));
});

test('the address keeps only campaign marks', () => {
  assert.equal(countedAddress('https://x.example', '/esim/france', '?plan=1&utm_source=a&next=%2Fi%2Fsecret'), 'https://x.example/esim/france?utm_source=a');
  assert.equal(countedAddress('https://x.example', '/', '?code=A'), 'https://x.example/');
});
