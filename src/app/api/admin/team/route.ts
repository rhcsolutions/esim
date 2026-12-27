import { NextResponse } from 'next/server';
import { clearTotp, createAdmin, findAdmin, getAdmin, getCompany, INVITE_HOURS, listAdmins, listCompanies, newInvite, removeAdmin, ROLES, saveCompany, setRole, superOf, type Admin, type Role } from '@/lib/auth';
import { button, esc, h1, p, shell, small } from '@/lib/email-ui';
import { sendCustomerEmail } from '@/lib/firsty/notify';
import { companyOrders, money } from '@/lib/firsty/payments';
import { openAccount, settleAccount } from '@/lib/firsty/store';
import { CURRENCIES } from '@/lib/fx';
import { publicUrl } from '@/lib/settings';

/**
 * People and companies, for a super admin.
 *   GET   everyone who can sign in, and the companies
 *   POST  { action: 'invite', email, name, role, companyId }  add a person: answers with their link, and emails it
 *         { action: 'link', id }                              a new link, for a lost password or an expired invitation
 *         { action: 'role', id, role, companyId }
 *         { action: 'reset-totp', id }                        for a lost phone
 *         { action: 'remove', id }
 *         { action: 'company', id?, name, currency, credit, active }
 *         { action: 'orders', id }                            a company's orders
 *         { action: 'settle', id }                            what it owed on account is paid
 */
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };
const no = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

const view = () => ({
  people: listAdmins().map(({ id, email, name, role, companyId, hasPassword, totpOn, lastLoginAt }) => ({ id, email, name, role, companyId, hasPassword, totpOn, lastLoginAt })),
  companies: listCompanies().map((c) => {
    const owed = openAccount(c.id, c.currency);
    return { ...c, owed, owedText: money(owed, c.currency), creditText: money(c.credit, c.currency) };
  }),
  currencies: CURRENCIES,
});
const yes = (more: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...more, ...view() }, { headers: NO_STORE });

const ROLE_TEXT: Record<Role, string> = { super: 'super admin', operator: 'operator', manager: 'eSIM manager of your company' };

async function sendLink(who: Admin): Promise<{ link: string; emailed: boolean }> {
  const link = `${publicUrl()}/admin/invite/${newInvite(who.id)}`;
  const sent = await sendCustomerEmail({
    to: who.email,
    name: who.name,
    subject: 'Your eSIM account at RHC Solutions',
    html: shell([h1('Choose your password'), p(`Hello${who.name ? ` ${esc(who.name)}` : ''}, you have access to the eSIM service of RHC Solutions as ${ROLE_TEXT[who.role]}. Choose a password to sign in.`), button('Choose a password', link), small(`The link works once, for ${INVITE_HOURS} hours. If you did not expect this email, ignore it.`)].join(''), { preheader: 'Choose a password to sign in', footer: 'You are receiving this email because an account was made for this address.' }),
  });
  return { link, emailed: sent.ok };
}

export async function GET(request: Request) {
  if (!superOf(request)) return no(401, 'Unauthorized');
  return NextResponse.json(view(), { headers: NO_STORE });
}

export async function POST(request: Request) {
  const me = superOf(request);
  if (!me) return no(401, 'Unauthorized');
  const body: any = await request.json().catch(() => ({}));
  const action = String(body?.action || '');

  if (action === 'company') {
    const name = String(body?.name || '').trim().slice(0, 120);
    const credit = String(body?.credit ?? '0').trim().replace(',', '.') || '0';
    const old = body?.id ? getCompany(String(body.id)) : null;
    if (body?.id && !old) return no(404, 'Company not found.');
    if (!name) return no(400, 'Enter the company name.');
    if (!CURRENCIES.includes(String(body?.currency))) return no(400, 'Choose the currency.');
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(credit)) return no(400, 'Enter the limit as a number, for example 500. 0 means the company pays when it orders.');
    if (old && old.currency !== body.currency && openAccount(old.id, old.currency) > 0) return no(409, 'Mark what the company owes as paid before changing its currency.');
    saveCompany({ id: old?.id, name, currency: body.currency, credit: Math.round(Number(credit) * 100), active: body?.active !== false });
    return yes({ message: 'Company saved.' });
  }
  if (action === 'orders') return NextResponse.json({ ok: true, orders: companyOrders(String(body?.id || '')) }, { headers: NO_STORE });
  if (action === 'settle') {
    settleAccount(String(body?.id || ''));
    return yes({ message: 'Marked as paid. The company can order up to its full limit again.' });
  }

  const role = String(body?.role || '') as Role;
  const companyId = String(body?.companyId || '');
  if (action === 'invite' || action === 'role') {
    if (!ROLES.includes(role)) return no(400, 'Choose what this person may do.');
    if (role === 'manager' && !getCompany(companyId)) return no(400, 'Choose the company this manager buys for. Add it first if it is not in the list.');
  }
  if (action === 'invite') {
    const email = String(body?.email || '').trim().toLowerCase();
    if (findAdmin(email)) return no(409, 'This person already has an account.');
    let who: Admin;
    try {
      who = createAdmin(email, String(body?.name || '').trim(), role, companyId);
    } catch (e) {
      return no(400, e instanceof Error ? e.message : 'Not added.');
    }
    return yes({ ...(await sendLink(who)), message: `${email} is added.` });
  }

  const who = getAdmin(String(body?.id || ''));
  if (!who) return no(404, 'Person not found.');
  // Nobody changes their own rights here, so there is always a super admin left.
  if (who.id === me.id) return no(409, 'You cannot do this to your own account. Ask another super admin.');
  if (action === 'link') return yes({ ...(await sendLink(who)), message: `A new link for ${who.email}.` });
  if (action === 'role') {
    setRole(who.id, role, companyId);
    return yes({ message: 'Changed. They have to sign in again.' });
  }
  if (action === 'reset-totp') {
    clearTotp(who.id);
    return yes({ message: `Two-step sign-in is off for ${who.email}. They should turn it on again after signing in.` });
  }
  if (action === 'remove') {
    removeAdmin(who.id);
    return yes({ message: `${who.email} can no longer sign in.` });
  }
  return no(400, 'Unknown action');
}
