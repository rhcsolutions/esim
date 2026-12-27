// A small client for eSIM Access, the second supplier. Plain HTTP and no
// imports, so the tests can load it. eSIM Access has NO test account: every
// order, top-up and cancellation here is real and paid from the balance there.
//
// Its answers are HTTP 200 even when it refuses: { success, errorCode, errorMsg, obj }.
// Prices are in units of 1/10,000 US dollar, volumes in bytes.
const API = 'https://api.esimaccess.com/api/v1/open';

/** The eSIM type its plans, orders and offers carry, beside Firsty's own types. */
export const ACCESS_VARIANT = 'esim_access';
export const ACCESS_NAME = 'eSIM Access';

export interface AccessKeys { accessCode: string; secretKey: string }

/**
 * An error in the shape the rest of this folder already understands (see
 * isFirstyError in client.ts). `unknownOutcome`: no clear answer, so the order
 * may exist and has to be asked again with the same number.
 */
function problem(status: number, code: string, text: string, unknownOutcome = false): Error {
  return Object.assign(new Error(text), { name: 'FirstyError', status, code: `esimaccess_${code}`, title: text, detail: '', requestId: '', fieldErrors: [], unknownOutcome });
}

const SAID: Record<string, string> = {
  '101001': 'eSIM Access refused the request because this server’s clock is wrong.',
  '101002': 'eSIM Access does not allow this server’s IP address. Add it in its console, or remove the list there.',
  '101003': 'eSIM Access did not accept the keys. Check the access code and the secret key in Settings.',
  '200002': 'eSIM Access does not allow this for the eSIM as it is now.',
  '200007': 'The eSIM Access balance needs a top-up. Add credit in its console.',
  '200010': 'eSIM Access is still preparing this eSIM.',
  '200011': 'eSIM Access has no eSIM left for this plan just now.',
  '310241': 'eSIM Access no longer sells this plan.',
  '310243': 'eSIM Access no longer sells this plan.',
};
/** Busy or its own fault: it may have done the work all the same. */
const UNCLEAR = new Set(['900001', '000001']);

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 over time, request number, access code and the body as sent, with the secret key. */
export async function signAccess(keys: AccessKeys, time: string, requestId: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(keys.secretKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(time + requestId + keys.accessCode + body)));
}

export async function callAccess(keys: AccessKeys, path: string, body: unknown, doFetch: typeof fetch = fetch): Promise<any> {
  if (!keys.accessCode || !keys.secretKey) throw problem(400, 'not_set_up', 'Add the eSIM Access keys in Settings first.');
  const raw = body === undefined ? '' : JSON.stringify(body);
  const time = String(Date.now());
  const requestId = crypto.randomUUID();
  let res: Response;
  let data: any;
  try {
    res = await doFetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'RT-AccessCode': keys.accessCode, 'RT-RequestID': requestId, 'RT-Timestamp': time, 'RT-AuthType': 'KEY_PAIR', 'RT-Signature': await signAccess(keys, time, requestId, raw) },
      body: raw,
      signal: AbortSignal.timeout(30_000),
    });
    data = await res.json();
  } catch {
    throw problem(0, 'no_answer', 'eSIM Access did not answer', true);
  }
  if (data?.success === true) return data.obj ?? {};
  const code = String(data?.errorCode ?? '');
  const says = String(data?.errorMsg || data?.errorMessage || '').slice(0, 200);
  if (res.status >= 500 || !data || typeof data.success !== 'boolean' || UNCLEAR.has(code)) throw problem(0, code || String(res.status), 'eSIM Access gave no clear answer', true);
  throw problem(code === '200007' ? 402 : 400, code || String(res.status), SAID[code] || `eSIM Access refused${says ? `: ${says}` : ''}${code ? ` (${code})` : ''}`);
}

export const isAccessCode = (e: unknown, code: string) => (e as { code?: unknown })?.code === `esimaccess_${code}`;

// --------------------------------- Plans ----------------------------------

/** Bytes as the store counts data: 1000 MB to the GB, so its 1 GB (1024 MB) is our 1 GB. */
export function toMegabytes(bytes: unknown): number {
  const mb = Number(bytes) / 1048576;
  return !(mb > 0) ? 0 : mb >= 1024 ? Math.round((mb / 1024) * 1000) : Math.round(mb);
}

export const accessPlanReference = (v: unknown) => (/^[A-Za-z0-9_-]{1,40}$/.test(String(v)) ? String(v) : '');

export interface AccessPlan { planReference: string; name: string; megabytes: number; days: number; coverage: string[]; region: string; /** US cents we pay for it. */ cost: number }

/** A package as a plan, or null for what the store cannot sell: daily allowances, and plans not counted in days. */
export function toAccessPlan(p: any): AccessPlan | null {
  const megabytes = toMegabytes(p?.volume);
  const planReference = accessPlanReference(p?.packageCode);
  if (Number(p?.dataType ?? 1) !== 1 || !megabytes || !planReference || String(p?.durationUnit || 'DAY').toUpperCase() !== 'DAY' || !(Number(p?.duration) > 0)) return null;
  const coverage = String(p?.location || '').split(',').map((c) => c.trim().slice(0, 2).toUpperCase()).filter((c, i, all) => /^[A-Z]{2}$/.test(c) && all.indexOf(c) === i);
  return { planReference, name: String(p?.name || planReference).slice(0, 120), megabytes, days: Number(p.duration), coverage, region: coverage.length > 1 ? `${coverage.length} countries` : '', cost: Math.ceil(Number(p?.price) / 100) || 0 };
}

/** The plans for a country (two-letter code) or `global`: the country's own first, then small to large. */
export async function accessPlans(keys: AccessKeys, destination: string, doFetch?: typeof fetch): Promise<AccessPlan[]> {
  const code = destination === 'global' ? '!GL' : destination.toUpperCase();
  const d = await callAccess(keys, '/package/list', { locationCode: code, type: 'BASE' }, doFetch);
  const plans = (Array.isArray(d.packageList) ? d.packageList : []).map(toAccessPlan).filter(Boolean) as AccessPlan[];
  return plans
    .filter((p) => destination === 'global' || p.coverage.includes(code))
    .sort((a, b) => Number(a.coverage.length > 1) - Number(b.coverage.length > 1) || a.coverage.length - b.coverage.length || a.megabytes - b.megabytes || a.days - b.days);
}

export async function accessPlan(keys: AccessKeys, planReference: string, doFetch?: typeof fetch): Promise<AccessPlan | null> {
  if (!accessPlanReference(planReference)) return null;
  const d = await callAccess(keys, '/package/list', { packageCode: planReference, type: 'BASE' }, doFetch);
  const row = (Array.isArray(d.packageList) ? d.packageList : []).find((p: any) => p?.packageCode === planReference);
  return row ? toAccessPlan(row) : null;
}

/** The plans that can be added to an eSIM, by the reference they have in the ordinary list. */
export async function accessTopUps(keys: AccessKeys, iccid: string, doFetch?: typeof fetch): Promise<Set<string>> {
  const d = await callAccess(keys, '/package/list', { type: 'TOPUP', iccid }, doFetch);
  return new Set((Array.isArray(d.packageList) ? d.packageList : []).map((p: any) => String(p?.packageCode || '')).filter((c: string) => c.startsWith('TOPUP_')).map((c: string) => c.slice(6)));
}

// --------------------------------- eSIMs ----------------------------------

/** Orders one eSIM. The same `transactionId` again is the same order, so an unanswered one can be repeated. */
export async function accessOrder(keys: AccessKeys, transactionId: string, planReference: string, doFetch?: typeof fetch): Promise<string> {
  const d = await callAccess(keys, '/esim/order', { transactionId, packageInfoList: [{ packageCode: planReference, count: 1 }] }, doFetch);
  if (!d.orderNo) throw problem(0, 'bad_response', 'eSIM Access answered without an order number', true);
  return String(d.orderNo);
}

export interface AccessEsim {
  esimTranNo: string; iccid: string; activationCode: string; status: string; onPhone: string;
  /** No phone has it and it was not used: it can be cancelled, and the cost comes back. */
  untouched: boolean; ended: boolean; started: boolean;
  total: number; used: number; expiresAt: string;
}

const date = (v: unknown) => {
  const t = Date.parse(String(v || '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
};

/** An eSIM as it is now, by its own number or by its order's. Null while it is still being prepared. */
export async function accessEsim(keys: AccessKeys, by: { orderNo: string } | { esimTranNo: string }, doFetch?: typeof fetch): Promise<AccessEsim | null> {
  let d: any;
  try {
    d = await callAccess(keys, '/esim/query', { ...by, pager: { pageNum: 1, pageSize: 5 } }, doFetch);
  } catch (e) {
    if (isAccessCode(e, '200010')) return null;
    throw e;
  }
  const r = (Array.isArray(d.esimList) ? d.esimList : [])[0];
  if (!r?.esimTranNo || !r.ac) return null;
  const status = String(r.esimStatus || '');
  const onPhone = String(r.smdpStatus || '');
  const started = /^(IN_USE|USED_UP|USED_EXPIRED)$/.test(status);
  return {
    esimTranNo: String(r.esimTranNo), iccid: String(r.iccid || ''), activationCode: String(r.ac), status, onPhone,
    untouched: status === 'GOT_RESOURCE' && onPhone === 'RELEASED', ended: /^(CANCEL|REVOKED)$/.test(status), started,
    total: toMegabytes(r.totalVolume), used: toMegabytes(r.orderUsage),
    // Before the first use this is only the last day to start.
    expiresAt: started || /EXPIRED/.test(status) ? date(r.expiredTime) : '',
  };
}

export const accessCancel = (keys: AccessKeys, esimTranNo: string, doFetch?: typeof fetch) => callAccess(keys, '/esim/cancel', { esimTranNo }, doFetch);

export const accessTopUp = (keys: AccessKeys, esimTranNo: string, planReference: string, transactionId: string, doFetch?: typeof fetch) =>
  callAccess(keys, '/esim/topup', { esimTranNo, packageCode: `TOPUP_${planReference}`, transactionId }, doFetch);

/** US cents left on the account. */
export async function accessBalance(keys: AccessKeys, doFetch?: typeof fetch): Promise<number> {
  const d = await callAccess(keys, '/balance/query', undefined, doFetch);
  return Math.floor(Number(d.balance) / 100) || 0;
}

// ------------------------------- Deliveries --------------------------------

const PHONE: Record<string, string> = { DOWNLOAD: 'esim.downloaded', INSTALLATION: 'esim.installed', ENABLED: 'esim.enabled', DISABLED: 'esim.disabled', DELETED: 'esim.deleted' };
const LIFE: Record<string, string> = { IN_USE: 'esim.lifecycle.activated', USED_UP: 'package.exhausted', USED_EXPIRED: 'package.ended', UNUSED_EXPIRED: 'package.ended', CANCEL: 'esim.lifecycle.terminated', REVOKED: 'esim.lifecycle.terminated', SUSPENDED: 'esim.lifecycle.suspended' };

/**
 * A delivery in the words Firsty's events have, or null for one the store does
 * not need. Its phone events repeat endlessly, so each kind counts once per eSIM.
 */
export function readAccessDelivery(body: any): { webhookId: string; type: string; eventAt: string; esimReference: string; payload: Record<string, unknown> } | null {
  const c = body?.content;
  const esim = String(c?.esimTranNo || '');
  if (!/^\w{1,40}$/.test(esim)) return null;
  const at = (type: string, once: boolean, payload: Record<string, unknown> = {}) =>
    type && (once || body.notifyId)
      ? { webhookId: once ? `ea:${esim}:${type}` : `ea:${String(body.notifyId).slice(0, 80)}`, type, eventAt: date(body.eventGenerateTime), esimReference: esim, payload: { iccid: String(c.iccid || '').slice(0, 30), ...payload } }
      : null;
  if (body.notifyType === 'SMDP_EVENT') return at(PHONE[String(c.smdpStatus)] || '', true);
  if (body.notifyType === 'ESIM_STATUS') return at(LIFE[String(c.esimStatus)] || '', false);
  if (body.notifyType === 'DATA_USAGE' && c.remainThreshold > 0 && c.remainThreshold < 1)
    return at('package.usage.threshold', false, { percentageUsed: Math.round((1 - c.remainThreshold) * 100), usedAmount: toMegabytes(c.orderUsage), remainingAmount: toMegabytes(c.remain), unit: 'mb' });
  return null;
}
