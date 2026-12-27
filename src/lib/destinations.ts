// How the customer pages name a place and an amount of data, in every language.
import fs from 'fs';
import path from 'path';
import { GLOBAL_DESTINATION } from './firsty/countries';

const flags = new Set((() => { try { return fs.readdirSync(path.join(process.cwd(), 'public', 'flags')); } catch { return []; } })().map((f) => f.replace('.svg', '')));
export const hasFlag = (code: string) => flags.has(code);

/** The regions' UN codes: the platform knows their names in every language. */
const UN_REGION: Record<string, string> = { europe: '150', asia: '142', 'middle-east': '145', africa: '002', 'north-america': '003', 'latin-america': '419', caribbean: '029', oceania: '009' };

export function placeNamer(locale: string, t: (s: string) => string): (code: string) => string {
  const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
  return (code) => (code === GLOBAL_DESTINATION ? t('Worldwide') : names.of(UN_REGION[code] || code) || code);
}

/** How much data, as people say it. Firsty counts 1000 MB to a GB. */
export const dataSize = (megabytes: number) => (megabytes >= 1000 ? `${megabytes / 1000} GB` : megabytes ? `${megabytes} MB` : '');
