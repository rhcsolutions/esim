import { NextRequest, NextResponse } from 'next/server';
import { adminEmail } from '@/lib/auth';
import { describeError, InputError } from '@/lib/firsty';
import { createGift } from '@/lib/firsty/register';
import { formatGiftCode, getGiftCode, listGiftCodes, normalizeGiftCode, setGiftCodeDisabled, type GiftCode } from '@/lib/firsty/store';
import { siteUrl } from '@/lib/firsty/notify';

/**
 * Gift codes for the public eSIM page, for /admin.
 *   GET   every code, with how often it has been used
 *   POST  make a code for one plan: { label, esimVariant, planReference, maxUses, expiresAt, confirmPaid }
 *   PATCH switch a code off or on: { code, disabled }
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const admin = (request: NextRequest) => adminEmail(request);
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

const shown = (g: GiftCode) => ({ ...g, display: formatGiftCode(g.code), link: `${siteUrl()}/?code=${formatGiftCode(g.code)}` });

export async function GET(request: NextRequest) {
  if (!(await admin(request))) return denied();
  return NextResponse.json({ gifts: listGiftCodes().map(shown) }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const by = await admin(request);
  if (!by) return denied();
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE });
  }
  try {
    return NextResponse.json({ gift: shown(await createGift(body, by)) }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400, headers: NO_STORE });
    return NextResponse.json(describeError(e), { status: 502, headers: NO_STORE });
  }
}

export async function PATCH(request: NextRequest) {
  if (!(await admin(request))) return denied();
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE });
  }
  const code = normalizeGiftCode(body?.code);
  if (!getGiftCode(code)) return NextResponse.json({ error: 'Code not found.' }, { status: 404, headers: NO_STORE });
  const gift = setGiftCodeDisabled(code, body?.disabled === true)!;
  return NextResponse.json({ gift: shown(gift) }, { headers: NO_STORE });
}
