import { NextResponse } from 'next/server';
import { superOf } from '@/lib/auth';
import { correct, translationsView } from '@/lib/translate';

/**
 * The store's texts in every language, for /admin/translations. Super admins only.
 *   GET  ?lang=de                     every text with its translation and who made it
 *   POST { lang, source, text }       the owner's own wording; an empty text takes it back
 */
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  if (!superOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  return NextResponse.json(translationsView(new URL(request.url).searchParams.get('lang') || ''), { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!superOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  const body: any = await request.json().catch(() => null);
  const lang = String(body?.lang || '');
  const error = correct(lang, String(body?.source || ''), String(body?.text || '').trim());
  return NextResponse.json(error ? { ok: false, error } : { ok: true, ...translationsView(lang) }, { status: error ? 400 : 200, headers: NO_STORE });
}
