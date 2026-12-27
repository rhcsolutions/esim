import { after, NextResponse } from 'next/server';
import { sendNotice } from '@/lib/account-emails';
import { readDetails } from '@/lib/customer-input';
import { acceptTerms, completeCustomer, customerOf, deleteCustomer, isConfirmed, setCustomerPassword, SIGNED_OUT, TERMS_VERSION, updateCustomer } from '@/lib/customers';

/**
 * The signed-in customer's own account.
 *   PATCH  { name, country }                 change them
 *   PATCH  { name, country, terms: true }    finish a registration
 *   PATCH  { accept: version }               accept the terms after they changed
 *   PUT    { password, locale }              set or change the password *
 *   DELETE ?locale=                          delete the account and erase what does not have to be kept *
 * * only shortly after signing in or confirming (see ./confirm)
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const no = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

export async function PATCH(request: Request) {
  const me = customerOf(request);
  if (!me) return no(401, 'Sign in again.');
  const body: any = await request.json().catch(() => null);
  if (body?.accept !== undefined) {
    // The page was open while the terms changed again: show the newer ones first.
    if (body.accept !== TERMS_VERSION) return no(409, 'Please read and accept the new terms before your next purchase. The eSIMs you already have keep working.');
    acceptTerms(me.id);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  const { details, problem } = readDetails(body || {});
  if (!details) return no(400, problem);
  updateCustomer(me.id, details);
  if (body.terms === true) completeCustomer(me, details);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function PUT(request: Request) {
  const me = customerOf(request);
  if (!me) return no(401, 'Sign in again.');
  if (!isConfirmed(request)) return no(403, 'Confirm that it is you first.');
  const body: any = await request.json().catch(() => null);
  const problem = setCustomerPassword(request, me, String(body?.password || ''));
  if (problem) return no(400, problem);
  after(() => sendNotice(me.email, 'password', body?.locale));
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const me = customerOf(request);
  if (!me) return no(401, 'Sign in again.');
  if (!isConfirmed(request)) return no(403, 'Confirm that it is you first.');
  const problem = deleteCustomer(me);
  if (problem) return no(409, problem);
  after(() => sendNotice(me.email, 'deleted', new URL(request.url).searchParams.get('locale')));
  return NextResponse.json({ ok: true }, { headers: { ...NO_STORE, 'Set-Cookie': SIGNED_OUT } });
}
