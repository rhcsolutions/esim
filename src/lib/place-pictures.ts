// Pictures of the destinations, made with Gemini on /admin/pictures and shown
// on /esim/<place> once the owner approves one. The files are in data/pictures
// (WebP), the list is in the database. The daily copy holds the list only.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { dataDir, database, inTransaction } from './db';
import { GEMINI_MODELS, makeImage } from './gemini';
import { placePrompt } from './place-prompt';
import { getSecret, setSecrets } from './settings';

/** A stop for a mistake or a stolen session: each picture costs money. */
export const PICTURES_A_DAY = 250;

export interface Picture { id: string; place: string; shown: boolean; model: string; wishes: string; createdAt: string }

function db() {
  const d = database();
  d.exec(`CREATE TABLE IF NOT EXISTS place_pictures (id TEXT PRIMARY KEY, place TEXT NOT NULL, shown INTEGER NOT NULL DEFAULT 0, model TEXT NOT NULL, wishes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT '')`);
  return d;
}
const shape = (r: any): Picture => ({ id: r.id, place: r.place, shown: !!r.shown, model: r.model, wishes: r.wishes, createdAt: r.created_at });
const fileOf = (id: string) => path.join(dataDir(), 'pictures', `${id}.webp`);

export const pictureModel = () => getSecret('GEMINI_MODEL') || GEMINI_MODELS[0].value;
export const pictures = (): Picture[] => (db().prepare('SELECT * FROM place_pictures ORDER BY created_at DESC').all() as any[]).map(shape);
export const pictureUrl = (id: string) => `/pictures/${id}`;

/** The address of a destination's approved picture, or ''. */
export function shownPicture(place: string): string {
  const r = db().prepare('SELECT id FROM place_pictures WHERE place = ? AND shown = 1').get(place) as any;
  return r ? pictureUrl(r.id) : '';
}

/** Whether everyone may see a destination's picture. Null when there is none. */
export function placePicture(id: string): { shown: boolean } | null {
  const r = db().prepare('SELECT shown FROM place_pictures WHERE id = ?').get(id) as any;
  return r ? { shown: !!r.shown } : null;
}

export const isPictureId = (id: string) => /^[a-f0-9]{24}$/.test(id);

/** The file of a picture that is on one of the lists; `small` is the copy for phones, where there is one. */
export function readPicture(id: string, small = false): Buffer | null {
  if (!isPictureId(id)) return null;
  try {
    return fs.readFileSync(fileOf(small && fs.existsSync(fileOf(`${id}-s`)) ? `${id}-s` : id));
  } catch {
    return null;
  }
}

const today = () => new Date().toISOString().slice(0, 10);
export function madeToday(): number {
  const [day, n] = getSecret('GEMINI_MADE').split(':');
  return day === today() ? Number(n) || 0 : 0;
}

/** Asks Gemini for one picture and keeps the file, for a destination or (larger, with a small copy for phones) the front page. */
export async function drawPicture(prompt: string, use: 'place' | 'hero'): Promise<{ id: string; model: string }> {
  if (!getSecret('GEMINI_API_KEY')) throw new Error('Add the Gemini API key in Settings first.');
  const n = madeToday();
  if (n >= PICTURES_A_DAY) throw new Error(`That is ${PICTURES_A_DAY} pictures today, the most this app makes in a day. Go on tomorrow.`);
  setSecrets({ GEMINI_MADE: `${today()}:${n + 1}` }); // before asking: an unanswered request may be charged too
  const model = pictureModel();
  const raw = await makeImage(getSecret('GEMINI_API_KEY'), model, prompt, use === 'hero' ? '2K' : '1K');
  const at = (width: number, quality: number) => sharp(raw, { limitInputPixels: 50_000_000 }).resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer();
  let webp: Buffer;
  let small: Buffer | null;
  try {
    [webp, small] = await Promise.all(use === 'hero' ? [at(1920, 74), at(960, 72)] : [at(1376, 78), null]);
  } catch {
    throw new Error('Google sent something that is not a picture. Try once more.');
  }
  const id = crypto.randomBytes(12).toString('hex');
  fs.mkdirSync(path.dirname(fileOf(id)), { recursive: true, mode: 0o700 });
  fs.writeFileSync(fileOf(id), webp, { mode: 0o600 });
  if (small) fs.writeFileSync(fileOf(`${id}-s`), small, { mode: 0o600 });
  return { id, model };
}

export function removeFile(id: string): void {
  for (const f of [id, `${id}-s`]) fs.rmSync(fileOf(f), { force: true });
}

/** One picture for a destination, not shown yet. */
export async function makePicture(place: { code: string; kind: 'country' | 'region' | 'global'; name: string }, wishes: string, by: string): Promise<Picture> {
  const { id, model } = await drawPicture(placePrompt(place.kind, place.name, wishes), 'place');
  db().prepare('INSERT INTO place_pictures (id, place, model, wishes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(id, place.code, model, wishes.slice(0, 300), new Date().toISOString(), by);
  return pictures().find((p) => p.id === id)!;
}

/** Puts a picture on its destination's page, in place of the one before, or takes it off. */
export function showPicture(id: string, on: boolean): boolean {
  const p = pictures().find((x) => x.id === id);
  if (!p) return false;
  inTransaction(() => {
    if (on) db().prepare('UPDATE place_pictures SET shown = 0 WHERE place = ?').run(p.place);
    db().prepare('UPDATE place_pictures SET shown = ? WHERE id = ?').run(on ? 1 : 0, id);
  });
  return true;
}

export function deletePicture(id: string): boolean {
  if (!pictures().some((x) => x.id === id)) return false;
  db().prepare('DELETE FROM place_pictures WHERE id = ?').run(id);
  removeFile(id);
  return true;
}
