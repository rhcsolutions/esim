import { NextResponse } from 'next/server';
import { superOf } from '@/lib/auth';
import { githubView } from '@/lib/github';

/** What runs here next to what is on GitHub, for the GitHub part of Settings. */
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  if (!superOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  try {
    return NextResponse.json(await githubView(), { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'GitHub could not be read.' }, { status: 424, headers: NO_STORE });
  }
}
