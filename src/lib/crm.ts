// Zoho CRM follows the store: a contact for every customer account and a deal
// for every payment in the store. One way only: nothing is read back.
//
// Every minute what should be there is compared with what was sent last, and
// only the difference goes out. So nothing is lost while Zoho is down, and a
// deleted account takes its contact with it. Off until the owner switches it on.
//
// Payments of companies are not sent: they hold the names of a company's workers.
import crypto from 'crypto';
import { listCustomers, type Customer } from './customers';
import { database, type Db } from './db';
import { client } from './firsty';
import { money } from './firsty/money';
import { purchasesForCrm, type Purchase } from './firsty/store';
import type { Rates } from './fx';
import { deleteSecret, getSecret, setSecrets } from './settings';
import { currentRates } from './store-settings';
import { createZoho, ZOHO_BATCH } from './zoho';

type Kind = 'contact' | 'deal';
interface Row { remoteId: string; hash: string; error: string; retryAt: number; made: boolean }
const MODULE: Record<Kind, string> = { contact: 'Contacts', deal: 'Deals' };
const HOUR = 3600_000;

let ready: Db | null = null;
function db(): Db {
  if (ready) return ready;
  const d = database();
  d.exec(`CREATE TABLE IF NOT EXISTS crm_sync (
    kind TEXT NOT NULL,
    local_id TEXT NOT NULL,
    remote_id TEXT NOT NULL DEFAULT '',
    hash TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    retry_at INTEGER NOT NULL DEFAULT 0,
    made INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (kind, local_id)
  )`);
  if (!(d.prepare('PRAGMA table_info(crm_sync)').all() as { name: string }[]).some((c) => c.name === 'made')) d.exec('ALTER TABLE crm_sync ADD COLUMN made INTEGER NOT NULL DEFAULT 0');
  return (ready = d);
}
const rowsOf = (kind: Kind) => new Map<string, Row>((db().prepare('SELECT * FROM crm_sync WHERE kind = ?').all(kind) as any[]).map((r) => [r.local_id, { remoteId: r.remote_id, hash: r.hash, error: r.error, retryAt: Number(r.retry_at), made: !!r.made }]));
const save = (kind: Kind, id: string, r: Row) =>
  db().prepare('INSERT INTO crm_sync (kind, local_id, remote_id, hash, error, retry_at, made) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(kind, local_id) DO UPDATE SET remote_id = excluded.remote_id, hash = excluded.hash, error = excluded.error, retry_at = excluded.retry_at, made = excluded.made').run(kind, id, r.remoteId, r.hash, r.error, r.retryAt, Number(r.made));

const g = globalThis as unknown as { __esimZoho?: ReturnType<typeof createZoho>; __esimCrm?: { busy: boolean; waitUntil: number; error: string } };
const zoho = () => (g.__esimZoho ??= createZoho({ region: () => getSecret('ZOHO_REGION') || 'eu', clientId: () => getSecret('ZOHO_CLIENT_ID'), clientSecret: () => getSecret('ZOHO_CLIENT_SECRET'), refreshToken: () => getSecret('ZOHO_REFRESH_TOKEN') }));
const state = () => (g.__esimCrm ??= { busy: false, waitUntil: 0, error: '' });

export const crmOn = () => getSecret('ZOHO_SYNC') === 'on' && !!getSecret('ZOHO_REFRESH_TOKEN');

// ---- What a record looks like in Zoho

/** Zoho wants a last name; the store asks for one full name. */
export function contactRecord(c: Pick<Customer, 'name' | 'email' | 'country'>): Record<string, unknown> {
  const words = c.name.trim().split(/\s+/).filter(Boolean);
  const last = words.pop() || c.email;
  return { First_Name: words.join(' ').slice(0, 40), Last_Name: last.slice(0, 80), Email: c.email, Mailing_Country: c.country ? new Intl.DisplayNames(['en'], { type: 'region' }).of(c.country) || c.country : '' };
}

/** What was paid, in the currency the CRM counts in. Null while there is no rate for it. */
export function inCrmCurrency(amount: number, from: string, to: string, rates: Rates | null): number | null {
  if (from === to) return amount / 100;
  const a = rates?.perEuro[from], b = rates?.perEuro[to];
  return a && b ? Math.round((amount * b) / a) / 100 : null;
}

const stage = (p: Purchase) => (p.status === 'refunded' ? getSecret('ZOHO_STAGE_LOST') || 'Closed Lost' : getSecret('ZOHO_STAGE_WON') || 'Closed Won');

/** No name or address in it: the person is only the linked contact, which goes when they delete their account. */
function dealRecord(p: Purchase, amount: number): Record<string, unknown> {
  return {
    Deal_Name: `eSIM ${p.planName} · ${p.id.slice(0, 8)}`.slice(0, 120),
    Amount: amount,
    Closing_Date: (p.paidAt || p.createdAt).slice(0, 10),
    Description: `${p.extendsOrder ? 'Plan added to an eSIM' : 'Travel eSIM'}, paid ${money(p.amount, p.currency)} through ${p.provider === 'revolut' ? 'Revolut' : 'Stripe'}.`,
    ...(getSecret('ZOHO_PIPELINE') ? { Pipeline: getSecret('ZOHO_PIPELINE') } : {}),
  };
}

// ---- Sending

interface Job { id: string; hash: string; record: Record<string, unknown>; remoteId: string; made: boolean }
const hashOf = (v: unknown) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);

async function push(kind: Kind, jobs: Job[], unique: string): Promise<void> {
  const send = async (list: Job[], known: boolean) => {
    for (let i = 0; i < list.length; i += ZOHO_BATCH) {
      const part = list.slice(i, i + ZOHO_BATCH);
      const done = known ? await zoho().update(MODULE[kind], part.map((j) => ({ ...j.record, id: j.remoteId }))) : await zoho().upsert(MODULE[kind], part.map((j) => j.record), unique);
      // Where they came from is only said of new contacts: one that was there keeps its own source.
      const fresh = kind === 'contact' && !known ? done.filter((r) => r.made) : [];
      if (fresh.length) await zoho().update('Contacts', fresh.map((r) => ({ id: r.id, Lead_Source: 'eSIM store' }))).catch(() => null);
      part.forEach((j, n) => {
        const r = done[n];
        // A record deleted in Zoho by hand is made again the next time.
        const lost = known && !r.id && r.error.startsWith('INVALID_DATA');
        save(kind, j.id, r.id ? { remoteId: r.id, hash: j.hash, error: '', retryAt: 0, made: known ? j.made : r.made } : { remoteId: lost ? '' : j.remoteId, hash: '', error: r.error, retryAt: Date.now() + (lost ? 0 : HOUR), made: j.made });
      });
    }
  };
  await send(jobs.filter((j) => !j.remoteId), false);
  await send(jobs.filter((j) => j.remoteId), true);
}

const due = (r: Row | undefined, hash: string, now: number) => !r || (r.hash !== hash && r.retryAt <= now);

async function round(now: number): Promise<void> {
  const people = listCustomers();
  const alive = new Set(people.map((c) => c.id));

  // Leaving comes first, and also happens while the sending is switched off.
  for (const [id, r] of rowsOf('contact')) {
    if (alive.has(id)) continue;
    // A contact the owner had before the store is theirs: it is never deleted from here.
    if (r.remoteId && r.made) await zoho().remove('Contacts', r.remoteId);
    db().prepare("DELETE FROM crm_sync WHERE kind = 'contact' AND local_id = ?").run(id);
  }
  if (!crmOn()) return;

  const contacts = rowsOf('contact');
  // Only finished registrations: someone who just looked in is not a customer yet.
  await push('contact', people.filter((c) => c.name && c.termsAt).flatMap((c) => {
    const record = contactRecord(c);
    const hash = hashOf(record);
    const r = contacts.get(c.id);
    return due(r, hash, now) ? [{ id: c.id, hash, remoteId: r?.remoteId || '', made: !!r?.made, record }] : [];
  }), 'Email');

  const sent = rowsOf('contact');
  const contactOf = new Map(people.map((c) => [c.email, sent.get(c.id)?.remoteId || '']));
  const deals = rowsOf('deal');
  const to = getSecret('ZOHO_CURRENCY') || 'eur';
  const rates = currentRates();
  await push('deal', purchasesForCrm(client().describe().mode).flatMap((p) => {
    const r = deals.get(p.id);
    const contact = contactOf.get(p.email.toLowerCase()) || '';
    // What can change later. The contact of a deleted account is no reason to send the deal again.
    const hash = `${stage(p)}|${contact || r?.hash.split('|')[1] || ''}`;
    if (!due(r, hash, now)) return [];
    const change = { Stage: stage(p), ...(contact ? { Contact_Name: { id: contact } } : {}) };
    if (r?.remoteId) return [{ id: p.id, hash, remoteId: r.remoteId, made: r.made, record: change }];
    // The amount is worked out once, with the rates of that day.
    const amount = inCrmCurrency(p.amount, p.currency, to, rates);
    return amount === null ? [] : [{ id: p.id, hash, remoteId: '', made: false, record: { ...dealRecord(p, amount), ...change } }];
  }), 'Deal_Name');
}

/** Called every minute by the app's clock. After a failure Zoho is left alone for a while. */
export async function crmTick(now = Date.now()): Promise<void> {
  const s = state();
  if (s.busy || now < s.waitUntil || !getSecret('ZOHO_REFRESH_TOKEN')) return;
  s.busy = true;
  try {
    await round(now);
    s.error = '';
  } catch (e) {
    s.error = e instanceof Error ? e.message : 'Zoho could not be reached.';
    s.waitUntil = now + 10 * 60_000;
    throw e;
  } finally {
    s.busy = false;
  }
}

/** The button in Settings: trades a new grant code for lasting access, tries it, and says how far the sending is. */
export async function connectCrm(): Promise<string> {
  const code = getSecret('ZOHO_GRANT_CODE');
  if (code) {
    // The region is found, not trusted: a wrong one looks like a wrong client ID.
    setSecrets({ ZOHO_REGION: await zoho().findRegion() });
    // A grant code works once, so it is not kept whatever happens.
    deleteSecret('ZOHO_GRANT_CODE');
    setSecrets({ ZOHO_REFRESH_TOKEN: await zoho().exchange(code) });
  }
  await zoho().ping();
  state().waitUntil = 0;
  if (!crmOn()) return 'Connected to Zoho CRM. Switch on “Send customers and payments” to start.';
  await crmTick();
  const rows = [...rowsOf('contact').values(), ...rowsOf('deal').values()];
  const bad = rows.filter((r) => r.error);
  if (bad.length) throw new Error(`Connected, but Zoho refused ${bad.length} of ${rows.length} records. The first: ${bad[0].error}`);
  return `Connected to Zoho CRM. ${rowsOf('contact').size} contacts and ${rowsOf('deal').size} deals are there.`;
}
