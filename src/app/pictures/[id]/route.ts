import { adminOf } from '@/lib/auth';
import { heroPicture } from '@/lib/hero';
import { isPictureId, placePicture, readPicture } from '@/lib/place-pictures';

/** A picture of a destination or of the front page (?s=1: the small copy). One that is not approved yet is only for admins. */
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = isPictureId(id) ? placePicture(id) || heroPicture(id) : null;
  const data = p && (p.shown || adminOf(request)) ? readPicture(id, new URL(request.url).searchParams.has('s')) : null;
  if (!p || !data) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  return new Response(new Uint8Array(data), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': p.shown ? 'public, max-age=86400' : 'private, no-store' } });
}
