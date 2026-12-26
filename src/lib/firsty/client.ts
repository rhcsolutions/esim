// Firsty eSIM API client: token handling and one request function.
//
// Self-contained on purpose (no imports from the site), so it can move to its
// own service unchanged and be tested with stubs: scripts/firsty/client.test.mjs.
//
// Token rules (Firsty's "token" recipe):
//   - one token per base URL + client ID, shared by the whole process, reused
//     until a minute before it expires (they live 24 hours);
//   - calls that need a token while one is being fetched wait for that one;
//   - a 401 drops the token, gets a new one and retries the call once; a second
//     401 fails the call.
// The client secret and the token never leave the server and are never logged.

export type FirstyMode = 'test' | 'live';

/** The two API hosts. Never free text: the mode picks one of these. */
export const FIRSTY_BASE_URL: Record<FirstyMode, string> = {
  test: 'https://connect.test.firsty.app/api/v3',
  live: 'https://connect.firsty.app/api/v3',
};

export interface FirstyCredentials {
  clientId: string;
  clientSecret: string;
  mode: FirstyMode;
}

export interface FirstyFieldError {
  field: string;
  detail: string;
}

export class FirstyError extends Error {
  status: number;
  code: string;
  title: string;
  detail: string;
  requestId: string;
  fieldErrors: FirstyFieldError[];
  /** True when a write got no answer (timeout, dropped connection): it may or may not have happened. */
  unknownOutcome: boolean;

  constructor(init: { status: number; code: string; title: string; detail?: string; requestId?: string; fieldErrors?: FirstyFieldError[]; unknownOutcome?: boolean }) {
    super(init.detail ? `${init.title}: ${init.detail}` : init.title);
    this.name = 'FirstyError';
    this.status = init.status;
    this.code = init.code;
    this.title = init.title;
    this.detail = init.detail || '';
    this.requestId = init.requestId || '';
    this.fieldErrors = init.fieldErrors || [];
    this.unknownOutcome = !!init.unknownOutcome;
  }
}

/**
 * True for a FirstyError made by any copy of this module. The client is shared
 * by every route, and each route is built with its own copy of this file, so
 * `instanceof` fails for an error that another route's copy created.
 */
export function isFirstyError(e: unknown): e is FirstyError {
  return e instanceof FirstyError || (!!e && typeof e === 'object' && (e as { name?: unknown }).name === 'FirstyError');
}

export interface FirstyRequestOptions {
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  /** Sent as X-Idempotency-Key. Reuse the same key when a write got no answer. */
  idempotencyKey?: string;
}

export interface FirstyClientDeps {
  /** Read fresh on every call, so a change in the settings takes effect at once. */
  credentials: () => FirstyCredentials;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

interface CachedToken {
  token: string;
  /** Epoch ms after which the token is no longer used. */
  until: number;
}

const TOKEN_MARGIN_MS = 60_000;
const MAX_WAIT_MS = 5_000;

export function createFirstyClient(deps: FirstyClientDeps) {
  const doFetch: typeof fetch = deps.fetch || ((input, init) => fetch(input, init));
  const now = deps.now || (() => Date.now());
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = deps.timeoutMs || 20_000;

  const tokens = new Map<string, CachedToken>();
  const pending = new Map<string, Promise<string>>();

  function creds(): FirstyCredentials & { baseUrl: string; key: string } {
    const c = deps.credentials();
    const mode: FirstyMode = c.mode === 'live' ? 'live' : 'test';
    if (!c.clientId || !c.clientSecret) {
      throw new FirstyError({ status: 0, code: 'not_configured', title: 'Firsty is not connected', detail: 'Add the client ID and secret in Settings, Integrations, Firsty.' });
    }
    const baseUrl = FIRSTY_BASE_URL[mode];
    return { ...c, mode, baseUrl, key: `${baseUrl}|${c.clientId}` };
  }

  async function problem(res: Response): Promise<FirstyError> {
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      /* no JSON body */
    }
    return new FirstyError({
      status: res.status,
      code: String(data?.code || `http_${res.status}`),
      title: String(data?.title || `Firsty answered ${res.status}`),
      detail: typeof data?.detail === 'string' ? data.detail : '',
      requestId: String(data?.requestId || res.headers.get('x-request-id') || res.headers.get('x-cloud-trace-context') || ''),
      // The API lists them as `errors`: [{ field, detail }].
      fieldErrors: (Array.isArray(data?.errors) ? data.errors : Array.isArray(data?.fieldErrors) ? data.fieldErrors : []).map((f: any) => ({
        field: String(f?.field || ''),
        detail: String(f?.detail || ''),
      })),
    });
  }

  async function fetchToken(c: ReturnType<typeof creds>): Promise<string> {
    let res: Response;
    try {
      res = await doFetch(`${c.baseUrl}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }).toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e: any) {
      throw new FirstyError({ status: 0, code: 'network', title: 'Could not reach Firsty', detail: String(e?.message || e) });
    }
    if (!res.ok) {
      const err = await problem(res);
      if (res.status === 401) err.detail = 'Firsty did not accept the client ID and secret. Test credentials only work in the Test environment.';
      throw err;
    }
    const data: any = await res.json().catch(() => null);
    const token = String(data?.access_token || '');
    if (!token) throw new FirstyError({ status: res.status, code: 'bad_token_response', title: 'Firsty sent no token' });
    const lifeMs = Math.max(0, Number(data?.expires_in) || 0) * 1000;
    tokens.set(c.key, { token, until: now() + Math.max(0, lifeMs - TOKEN_MARGIN_MS) });
    return token;
  }

  /** The cached token, or the one being fetched, or a new one. */
  function getToken(c: ReturnType<typeof creds>): Promise<string> {
    const cached = tokens.get(c.key);
    if (cached && cached.until > now()) return Promise.resolve(cached.token);
    const running = pending.get(c.key);
    if (running) return running;
    const p = fetchToken(c).finally(() => pending.delete(c.key));
    pending.set(c.key, p);
    return p;
  }

  /** Forget a token that Firsty refused, unless a newer one has replaced it already. */
  function dropToken(key: string, used: string) {
    if (tokens.get(key)?.token === used) tokens.delete(key);
  }

  async function send(c: ReturnType<typeof creds>, token: string, method: string, url: string, opts: FirstyRequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.idempotencyKey) headers['X-Idempotency-Key'] = opts.idempotencyKey;
    try {
      return await doFetch(url, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e: any) {
      throw new FirstyError({
        status: 0,
        code: 'network',
        title: 'Could not reach Firsty',
        detail: String(e?.message || e),
        unknownOutcome: method !== 'GET',
      });
    }
  }

  /** One API call. Returns the parsed JSON body. Throws FirstyError on anything but 2xx. */
  async function request<T = any>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, opts: FirstyRequestOptions = {}): Promise<T> {
    const c = creds();
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query || {})) if (v !== undefined && v !== '') qs.set(k, String(v));
    const url = `${c.baseUrl}${path}${qs.size ? `?${qs}` : ''}`;

    let token = await getToken(c);
    let res = await send(c, token, method, url, opts);

    if (res.status === 401) {
      dropToken(c.key, token);
      token = await getToken(c);
      res = await send(c, token, method, url, opts);
      if (res.status === 401) {
        dropToken(c.key, token);
        throw await problem(res);
      }
    }

    // 429: over the rate limit. 423: the same write (same idempotency key) is
    // still running. Both are safe to repeat with the same key, a few times.
    for (let attempt = 0; attempt < 3 && (res.status === 429 || res.status === 423); attempt++) {
      const wait = Math.min(MAX_WAIT_MS, Math.max(1, Number(res.headers.get('retry-after')) || 1) * 1000);
      await sleep(wait);
      res = await send(c, token, method, url, opts);
    }

    if (!res.ok) throw await problem(res);
    if (res.status === 204) return undefined as T;
    return (await res.json().catch(() => null)) as T;
  }

  return {
    request,
    /** Which environment and client the next call will use. Never includes the secret. */
    describe(): { configured: boolean; mode: FirstyMode; baseUrl: string; clientId: string } {
      const c = deps.credentials();
      const mode: FirstyMode = c.mode === 'live' ? 'live' : 'test';
      return { configured: !!(c.clientId && c.clientSecret), mode, baseUrl: FIRSTY_BASE_URL[mode], clientId: c.clientId || '' };
    },
  };
}

export type FirstyClient = ReturnType<typeof createFirstyClient>;
