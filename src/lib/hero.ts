// The pictures at the top of the front page. The owner asked for them to come by
// themselves: ten that always fit, and ten new ones a month before each big
// event (hero-sets.ts). heroTick() makes one a minute, so a set takes about a
// quarter of an hour, and shows it when it is whole. The owner can also upload
// pictures made elsewhere, and is reminded of each event when heroTick() does
// not make them. The list is in the
// database, the files are with the destinations' pictures.
import { database } from './db';
import { alertOwner, siteUrl } from './firsty/notify';
import { activeEvents, BASE, heroPrompt, nextDays, PER_SET, scenesOf } from './hero-sets';
import { drawPicture, pictureUrl, removeFile, uploadedPicture } from './place-pictures';
import { getSecret, setSecrets } from './settings';

/** Each try can cost money: a set stops here, with what it has. */
const TRIES_A_SET = 16;
const REST_MS = 6 * 3_600_000;

export interface HeroPicture { id: string; set: string; slot: number; place: string; shown: boolean; model: string; createdAt: string }
interface SetState { tries: number; error: string; nextAt: number; done: boolean }

function db() {
  const d = database();
  d.exec(`CREATE TABLE IF NOT EXISTS hero_pictures (id TEXT PRIMARY KEY, set_key TEXT NOT NULL, slot INTEGER NOT NULL, place TEXT NOT NULL, shown INTEGER NOT NULL DEFAULT 1, model TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (set_key, slot));
    CREATE TABLE IF NOT EXISTS hero_sets (set_key TEXT PRIMARY KEY, tries INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', next_at INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0)`);
  return d;
}

const picturesOf = (key: string): HeroPicture[] =>
  (db().prepare('SELECT * FROM hero_pictures WHERE set_key = ? ORDER BY slot').all(key) as any[]).map((r) => ({ id: r.id, set: r.set_key, slot: r.slot, place: r.place, shown: !!r.shown, model: r.model, createdAt: r.created_at }));

function stateOf(key: string): SetState {
  const r = db().prepare('SELECT * FROM hero_sets WHERE set_key = ?').get(key) as any;
  return { tries: r?.tries || 0, error: r?.error || '', nextAt: r?.next_at || 0, done: !!r?.done };
}
function setState(key: string, s: SetState) {
  db().prepare('INSERT OR REPLACE INTO hero_sets (set_key, tries, error, next_at, done) VALUES (?, ?, ?, ?, ?)').run(key, s.tries, s.error, s.nextAt, s.done ? 1 : 0);
}

const skipped = () => getSecret('HERO_SKIP').split(',').filter(Boolean);
export const heroOn = () => getSecret('GEMINI_API_KEY') !== '' && getSecret('HERO_AUTO') !== 'off';

/** The pictures of the front page now: the nearest event's when its set is whole, else those that always fit. */
export function heroNow(now = Date.now()): HeroPicture[] {
  for (const key of [...activeEvents(now, skipped()).map((a) => a.key), BASE]) {
    if (!stateOf(key).done) continue;
    const list = picturesOf(key).filter((p) => p.shown);
    if (list.length) return list;
  }
  return [];
}

/** Whether everyone may see this file. */
export const heroPicture = (id: string): { shown: boolean } | null => {
  const r = db().prepare('SELECT shown, set_key FROM hero_pictures WHERE id = ?').get(id) as any;
  return r ? { shown: !!r.shown && stateOf(r.set_key).done } : null;
};

const g = globalThis as unknown as { __esimPicture?: boolean };

async function make(key: string, slot: number, by: string): Promise<void> {
  const scene = scenesOf(key)![slot];
  const { id, model } = await drawPicture(heroPrompt(scene), 'hero');
  put(key, slot, id, model);
  console.log(`[hero] ${key} ${slot + 1} of ${PER_SET} made by ${by}`);
}

/** Puts a file in its place of the set, instead of the one before. A square picture is of no place (''): the store shows it whole and without a link. */
function put(key: string, slot: number, id: string, model: string, place = scenesOf(key)![slot].place): void {
  const old = picturesOf(key).find((p) => p.slot === slot);
  db().prepare('INSERT OR REPLACE INTO hero_pictures (id, set_key, slot, place, shown, model, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(id, key, slot, place, model, new Date().toISOString());
  if (old) removeFile(old.id);
}

const isSet = (key: string) => key === BASE || nextDays().some((e) => e.key === key);

/** A picture the owner made elsewhere. The tenth makes the set whole. The caller holds the lock. Returns what is wrong, or ''. */
export async function heroUpload(key: string, slot: number, raw: Buffer): Promise<string> {
  if (!isSet(key) || !scenesOf(key)?.[slot]) return 'That place is not there any more. Reload the page.';
  const { id, square, error } = await uploadedPicture(raw);
  if (error) return error;
  put(key, slot, id, 'uploaded', square ? '' : undefined);
  if (picturesOf(key).length >= PER_SET) heroShowSet(key);
  return '';
}

/** Shows a set as it is, also with fewer than ten. */
export function heroShowSet(key: string): boolean {
  if (!isSet(key) || !picturesOf(key).length) return false;
  setState(key, { ...stateOf(key), error: '', nextAt: 0, done: true });
  return true;
}

/** Once for each event, when its month begins and its pictures are left to the owner. */
async function remind(now: number): Promise<void> {
  const told = getSecret('HERO_TOLD').split(',').filter(Boolean);
  const due = activeEvents(now, skipped()).find((a) => !told.includes(a.key) && !stateOf(a.key).done);
  if (!due) return;
  setSecrets({ HERO_TOLD: [...told.slice(-20), due.key].join(',') });
  await alertOwner(`Time for the front page pictures: ${nameOf(due.key)}`, [`${due.day} is a month away or less. Make the pictures in the Gemini app and upload them; the descriptions to copy are on the page.`, `${siteUrl()}/admin/pictures#hero`]);
}

/** Once a minute: the next picture that is due, if any. */
export async function heroTick(now = Date.now()): Promise<void> {
  if (getSecret('HERO_AUTO') === 'off') return remind(now);
  if (!heroOn() || g.__esimPicture) return;
  const key = [BASE, ...activeEvents(now, skipped()).map((a) => a.key)].find((k) => !stateOf(k).done);
  if (!key || stateOf(key).nextAt > now) return;
  const have = new Set(picturesOf(key).map((p) => p.slot));
  const missing = scenesOf(key)!.map((_, i) => i).filter((i) => !have.has(i));
  let state = stateOf(key);
  if (missing.length && state.tries < TRIES_A_SET) {
    g.__esimPicture = true;
    state = { ...state, tries: state.tries + 1 };
    setState(key, state); // before asking: it may be charged although no answer comes
    try {
      // A scene Google's filter refuses goes to the back: the tries walk through what is missing.
      await make(key, missing[state.tries % missing.length], 'the clock');
      state = { ...state, error: '', nextAt: 0 };
    } catch (e) {
      const text = e instanceof Error ? e.message : 'That did not work.';
      const first = !state.nextAt;
      // Refused: the next scene may work. Anything else (key, billing, limit) rests for some
      // hours, and only counts as a try when it may have been charged.
      const refused = !!(e as { refused?: boolean })?.refused;
      state = refused ? { ...state, error: text } : { ...state, tries: state.tries - (/charged/.test(text) ? 0 : 1), error: text, nextAt: now + REST_MS };
      if (first && !refused) await alertOwner('The front page pictures are waiting', [`Set: ${nameOf(key)}`, `Reason: ${text}`, 'It is tried again in six hours.', `${siteUrl()}/admin/pictures#hero`]);
    } finally {
      g.__esimPicture = false;
    }
  }
  const made = picturesOf(key).length;
  if (made >= PER_SET || state.tries >= TRIES_A_SET) {
    state = { ...state, done: true };
    await alertOwner(made ? `New pictures on the front page: ${nameOf(key)}` : `No pictures could be made for ${nameOf(key)}`, [`${made} of ${PER_SET} pictures were made with Gemini.`, made ? 'Look at them, and take off what you do not like:' : state.error, `${siteUrl()}/admin/pictures#hero`]);
  }
  setState(key, state);
}

const nameOf = (key: string) => (key === BASE ? 'All year' : `${nextDays().find((e) => key.startsWith(`${e.id}-`))?.name || key} ${key.slice(-4)}`);

/** The key works again: no need to wait out the rest. */
export function heroWake(): void {
  db().prepare('UPDATE hero_sets SET next_at = 0').run();
}

/** For /admin/pictures. */
export function heroView(now = Date.now()) {
  const skip = skipped();
  const live = heroNow(now)[0]?.set || '';
  const set = (key: string) => {
    const s = stateOf(key);
    return { key, name: nameOf(key), live: key === live, done: s.done, error: s.done || !heroOn() ? '' : s.error, slots: scenesOf(key)!.map((scene, slot) => {
      const p = picturesOf(key).find((x) => x.slot === slot);
      return { slot, what: scene.what, prompt: `Wide 16:9 picture. ${heroPrompt(scene)}`, picture: p ? { id: p.id, shown: p.shown, url: pictureUrl(p.id), own: !p.place } : null };
    }) };
  };
  return {
    on: heroOn(),
    base: set(BASE),
    events: nextDays(now).map((e) => ({ id: e.id, on: !skip.includes(e.id), day: e.day, from: e.from, until: e.until, due: e.from <= new Date(now).toISOString().slice(0, 10), ...set(e.key) })),
  };
}

export function heroAct(action: string, id: string): boolean {
  if (action !== 'hero-show' && action !== 'hero-hide') return false;
  return db().prepare('UPDATE hero_pictures SET shown = ? WHERE id = ?').run(action === 'hero-show' ? 1 : 0, id).changes === 1;
}

/** Makes one picture anew in the place of another. The caller holds the lock. */
export async function heroAgain(id: string, by: string): Promise<boolean> {
  const r = db().prepare('SELECT set_key, slot FROM hero_pictures WHERE id = ?').get(id) as any;
  if (!r) return false;
  await make(r.set_key, r.slot, by);
  return true;
}

export function heroEvent(id: string, on: boolean): boolean {
  if (!nextDays().some((e) => e.id === id)) return false;
  setSecrets({ HERO_SKIP: [...skipped().filter((x) => x !== id), ...(on ? [] : [id])].join(',') });
  return true;
}
