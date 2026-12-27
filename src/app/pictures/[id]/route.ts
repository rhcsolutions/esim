import { adminOf } from '@/lib/auth';
import { readPicture } from '@/lib/place-pictures';

/** A destination's picture. One that is not approved yet is only for admins. */
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const p = readPicture((await params).id);
  if (!p || (!p.shown && !adminOf(request))) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  return new Response(new Uint8Array(p.data), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': p.shown ? 'public, max-age=86400' : 'private, no-store' } });
}
