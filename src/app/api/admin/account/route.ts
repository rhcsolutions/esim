import { BRAND } from '@/lib/brand';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { accountOf, beginTotp, checkPassword, confirmTotp, endOtherSessions, getCompany, passwordProblem, sessionsOf, sessionTokenOf, setName, setPassword, useTotp } from '@/lib/auth';
import { getCurrency, storeCurrencies } from '@/lib/store-settings';
import { getLocale } from '@/lib/i18n';
import { finishMove, moveOpen } from '@/lib/main-site';
import { totpUri } from '@/lib/totp';

/**
 * The signed-in admin's own account.
 *   GET                                       who you are, and whether the move is still open
 *   POST { action: 'name', name }
 *        { action: 'password', current, next } set or change the password
 *        { action: 'sign-out-others' }          end every session but this one
 *        { action: 'totp-begin', code }        start two-step sign-in: answers with a QR code (a current code is needed to replace an existing one)
 *        { action: 'totp-confirm', code }      confirm it with a code from the app
 *        { action: 'finish-move' }             stop accepting sign-ins and data from the main site (needs a password and two-step sign-in)
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const no = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

/** Shown when the move is finished too early: the entry link from the main site stops working then. */
const NEEDS_OWN_SIGN_IN = 'Before you finish, set a password and turn on two-step sign-in. After this, they are the only way in.';

export async function GET(request: Request) {
  const me = accountOf(request);
  if (!me) return no(401, 'Unauthorized');
  return NextResponse.json(
    {
      email: me.email, name: me.name, role: me.role, company: getCompany(me.companyId)?.name || '', createdAt: me.createdAt, hasPassword: me.hasPassword, totpOn: me.totpOn,
      moveOpen: me.role === 'super' && moveOpen(), sessions: sessionsOf(me.id, sessionTokenOf(request)),
      language: await getLocale(), currency: await getCurrency(), currencies: storeCurrencies(),
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  const me = accountOf(request);
  if (!me) return no(401, 'Unauthorized');
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return no(400, 'Bad request.');
  }
  const action = String(body?.action || '');

  if (action === 'name') {
    const name = String(body?.name || '').trim();
    if (!name) return no(400, 'Enter your name.');
    setName(me.id, name);
    return NextResponse.json({ ok: true, message: 'Name saved.' }, { headers: NO_STORE });
  }
  if (action === 'sign-out-others') {
    endOtherSessions(me.id, sessionTokenOf(request));
    return NextResponse.json({ ok: true, message: 'All other devices are signed out.' }, { headers: NO_STORE });
  }
  if (action === 'password') {
    if (me.hasPassword && !checkPassword(me.id, String(body?.current || ''))) return no(403, 'The current password is not right.');
    const problem = passwordProblem(String(body?.next || ''));
    if (problem) return no(400, problem);
    setPassword(me.id, String(body.next));
    endOtherSessions(me.id, sessionTokenOf(request));
    return NextResponse.json({ ok: true, message: 'Password saved. Other devices were signed out.' }, { headers: NO_STORE });
  }
  if (action === 'totp-begin') {
    if (me.totpOn && !useTotp(me.id, String(body?.code || ''))) return no(403, 'Enter a current code from your authenticator app to replace it.');
    const secret = beginTotp(me.id);
    const uri = totpUri(secret, me.email, BRAND);
    return NextResponse.json({ ok: true, secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) }, { headers: NO_STORE });
  }
  if (action === 'totp-confirm') {
    if (!confirmTotp(me.id, String(body?.code || ''))) return no(400, 'That code is not right. Check the time on your phone and try the next code.');
    return NextResponse.json({ ok: true, message: 'Two-step sign-in is on.' }, { headers: NO_STORE });
  }
  if (action === 'finish-move') {
    if (me.role !== 'super') return no(403, 'Only a super admin can do this.');
    if (!moveOpen()) return NextResponse.json({ ok: true, message: 'The move is already finished.' }, { headers: NO_STORE });
    const ownSignIn = me.totpOn && me.hasPassword;
    if (!ownSignIn) return no(409, NEEDS_OWN_SIGN_IN);
    finishMove();
    return NextResponse.json({ ok: true, message: 'The move is finished. This app no longer accepts sign-ins or data from rhcsolutions.com.' }, { headers: NO_STORE });
  }
  return no(400, 'Unknown action');
}
