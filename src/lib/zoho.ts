// A small Zoho CRM client (API v8): sign in with a self client, write records,
// delete them. Plain HTTP, no SDK, no imports from the rest of the app.

/** Zoho keeps each account in one region, with its own addresses. */
export const ZOHO_REGIONS: Record<string, { label: string; accounts: string; api: string }> = {
  eu: { label: 'Europe (zoho.eu)', accounts: 'https://accounts.zoho.eu', api: 'https://www.zohoapis.eu' },
  com: { label: 'United States (zoho.com)', accounts: 'https://accounts.zoho.com', api: 'https://www.zohoapis.com' },
  in: { label: 'India (zoho.in)', accounts: 'https://accounts.zoho.in', api: 'https://www.zohoapis.in' },
  au: { label: 'Australia (zoho.com.au)', accounts: 'https://accounts.zoho.com.au', api: 'https://www.zohoapis.com.au' },
  jp: { label: 'Japan (zoho.jp)', accounts: 'https://accounts.zoho.jp', api: 'https://www.zohoapis.jp' },
  ca: { label: 'Canada (zohocloud.ca)', accounts: 'https://accounts.zohocloud.ca', api: 'https://www.zohoapis.ca' },
  sa: { label: 'Saudi Arabia (zoho.sa)', accounts: 'https://accounts.zoho.sa', api: 'https://www.zohoapis.sa' },
};

export class ZohoError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ZohoDeps {
  region: () => string;
  clientId: () => string;
  clientSecret: () => string;
  refreshToken: () => string;
  fetch?: typeof fetch;
  now?: () => number;
}
/** `made`: the record is new; false when it was there already. */
export interface Written { id: string; error: string; made: boolean }

/** The file Zoho's API console offers with a new code, or its text. Null when it is something else. */
export function readZohoFile(text: string): { ZOHO_CLIENT_ID: string; ZOHO_CLIENT_SECRET: string; ZOHO_GRANT_CODE: string } | null {
  try {
    const d = JSON.parse(text);
    const [id, secret, code] = [d.client_id, d.client_secret, d.code].map((v) => (typeof v === 'string' ? v.trim() : ''));
    return id && secret && code ? { ZOHO_CLIENT_ID: id, ZOHO_CLIENT_SECRET: secret, ZOHO_GRANT_CODE: code } : null;
  } catch {
    return null;
  }
}

/** At most this many records in one call. */
export const ZOHO_BATCH = 100;

export function createZoho(deps: ZohoDeps) {
  const doFetch: typeof fetch = deps.fetch || ((input, init) => fetch(input, init));
  const now = deps.now || (() => Date.now());
  let token = { value: '', key: '', until: 0 };

  const region = () => ZOHO_REGIONS[deps.region()] || ZOHO_REGIONS.eu;

  async function send(url: string, init: RequestInit): Promise<{ status: number; data: any }> {
    try {
      const res = await doFetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
      return { status: res.status, data: await res.json().catch(() => null) };
    } catch {
      throw new ZohoError(0, 'Could not reach Zoho.');
    }
  }

  async function tokenCall(params: Record<string, string>): Promise<any> {
    if (!deps.clientId() || !deps.clientSecret()) throw new ZohoError(0, 'Add the client ID and secret first.');
    // In the body, not in the address: addresses end up in logs.
    const { status, data } = await send(`${region().accounts}/oauth/v2/token`, { method: 'POST', body: new URLSearchParams({ client_id: deps.clientId(), client_secret: deps.clientSecret(), ...params }) });
    // Zoho also reports a refusal with status 200.
    if (status >= 400 || !data?.access_token) throw new ZohoError(status, `Zoho did not sign this app in${data?.error ? ` (${String(data.error).slice(0, 80)})` : ''}.`);
    return data;
  }

  async function accessToken(): Promise<string> {
    const key = `${deps.region()}|${deps.clientId()}|${deps.refreshToken()}`;
    if (token.key === key && token.until > now()) return token.value;
    if (!deps.refreshToken()) throw new ZohoError(0, 'Zoho is not connected yet: save a grant code and press “Connect and test”.');
    const d = await tokenCall({ grant_type: 'refresh_token', refresh_token: deps.refreshToken() });
    token = { value: String(d.access_token), key, until: now() + Math.max(60, (Number(d.expires_in) || 3600) - 120) * 1000 };
    return token.value;
  }

  async function call(method: string, path: string, body?: unknown): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      const t = await accessToken();
      const { status, data } = await send(`${region().api}/crm/v8${path}`, { method, headers: { Authorization: `Zoho-oauthtoken ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      if (status === 401 && !attempt) { token.until = 0; continue; }
      if (Array.isArray(data?.data)) return data;
      if (status >= 400) throw new ZohoError(status, `Zoho answered ${status}${data?.code ? ` (${String(data.code).slice(0, 60)})` : ''}${data?.message ? `: ${String(data.message).slice(0, 160)}` : ''}`);
      return data;
    }
  }

  /** One answer per record, in the order they were sent. */
  const written = (d: any, count: number): Written[] =>
    Array.from({ length: count }, (_, i) => {
      const r = d?.data?.[i];
      const ok = String(r?.status) === 'success' && r?.details?.id;
      const field = r?.details?.api_name ? ` (${r.details.api_name})` : '';
      return ok ? { id: String(r.details.id), error: '', made: r.action === 'insert' } : { id: '', made: false, error: `${String(r?.code || 'no answer').slice(0, 60)}: ${String(r?.message || 'Zoho did not say why').slice(0, 160)}${field}` };
    });

  /** Does this region know the client ID? Asked with a made-up secret and code, so nothing is given away or used up. */
  async function knows(key: string): Promise<string> {
    const body = new URLSearchParams({ client_id: deps.clientId(), client_secret: 'none', grant_type: 'authorization_code', code: '1000.none' });
    const { data } = await send(`${ZOHO_REGIONS[key].accounts}/oauth/v2/token`, { method: 'POST', body });
    if (!data?.error || data.error === 'invalid_client') throw new ZohoError(0, 'Not known here.');
    return key;
  }

  return {
    /** The region the client ID was made in: the chosen one when it is right, else the one that knows it. */
    async findRegion(): Promise<string> {
      const chosen = ZOHO_REGIONS[deps.region()] ? deps.region() : 'eu';
      try {
        return await knows(chosen).catch(() => Promise.any(Object.keys(ZOHO_REGIONS).filter((k) => k !== chosen).map(knows)));
      } catch {
        throw new ZohoError(0, 'Zoho does not know this client ID in any region. Copy the client ID again from the Self Client in Zoho’s API console.');
      }
    },
    /** The grant code from Zoho's API console, for a refresh token that does not run out. */
    async exchange(code: string): Promise<string> {
      const d = await tokenCall({ grant_type: 'authorization_code', code });
      if (!d.refresh_token) throw new ZohoError(0, 'Zoho gave no lasting access. Make a new grant code and try again.');
      return String(d.refresh_token);
    },
    /** New records. One that is already there by `unique` is updated instead, so a repeat never makes a second one. */
    async upsert(module: string, records: Record<string, unknown>[], unique: string): Promise<Written[]> {
      return written(await call('POST', `/${module}/upsert`, { data: records, duplicate_check_fields: [unique] }), records.length);
    },
    /** Records whose id is known. */
    async update(module: string, records: ({ id: string } & Record<string, unknown>)[]): Promise<Written[]> {
      return written(await call('PUT', `/${module}`, { data: records }), records.length);
    },
    /** True when the record is gone, also when it was gone already. */
    async remove(module: string, id: string): Promise<void> {
      try {
        const d = await call('DELETE', `/${module}/${encodeURIComponent(id)}`);
        const r = d?.data?.[0];
        if (r && r.status !== 'success' && r.code !== 'INVALID_DATA') throw new ZohoError(0, `Zoho did not delete it: ${String(r.message || r.code).slice(0, 160)}`);
      } catch (e) {
        if (!(e instanceof ZohoError) || e.status !== 404) throw e;
      }
    },
    /** A read that needs nothing but working access. */
    async ping(): Promise<void> {
      await call('GET', '/Contacts?fields=Last_Name&per_page=1');
    },
  };
}
