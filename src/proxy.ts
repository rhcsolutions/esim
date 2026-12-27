import { NextResponse, type NextRequest } from 'next/server';

/**
 * Addresses per language, for search engines: /de and /de/esim/france show the
 * same pages as / and /esim/france, in German. Here the language is only noted;
 * rewrites() in next.config.mjs takes it out of the address. (Rewriting here
 * fails behind Cloudflare: Next then calls itself over https.) The languages are
 * written out in both, and tests/seo.test.mjs compares them with the list. No
 * access checks live here.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set('x-esim-lang', request.nextUrl.pathname.split('/')[1]);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    '/(bg|hr|cs|da|nl|et|fi|fr|de|el|hu|ga|it|lv|lt|mt|pl|pt|ro|sk|sl|es|sv|no|he|uk|ru|be|tr|sr|bs|mk|sq|is)',
    '/(bg|hr|cs|da|nl|et|fi|fr|de|el|hu|ga|it|lv|lt|mt|pl|pt|ro|sk|sl|es|sv|no|he|uk|ru|be|tr|sr|bs|mk|sq|is)/esim/:place',
  ],
};
