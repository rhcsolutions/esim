// Translations the store makes and the owner corrects, over the dictionaries in
// /i18n. A text that has no translation yet is translated by Gemini within a
// minute or two and kept in the database; until then it is shown in English.
// Only the store's own texts (i18n/strings.json) are sent, never a customer's.
import fs from 'fs';
import path from 'path';
import { database } from './db';
import { goodTranslation, TEXTS_A_CALL, translateTexts } from './gemini';
import { LANGUAGES } from './languages';
import { getSecret } from './settings';

const REST_MS = 6 * 3_600_000;

function db() {
  const d = database();
  d.exec("CREATE TABLE IF NOT EXISTS translations (locale TEXT NOT NULL, source TEXT NOT NULL, text TEXT NOT NULL, made_by TEXT NOT NULL, made_at TEXT NOT NULL, PRIMARY KEY (locale, source))");
  return d;
}

const read = (file: string): any => {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'i18n', file), 'utf8'));
  } catch {
    return null;
  }
};
const files = new Map<string, any>();
const kept = (file: string) => {
  if (!files.has(file)) files.set(file, read(file));
  return files.get(file);
};
const texts = (): string[] => kept('strings.json') || [];
const fileOf = (locale: string): Record<string, string> => kept(`${locale}.json`) || {};
const known = (locale: string) => locale !== 'en' && Object.hasOwn(LANGUAGES, locale);

interface Row { source: string; text: string; made_by: 'gemini' | 'owner' }
const rowsOf = (locale: string) => db().prepare('SELECT source, text, made_by FROM translations WHERE locale = ?').all(locale) as unknown as Row[];

const merged = new Map<string, { at: number; words: Record<string, string> }>();

/** Every text of a language: the owner's correction first, then the dictionary, then what Gemini made. */
export function wordsOf(locale: string): Record<string, string> {
  if (!known(locale)) return {};
  const hit = merged.get(locale);
  if (hit && Date.now() - hit.at < 20_000) return hit.words;
  let words = fileOf(locale);
  try {
    const rows = rowsOf(locale);
    const by = (who: string) => Object.fromEntries(rows.filter((r) => r.made_by === who).map((r) => [r.source, r.text]));
    if (rows.length) words = { ...by('gemini'), ...words, ...by('owner') };
  } catch (e) {
    console.error('[translations]', e instanceof Error ? e.message : e);
  }
  merged.set(locale, { at: Date.now(), words });
  return words;
}

function missingIn(locale: string): string[] {
  const file = fileOf(locale);
  const made = new Set(rowsOf(locale).map((r) => r.source));
  return texts().filter((s) => !file[s] && !made.has(s));
}

const keep = (locale: string, source: string, text: string, by: Row['made_by']) =>
  db().prepare('INSERT OR REPLACE INTO translations (locale, source, text, made_by, made_at) VALUES (?, ?, ?, ?, ?)').run(locale, source, text, by, new Date().toISOString());

const g = globalThis as unknown as { __esimTranslate?: { busy: boolean; restUntil: number; error: string } };
const state = () => (g.__esimTranslate ??= { busy: false, restUntil: 0, error: '' });
export const translatorOn = () => getSecret('GEMINI_API_KEY') !== '' && getSecret('TRANSLATE_AUTO') !== 'off';

/** Once a minute: the next language with something missing. After a problem it rests for some hours. */
export async function translateTick(now = Date.now()): Promise<void> {
  const s = state();
  if (s.busy || s.restUntil > now || !translatorOn()) return;
  const locale = Object.keys(LANGUAGES).find((l) => known(l) && missingIn(l).length);
  if (!locale) return;
  s.busy = true;
  try {
    const want = missingIn(locale).slice(0, TEXTS_A_CALL);
    const name = `${new Intl.DisplayNames(['en'], { type: 'language' }).of(locale)}${locale === 'sr' ? ' in Cyrillic script' : ''}`;
    const got = await translateTexts(getSecret('GEMINI_API_KEY'), name, want);
    for (const [source, text] of Object.entries(got)) keep(locale, source, text, 'gemini');
    s.error = '';
    // Nothing usable came back: asking again every minute would only cost money.
    if (Object.keys(got).length < want.length) Object.assign(s, { restUntil: now + REST_MS, error: `${want.length - Object.keys(got).length} texts in ${name} came back wrong. They stay in English until the next try.` });
  } catch (e) {
    Object.assign(s, { restUntil: now + REST_MS, error: e instanceof Error ? e.message : 'That did not work.' });
    console.error('[translations]', s.error);
  } finally {
    s.busy = false;
  }
}

/** The key works again: no need to wait out the rest. */
export const translateWake = (): void => { state().restUntil = 0; };

/** For /admin/translations. */
export function translationsView(locale: string) {
  const l = known(locale) ? locale : 'de';
  const file = fileOf(l);
  const rows = new Map(rowsOf(l).map((r) => [r.source, r]));
  return {
    on: translatorOn(),
    error: state().error,
    locale: l,
    languages: Object.keys(LANGUAGES).filter(known).map((code) => ({ code, name: LANGUAGES[code], missing: missingIn(code).length })),
    texts: texts().map((source) => {
      const r = rows.get(source);
      const mine = r?.made_by === 'owner';
      return { source, text: mine ? r.text : file[source] || r?.text || '', by: mine ? 'you' : file[source] ? 'store' : r ? 'gemini' : '' };
    }),
  };
}

/** The owner's own wording; empty takes it back. Returns what is wrong, or ''. */
export function correct(locale: string, source: string, text: string): string {
  if (!known(locale) || !texts().includes(source)) return 'That text is not in the store any more.';
  if (!text) db().prepare("DELETE FROM translations WHERE locale = ? AND source = ? AND made_by = 'owner'").run(locale, source);
  else if (!goodTranslation(source, text)) return 'Keep the names in {curly brackets} exactly as in the English text, without < or >, and not much longer than it.';
  else keep(locale, source, text, 'owner');
  merged.delete(locale);
  return '';
}
