// eSIM Access as this store uses it: its keys, whether it may be used, the
// balance, and the address its deliveries come to. The client is esimaccess.ts.
import crypto from 'crypto';
import { getSecret, setSecrets } from '@/lib/settings';
import { accessBalance, callAccess, type AccessKeys } from './esimaccess';
import { siteUrl } from './notify';

export const accessKeys = (): AccessKeys => ({ accessCode: getSecret('ESIMACCESS_ACCESS_CODE'), secretKey: getSecret('ESIMACCESS_SECRET_KEY') });

/** It has no test account, so it is used only while the store itself is live. */
export const accessReady = (): boolean => {
  const k = accessKeys();
  return !!(k.accessCode && k.secretKey) && getSecret('FIRSTY_MODE').trim().toLowerCase() === 'live';
};

export interface AccessStatus { balance: number; error: string; alerts: boolean }
let known: { at: number; key: string; value: AccessStatus } | null = null;

/** For the eSIMs page and the report. Null when it is not set up. */
export async function accessStatus(fresh = false): Promise<AccessStatus | null> {
  if (!accessReady()) return null;
  const keys = accessKeys();
  const key = keys.accessCode + keys.secretKey;
  if (!fresh && known && known.key === key && Date.now() - known.at < 60_000) return known.value;
  const value: AccessStatus = { balance: 0, error: '', alerts: getSecret('ESIMACCESS_ALERTS') === keys.accessCode };
  try {
    value.balance = await accessBalance(keys);
  } catch (e) {
    value.error = e instanceof Error ? e.message : 'eSIM Access did not answer';
  }
  known = { at: Date.now(), key, value };
  return value;
}

// Its deliveries carry no signature. The address holds a secret instead, which
// only eSIM Access is told.
const TOKEN = 'ESIMACCESS_WEBHOOK_TOKEN';
const PATH = '/api/esim/access-webhook/';

export function accessTokenFits(given: string): boolean {
  const mine = getSecret(TOKEN);
  const hash = (v: string) => crypto.createHash('sha256').update(v).digest();
  return !!mine && crypto.timingSafeEqual(hash(given), hash(mine));
}

/** The button in Settings: tries the keys and has the deliveries sent here. Orders nothing. */
export async function connectAccess(): Promise<string> {
  const keys = accessKeys();
  const balance = `$${((await accessBalance(keys)) / 100).toFixed(2)}`;
  known = null;
  const start = `eSIM Access accepts the keys. Balance: ${balance}.`;
  if (getSecret('FIRSTY_MODE') !== 'live') return `${start} Its plans appear here once Firsty is set to Live: eSIM Access has no test account.`;
  if (!siteUrl().startsWith('https://')) return `${start} Alerts need a public https address.`;
  // Its guide does not show this answer, so the address is looked for anywhere in it.
  const old = /https?:\/\/[^"\s]+/.exec(JSON.stringify(await callAccess(keys, '/webhook/query', {}).catch(() => '')))?.[0] || '';
  if (old && !old.startsWith(`${siteUrl()}${PATH}`)) return `${start} Alerts already go to another address, so that was left alone. Clear it in the eSIM Access console and press this again to get them here.`;
  if (!getSecret(TOKEN)) setSecrets({ [TOKEN]: crypto.randomBytes(32).toString('base64url') }); // before saving: it is tried at once
  await callAccess(keys, '/webhook/save', { webhook: `${siteUrl()}${PATH}${getSecret(TOKEN)}` });
  setSecrets({ ESIMACCESS_ALERTS: keys.accessCode });
  return `${start} Alerts are on.`;
}
