import { NextResponse } from 'next/server';
import { adminCount } from '@/lib/auth';
import { moveOpen } from '@/lib/main-site';

/**
 * Tells the main site that this address is the eSIM app and whether it still
 * takes the move. Nothing else is given away.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ app: 'esim', version: 1, accepting: moveOpen(), hasAdmin: adminCount() > 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
