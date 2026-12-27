import { NextResponse, type NextRequest } from 'next/server';

/**
 * Addresses per language, for search engines: /de and /de/esim/france show the
 * same pages as / and /esim/france, in German. Everything else is untouched;
 * the matcher must be written out, and tests/seo.test.mjs compares it with the
 * list of languages. No access checks live here.
 */
export function proxy(request: NextRequest) {
  const [, lang, ...rest] = request.nextUrl.pathname.split('/');
  const url = request.nextUrl.clone();
  url.pathname = `/${rest.join('/')}`;
  const headers = new Headers(request.headers);
  headers.set('x-esim-lang', lang);
  return NextResponse.rewrite(url, { request: { headers } });
}

export const config = {
  matcher: [
    '/(bg|hr|cs|da|nl|et|fi|fr|de|el|hu|ga|it|lv|lt|mt|pl|pt|ro|sk|sl|es|sv|no|he|uk|ru|be)',
    '/(bg|hr|cs|da|nl|et|fi|fr|de|el|hu|ga|it|lv|lt|mt|pl|pt|ro|sk|sl|es|sv|no|he|uk|ru|be)/esim/:place',
  ],
};
