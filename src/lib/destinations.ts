// How the customer pages name a place and an amount of data, in every language.
import fs from 'fs';
import path from 'path';
import { COUNTRY_CODES, GLOBAL_DESTINATION, REGIONS } from './firsty/countries';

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

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const english = new Intl.DisplayNames(['en'], { type: 'region' });
const slugs = new Map<string, string>([...COUNTRY_CODES.map((c) => [c, slug(english.of(c) || c)] as const), ...Object.keys(REGIONS).map((r) => [r, r] as const), [GLOBAL_DESTINATION, 'worldwide']]);
const codes = new Map([...slugs].map(([code, s]) => [s, code]));

/** The address of a destination's page: /esim/france. The English name, in every language. */
export const placePath = (code: string) => `/esim/${slugs.get(code) || code.toLowerCase()}`;
export const placeOfSlug = (s: string) => codes.get(s) || '';

/** Every country by its name in the visitor's language, for the lists people choose from. */
export function countryNames(locale: string): { code: string; name: string }[] {
  const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
  return COUNTRY_CODES.map((code) => ({ code, name: names.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, locale));
}
