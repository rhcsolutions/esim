import { NextResponse } from 'next/server';
import { superOf } from '@/lib/auth';
import { deletePicture, makePicture, madeToday, pictureModel, pictures, PICTURES_A_DAY, pictureUrl, showPicture } from '@/lib/place-pictures';
import { placePath } from '@/lib/destinations';
import { getSecret } from '@/lib/settings';
import { storefront } from '@/lib/storefront';

/**
 * Pictures of the destinations, for /admin/pictures. Super admins only: each one is charged by Google.
 *   GET   the destinations on sale and every picture
 *   POST  { action: 'make', place, wishes }   ask Gemini for one picture, not shown yet
 *         { action: 'show' | 'hide' | 'delete', id }
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 100;
const NO_STORE = { 'Cache-Control': 'private, no-store' };
const g = globalThis as unknown as { __esimPicture?: boolean };

const places = () => storefront('eur', 'en', (s) => s).places;
const view = () => ({
  ready: getSecret('GEMINI_API_KEY') !== '',
  model: pictureModel(),
  today: madeToday(),
  most: PICTURES_A_DAY,
  places: places().map((p) => ({ code: p.code, name: p.name, popular: p.popular, href: placePath(p.code) })),
  pictures: pictures().map((p) => ({ ...p, url: pictureUrl(p.id) })),
});
const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

export async function GET(request: Request) {
  if (!superOf(request)) return no('Unauthorized', 401);
  return NextResponse.json(view(), { headers: NO_STORE });
}

export async function POST(request: Request) {
  const me = superOf(request);
  if (!me) return no('Unauthorized', 401);
  const body: any = await request.json().catch(() => null);
  const action = String(body?.action || '');
  if (action === 'make') {
    const place = places().find((p) => p.code === String(body.place || ''));
    if (!place) return no('That destination is not on sale.', 400);
    if (g.__esimPicture) return no('Another picture is being made. Wait until it is ready.', 409);
    g.__esimPicture = true;
    try {
      await makePicture(place, String(body.wishes || ''), me.email);
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'That did not work.', refused: !!(e as { refused?: boolean })?.refused, today: madeToday() }, { status: 424, headers: NO_STORE });
    } finally {
      g.__esimPicture = false;
    }
  } else if (action === 'show' || action === 'hide' || action === 'delete') {
    const id = String(body.id || '');
    if (!(action === 'delete' ? deletePicture(id) : showPicture(id, action === 'show'))) return no('That picture is gone.', 404);
  } else return no('Bad request.', 400);
  return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
}
