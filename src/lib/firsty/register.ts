// The public eSIM page: a visitor uses a gift code, or asks for an eSIM and
// waits for the owner's decision. Gift codes are made by the owner, each for
// one plan and a set number of uses, so the page never spends money the owner
// did not agree to.
import { client, describeError, InputError, lookupPlan, orderEsim, type FirstyOrder } from './index';
import {
  claimRegistration,
  createGiftCode,
  createRegistration,
  ensureInstallToken,
  formatGiftCode,
  getGiftCode,
  getRegistration,
  giftUsedBy,
  listRegistrations,
  normalizeGiftCode,
  returnGiftUse,
  takeGiftUse,
  updateRegistration,
  waitingRequestsOf,
  type GiftCode,
  type Registration,
} from './store';
import { esimsOfEmail, getOrderByToken, paymentsOfEmail } from './store';
import { money } from './money';
import type { Customer } from '../customers';
import { installUrl, sendInstallEmail } from './email';
import { announceOrder } from './report';
import { alertOwner, siteUrl } from './notify';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v: unknown, max: number) =>
  Array.from(String(v ?? ''), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
    .join('')
    .trim()
    .slice(0, max);

// ------------------------------ Rate limits -------------------------------
// In memory, per address: enough to stop guessing of codes and floods of
// requests. Turnstile stands in front of both.

const buckets = new Map<string, number[]>();
function overLimit(key: string, max: number, windowMs: number, count = true): boolean {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (count) hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  return hits.length > max;
}
const HOUR = 3600_000;

/** A destination as the owner reads it: "France (FR)", or "Several countries or worldwide". */
function placeName(destination: string): string {
  if (destination === 'global') return 'Several countries or worldwide';
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(destination);
    return name && name !== destination ? `${name} (${destination})` : destination;
  } catch {
    return destination;
  }
}

// ------------------------------- Gift codes -------------------------------

export async function createGift(
  raw: { label?: unknown; esimVariant?: unknown; planReference?: unknown; maxUses?: unknown; expiresAt?: unknown; confirmPaid?: unknown },
  by: string,
): Promise<GiftCode> {
  const label = text(raw.label, 120);
  const maxUses = Math.floor(Number(raw.maxUses));
  if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 500) throw new InputError('Enter how many times the code can be used: 1 to 500.');
  let expiresAt = '';
  if (raw.expiresAt) {
    const d = new Date(String(raw.expiresAt));
    if (Number.isNaN(d.getTime())) throw new InputError('The last day does not look like a date.');
    // The whole of that day counts.
    d.setUTCHours(23, 59, 59, 999);
    if (d.getTime() < Date.now()) throw new InputError('The last day is in the past.');
    expiresAt = d.toISOString();
  }
  const found = await lookupPlan(raw.esimVariant, raw.planReference);
  if (!found) throw new InputError('Choose one of the listed plans.');
  // A code for a real eSIM spends from the balance each time it is used.
  if (found.variant.paid && raw.confirmPaid !== true) throw new InputError('Confirm that each use of this code orders a real eSIM, paid from our balance at the supplier.');
  return createGiftCode({
    createdBy: by,
    label,
    mode: client().describe().mode,
    esimVariant: found.variant.esimVariant,
    planReference: found.plan.planReference,
    planName: found.plan.name,
    maxUses,
    expiresAt,
  });
}

export interface RegisterResult {
  ok: boolean;
  /** HTTP status for the answer. */
  status: number;
  /** A sentence for the visitor. */
  message: string;
  /** Their private install page, when an eSIM was ordered now. */
  installUrl?: string;
  /** For the alert that follows the answer. */
  order?: FirstyOrder;
}

const INVALID_CODE = 'This code is not valid, has expired, or has already been used.';

function usable(g: GiftCode | null): g is GiftCode {
  if (!g || g.disabled || g.uses >= g.maxUses) return false;
  if (g.expiresAt && g.expiresAt <= new Date().toISOString()) return false;
  return g.mode === client().describe().mode;
}

/** A visitor uses a gift code: order the eSIM of that code and email it to them. */
export async function redeemGift(raw: { name?: unknown; email?: unknown; code?: unknown }, ip: string): Promise<RegisterResult> {
  const name = text(raw.name, 120);
  const email = text(raw.email, 200).toLowerCase();
  const code = normalizeGiftCode(raw.code);
  if (!name) return { ok: false, status: 400, message: 'Enter your name.' };
  if (!EMAIL.test(email)) return { ok: false, status: 400, message: 'That email address does not look right.' };
  if (code.length < 6) return { ok: false, status: 400, message: 'Enter your gift code.' };
  if (overLimit(`gift-fail:${ip}`, 10, HOUR, false)) return { ok: false, status: 429, message: 'Too many attempts. Try again in an hour.' };

  const gift = getGiftCode(code);

  // The same person again: send their email again instead of a second eSIM.
  if (gift && giftUsedBy(code, email)) {
    const earlier = listRegistrations(500).find((r) => r.giftCode === code && r.email === email && r.orderId);
    if (earlier) await sendInstallEmail(earlier.orderId).catch(() => null);
    return { ok: true, status: 200, message: 'This email address has already used this code. We have sent the eSIM email again: check your inbox.' };
  }

  if (!usable(gift) || !takeGiftUse(code)) {
    overLimit(`gift-fail:${ip}`, 10, HOUR);
    return { ok: false, status: 400, message: INVALID_CODE };
  }

  const reg = createRegistration({ kind: 'gift', status: 'ordering', name, email, giftCode: code, destination: '', message: '', ip });
  let order: FirstyOrder;
  try {
    order = await orderEsim(
      {
        customerName: name,
        customerEmail: email,
        esimVariant: gift.esimVariant,
        planReference: gift.planReference,
        note: `Gift code ${formatGiftCode(code)}${gift.label ? ` (${gift.label})` : ''}`,
        // The owner agreed to the spend when the code was made.
        confirmPaid: true,
        source: 'gift',
      },
      'gift code',
    );
  } catch (e) {
    // Nothing was ordered: the code keeps its use.
    returnGiftUse(code);
    const info = describeError(e);
    updateRegistration(reg.id, { status: 'failed', error: info.error });
    await alertOwner(`Gift code could not be used by ${name}`, [`Customer: ${name} (${email})`, `Code: ${formatGiftCode(code)}${gift.label ? ` (${gift.label})` : ''}`, `Reason: ${info.error}`, `Orders: ${siteUrl()}/admin`]);
    return { ok: false, status: 424, message: 'We could not prepare your eSIM just now. Your code has not been used: try again later, or contact us.' };
  }

  if (order.status === 'failed') {
    returnGiftUse(code);
    updateRegistration(reg.id, { status: 'failed', orderId: order.id, error: order.error });
    return { ok: false, status: 424, message: 'We could not prepare your eSIM just now. Your code has not been used: try again later, or contact us.', order };
  }

  updateRegistration(reg.id, { status: 'ordered', orderId: order.id, error: order.status === 'complete' ? '' : order.error });
  if (order.status !== 'complete') {
    // The eSIM order went out but is not finished: the owner finishes it from the admin, and the email follows.
    return { ok: true, status: 202, message: 'Your eSIM is being prepared. We will email it to you shortly.', order };
  }

  const sent = await sendInstallEmail(order.id).catch(() => ({ ok: false }));
  const token = ensureInstallToken(order.id);
  return {
    ok: true,
    status: 200,
    message: sent.ok ? 'Your eSIM is ready. We have also emailed it to you.' : 'Your eSIM is ready. The email could not be sent, so keep the page that opens now.',
    installUrl: installUrl(token),
    order,
  };
}

// -------------------------------- Requests --------------------------------

/** A visitor asks for an eSIM. Nothing is ordered until the owner approves. */
export async function requestEsim(raw: { name?: unknown; email?: unknown; destination?: unknown; message?: unknown }, ip: string): Promise<RegisterResult> {
  const name = text(raw.name, 120);
  const email = text(raw.email, 200).toLowerCase();
  const destination = text(raw.destination, 6);
  const message = text(raw.message, 1000);
  if (!name) return { ok: false, status: 400, message: 'Enter your name.' };
  if (!EMAIL.test(email)) return { ok: false, status: 400, message: 'That email address does not look right.' };
  if (!/^([A-Z]{2}|global)$/.test(destination)) return { ok: false, status: 400, message: 'Choose where you are travelling.' };
  if (overLimit(`request:${ip}`, 5, HOUR)) return { ok: false, status: 429, message: 'Too many requests. Try again in an hour.' };
  if (waitingRequestsOf(email) >= 2) return { ok: true, status: 200, message: 'We already have your request and will email you once it is approved.' };

  createRegistration({ kind: 'request', status: 'waiting', name, email, giftCode: '', destination, message, ip });
  await alertOwner(`New request from ${name}`, [
    `Customer: ${name} (${email})`,
    `Destination: ${placeName(destination)}`,
    message ? `Message: ${message}` : '',
    'Nothing is ordered until you approve it.',
    `Approve or decline: ${siteUrl()}/admin#firsty-requests`,
  ]);
  return { ok: true, status: 200, message: 'Thank you. We have your request and will email your eSIM once it is approved.' };
}

/** A company asks for an offer for several eSIMs. The owner answers it; nothing is ordered from it. */
export async function requestBusiness(raw: { company?: unknown; name?: unknown; email?: unknown; quantity?: unknown; message?: unknown }, ip: string): Promise<RegisterResult> {
  const name = text(raw.name, 120);
  const email = text(raw.email, 200).toLowerCase();
  const company = text(raw.company, 120);
  const quantity = Math.floor(Number(raw.quantity));
  if (!company) return { ok: false, status: 400, message: 'Enter your company name.' };
  if (!name) return { ok: false, status: 400, message: 'Enter your name.' };
  if (!EMAIL.test(email)) return { ok: false, status: 400, message: 'That email address does not look right.' };
  if (!(quantity >= 1 && quantity <= 10_000)) return { ok: false, status: 400, message: 'Enter how many eSIMs you need.' };
  if (overLimit(`request:${ip}`, 5, HOUR)) return { ok: false, status: 429, message: 'Too many requests. Try again in an hour.' };
  if (waitingRequestsOf(email) >= 2) return { ok: true, status: 200, message: 'Thank you. We will email you an offer.' };
  const message = `${company}: ${quantity} eSIMs. ${text(raw.message, 900)}`.trim();
  createRegistration({ kind: 'business', status: 'waiting', name, email, giftCode: '', destination: 'global', message, ip });
  await alertOwner(`Business request: ${quantity} eSIMs for ${company}`, [`Contact: ${name} (${email})`, message, `Add the company and invite its manager: ${siteUrl()}/admin/account#companies`, `Requests: ${siteUrl()}/admin#firsty-requests`]);
  return { ok: true, status: 200, message: 'Thank you. We will email you an offer.' };
}

/** One eSIM as the owner needs it to answer a customer. Never the activation code. */
const esimLines = (o: FirstyOrder & { destination?: string }): string[] => [
  `${o.destination ? `${placeName(o.destination)}, ` : ''}${o.planName || o.planReference}`,
  `  Status: ${o.terminatedAt ? 'ended' : o.activatedAt ? 'in use' : o.installedAt ? 'installed' : o.status === 'complete' ? 'ready to install' : o.status}${o.cancelState ? `, cancellation: ${o.cancelState}` : ''}`,
  `  Ordered: ${o.createdAt.slice(0, 16).replace('T', ' ')} UTC`,
  o.installedAt && `  Installed: ${o.installedAt.slice(0, 16).replace('T', ' ')} UTC`,
  o.iccid && `  ICCID: ${o.iccid}`,
  `  Order: ${o.id}`,
  o.error && `  Problem: ${o.error}`,
].filter(Boolean) as string[];

/**
 * The contact form: the message goes to the owner at once (Telegram, and email
 * when it is set up) with what they need to answer it, and is not stored. What
 * is known about a customer is added only for the signed-in owner of the
 * address, or for the eSIM whose private link they came from.
 */
export async function contactOwner(raw: { name?: unknown; email?: unknown; message?: unknown; esim?: unknown; link?: unknown; locale?: unknown }, ip: string, me: Customer | null): Promise<RegisterResult> {
  const name = me?.name || text(raw.name, 120);
  const email = me?.email || text(raw.email, 200).toLowerCase();
  const message = String(raw.message ?? '').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);
  if (!name) return { ok: false, status: 400, message: 'Enter your name.' };
  if (!EMAIL.test(email)) return { ok: false, status: 400, message: 'That email address does not look right.' };
  if (!message) return { ok: false, status: 400, message: 'Write your message.' };
  if (overLimit(`contact:${ip}`, 5, HOUR)) return { ok: false, status: 429, message: 'Too many requests. Try again in an hour.' };

  const all = me ? esimsOfEmail(me.email) : [];
  const about = all.find((o) => o.id === String(raw.esim || '')) || getOrderByToken(String(raw.link || ''));
  const others = all.filter((o) => o.id !== about?.id);
  const paid = me ? paymentsOfEmail(me.email) : [];
  const { delivered } = await alertOwner(`Message from ${name}`, [
    message,
    '\n— Customer',
    `Name: ${name}`,
    `Email: ${email}${me ? ' (signed in, confirmed address)' : ' (typed in, not confirmed)'}`,
    me?.country ? `Country: ${placeName(me.country)}` : '',
    `Language: ${text(raw.locale, 5) || 'en'}`,
    about ? `\n— Writes about this eSIM\n${esimLines(about).join('\n')}${about.customerEmail.toLowerCase() === email ? '' : `\n  Ordered for: ${about.customerName} (${about.customerEmail})`}` : '',
    others.length ? `\n— ${about ? 'Other eSIMs' : 'eSIMs'}: ${others.length}\n${others.slice(0, 3).map((o) => esimLines(o).join('\n')).join('\n')}` : '',
    paid.length ? `\n— Payments: ${paid.length}\n${paid.slice(0, 5).map((p) => `${(p.paidAt || p.createdAt).slice(0, 10)}  ${p.planName}, ${p.byCompany ? 'paid by a company' : `${money(p.amount, p.currency)} through ${p.provider}`}, ${p.status}`).join('\n')}` : '',
    `\nAnswer by email: ${email}`,
    `Orders: ${siteUrl()}/admin`,
  ]);
  return delivered ? { ok: true, status: 200, message: 'Thank you. We have your message and will reply by email.' } : { ok: false, status: 503, message: 'We could not send your message just now. Please try again later.' };
}

/** The owner has answered a business request. */
export function handledBusiness(id: string, by: string): void {
  if (getRegistration(id)?.kind !== 'business' || !claimRegistration(id, 'waiting', 'handled', by)) throw new InputError('This request has already been decided.');
}

/** The owner approves a request: order the chosen plan and email the eSIM. */
export async function approveRequest(id: string, raw: { esimVariant?: unknown; planReference?: unknown; confirmPaid?: unknown }, by: string): Promise<{ registration: Registration; order: FirstyOrder; emailed: boolean }> {
  const reg = getRegistration(id);
  if (!reg || reg.kind !== 'request') throw new InputError('Request not found.');
  if (reg.status !== 'waiting') throw new InputError('This request has already been decided.');
  const found = await lookupPlan(raw.esimVariant, raw.planReference);
  if (!found) throw new InputError('Choose one of the listed plans.');
  if (found.variant.paid && raw.confirmPaid !== true) throw new InputError('Confirm that this is a real eSIM, paid from our balance at the supplier.');
  // A double press decides once.
  if (!claimRegistration(id, 'waiting', 'ordering', by)) throw new InputError('This request has already been decided.');

  let order: FirstyOrder;
  try {
    order = await orderEsim(
      { customerName: reg.name, customerEmail: reg.email, esimVariant: found.variant.esimVariant, planReference: found.plan.planReference, note: 'Approved request', confirmPaid: true, source: 'request' },
      by,
    );
  } catch (e) {
    updateRegistration(id, { status: 'waiting', error: describeError(e).error });
    throw e;
  }
  if (order.status === 'failed') {
    // Nothing was ordered: the request waits again, with Firsty's reason.
    updateRegistration(id, { status: 'waiting', orderId: order.id, error: order.error });
    await announceOrder(order);
    throw new InputError(order.error || 'The supplier refused the order.');
  }
  const registration = updateRegistration(id, { status: 'ordered', orderId: order.id, error: order.status === 'complete' ? '' : order.error })!;
  const sent = order.status === 'complete' ? await sendInstallEmail(order.id).catch(() => ({ ok: false })) : { ok: false };
  await announceOrder(order);
  return { registration, order, emailed: !!sent.ok };
}

export function declineRequest(id: string, by: string): Registration {
  const reg = getRegistration(id);
  if (!reg || reg.kind !== 'request') throw new InputError('Request not found.');
  if (!claimRegistration(id, 'waiting', 'declined', by)) throw new InputError('This request has already been decided.');
  return getRegistration(id)!;
}
