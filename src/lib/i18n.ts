// Languages of the customer pages. English is the source; the other 28 are
// dictionaries in /i18n/<code>.json (English text -> translation), read once.
// A missing string falls back to English, so a partial dictionary never breaks
// a page. The admin is English only.
import fs from 'fs';
import path from 'path';
import { cookies, headers } from 'next/headers';
import { LANGUAGES } from './languages';

export const LOCALES = Object.keys(LANGUAGES);
const RTL = new Set(['he']);
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export const isRtl = (locale: string) => RTL.has(locale);

function pick(code: string | undefined | null): string | null {
  const c = String(code || '').toLowerCase().split('-')[0];
  if (c === 'nb' || c === 'nn') return 'no';
  if (c === 'iw') return 'he';
  return LOCALES.includes(c) ? c : null;
}

/** The visitor's language: the one in the address, then their own choice (cookie) first, else what their device asks for. */
export async function getLocale(): Promise<string> {
  try {
    const inAddress = await getUrlLang();
    if (inAddress) return inAddress;
    const chosen = pick((await cookies()).get(LOCALE_COOKIE)?.value);
    if (chosen) return chosen;
    const asked = String((await headers()).get('accept-language') || '')
      .split(',')
      .map((part) => {
        const [tag, q] = part.trim().split(';q=');
        return { tag, q: q === undefined ? 1 : Number(q) || 0 };
      })
      .sort((a, b) => b.q - a.q);
    for (const a of asked) {
      const found = pick(a.tag);
      if (found) return found;
    }
  } catch {
    /* no request (build time): English */
  }
  return 'en';
}

/** The language written in the address (/de/…), or ''. Set by src/proxy.ts. */
export async function getUrlLang(): Promise<string> {
  return pick((await headers()).get('x-esim-lang')) || '';
}

/** Store links stay in the language of the address. */
export async function getPathIn(): Promise<(path: string) => string> {
  const lang = await getUrlLang();
  return (path) => (lang ? `/${lang}${path === '/' ? '' : path.replace(/^\/(?=#)/, '')}` : path);
}

const cache = new Map<string, Record<string, string>>();

export function messagesFor(locale: string): Record<string, string> {
  if (locale === 'en' || !LOCALES.includes(locale)) return {};
  let dict = cache.get(locale);
  if (!dict) {
    try {
      dict = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'i18n', `${locale}.json`), 'utf8')) as Record<string, string>;
    } catch {
      dict = {};
    }
    cache.set(locale, dict);
  }
  return dict;
}

export async function getTranslator(locale: string): Promise<(s: string) => string> {
  const dict = messagesFor(locale);
  return (s: string) => dict[String(s).trim()] ?? s;
}
