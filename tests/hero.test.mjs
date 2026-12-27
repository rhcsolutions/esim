import test from 'node:test';
import assert from 'node:assert/strict';
import { activeEvents, BASE_SCENES, blackFriday, easter, EVENTS, heroPrompt, nextDays, PER_SET, scenesOf } from '../src/lib/hero-sets.ts';
import { COUNTRY_CODES } from '../src/lib/firsty/countries.ts';

const at = (day) => activeEvents(Date.parse(`${day}T12:00:00Z`)).map((e) => e.key);

test('knows the days that move', () => {
  assert.deepEqual([2024, 2025, 2026, 2027, 2038].map(easter), ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']);
  assert.deepEqual([2024, 2025, 2026, 2027].map(blackFriday), ['2024-11-29', '2025-11-28', '2026-11-27', '2027-11-26']);
});

test('an event begins a month before its day, and the one that ends first goes first', () => {
  assert.deepEqual(at('2026-12-01'), ['christmas-2026']);
  assert.deepEqual(at('2026-12-02'), ['christmas-2026', 'newyear-2027']);
  assert.deepEqual(at('2026-12-27'), ['newyear-2027']);
  assert.deepEqual(at('2027-01-06'), ['newyear-2027']);
  assert.deepEqual(at('2027-01-07'), []);
  assert.deepEqual(at('2026-10-27'), []);
  assert.deepEqual(at('2026-10-28'), ['blackfriday-2026']);
  assert.deepEqual(at('2026-11-26'), ['blackfriday-2026', 'christmas-2026']);
  assert.deepEqual(activeEvents(Date.parse('2026-12-27'), ['newyear']), []);
  assert.equal(nextDays(Date.parse('2026-12-27'))[0].key, 'newyear-2027');
  assert.equal(nextDays(Date.parse('2026-12-27')).find((e) => e.id === 'christmas').key, 'christmas-2027');
});

test('each set has ten different scenes of countries the store knows', () => {
  for (const scenes of [BASE_SCENES, ...EVENTS.map((e) => e.scenes)]) {
    assert.equal(scenes.length, PER_SET);
    assert.equal(new Set(scenes.map((s) => s.what)).size, PER_SET);
    for (const s of scenes) assert.ok(COUNTRY_CODES.includes(s.place), s.place);
  }
  assert.match(heroPrompt(BASE_SCENES[0]), /no flags/);
  assert.equal(scenesOf('newyear-2027').length, PER_SET);
  assert.equal(scenesOf('x-2027'), null);
});
