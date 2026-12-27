import { NextResponse } from 'next/server';
import { superOf } from '@/lib/auth';
import { deletePicture, makePicture, madeToday, pictureModel, pictures, PICTURES_A_DAY, pictureUrl, showPicture, UPLOAD_MB } from '@/lib/place-pictures';
import { placePath } from '@/lib/destinations';
import { heroAct, heroAgain, heroEvent, heroShowSet, heroUpload, heroView } from '@/lib/hero';
import { getSecret } from '@/lib/settings';
import { storefront } from '@/lib/storefront';

/**
 * Pictures of the destinations, for /admin/pictures. Super admins only: each one is charged by Google.
 *   GET   the destinations on sale and every picture
 *   POST  { action: 'make', place, wishes }   ask Gemini for one picture, not shown yet
 *         { action: 'show' | 'hide' | 'delete', id }
 *         { action: 'hero-show' | 'hero-hide' | 'hero-again', id }   the front page's pictures; 'again' asks Gemini for a new one
 *         { action: 'hero-event', id, on }   whether an event gets its own pictures
 *         { action: 'hero-set', id }   shows a set as it is, also with fewer than ten
 *   POST  ?set=base&slot=3 with the file itself as the body: the owner's own picture for the front page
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
  hero: heroView(),
});
const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

export async function GET(request: Request) {
  if (!superOf(request)) return no('Unauthorized', 401);
  return NextResponse.json(view(), { headers: NO_STORE });
}

export async function POST(request: Request) {
  const me = superOf(request);
  if (!me) return no('Unauthorized', 401);
  const q = new URL(request.url).searchParams;
  if (q.has('set')) {
    const tooBig = `That file is larger than ${UPLOAD_MB} MB.`;
    if (Number(request.headers.get('content-length')) > UPLOAD_MB * 1_048_576) return no(tooBig, 413);
    const file = Buffer.from(await request.arrayBuffer());
    if (file.length > UPLOAD_MB * 1_048_576) return no(tooBig, 413);
    if (g.__esimPicture) return no('Another picture is being made. Wait until it is ready.', 409);
    g.__esimPicture = true;
    try {
      const error = await heroUpload(String(q.get('set')), Number(q.get('slot')), file);
      if (error) return no(error, 400);
    } finally {
      g.__esimPicture = false;
    }
    return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
  }
  const body: any = await request.json().catch(() => null);
  const action = String(body?.action || '');
  if (action === 'make' || action === 'hero-again') {
    const place = action === 'make' ? places().find((p) => p.code === String(body.place || '')) : null;
    if (action === 'make' && !place) return no('That destination is not on sale.', 400);
    if (g.__esimPicture) return no('Another picture is being made. Wait until it is ready.', 409);
    g.__esimPicture = true;
    try {
      if (place) await makePicture(place, String(body.wishes || ''), me.email);
      else if (!(await heroAgain(String(body.id || ''), me.email))) return no('That picture is gone.', 404);
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'That did not work.', refused: !!(e as { refused?: boolean })?.refused, today: madeToday() }, { status: 424, headers: NO_STORE });
    } finally {
      g.__esimPicture = false;
    }
  } else if (action === 'show' || action === 'hide' || action === 'delete') {
    const id = String(body.id || '');
    if (!(action === 'delete' ? deletePicture(id) : showPicture(id, action === 'show'))) return no('That picture is gone.', 404);
  } else if (action === 'hero-event') {
    if (!heroEvent(String(body.id || ''), body.on === true)) return no('Bad request.', 400);
  } else if (action === 'hero-set') {
    if (g.__esimPicture) return no('Another picture is being made. Wait until it is ready.', 409);
    if (!heroShowSet(String(body.id || ''))) return no('Upload a picture first.', 400);
  } else if (action === 'hero-show' || action === 'hero-hide') {
    if (!heroAct(action, String(body.id || ''))) return no('That picture is gone.', 404);
  } else return no('Bad request.', 400);
  return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
}
