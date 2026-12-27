// A small client for Google's Gemini: its image models ("Nano Banana") and
// translation of the store's texts, over the Interactions API. Plain HTTP, no SDK, no imports, so the tests can load it.
const API = 'https://generativelanguage.googleapis.com/v1beta';

/** The models the owner can choose from; the first is the default. */
export const GEMINI_MODELS = [
  { value: 'gemini-nano-banana-3', label: 'Nano Banana 3 (recommended by Google)' },
  { value: 'gemini-nano-banana-2.1', label: 'Nano Banana 2.1' },
  { value: 'gemini-3.1-flash-lite-image', label: 'Nano Banana 2 Lite' },
];

const BLOCKED = /^(safety|recitation|language|prohibited_content|spii|blocklist|content_blocked|image_(safety|prohibited_content|recitation|other)|no_image)$/;

/** What to tell the owner. Google documents codes in lower case; older parts of the same API use capitals and other names. */
export function geminiProblem(status: number, error: any): string {
  const code = String(error?.code ?? '').toLowerCase();
  const kind = String(error?.status ?? '').toLowerCase();
  const says = String(error?.message || '').slice(0, 600);
  if (BLOCKED.test(code)) return 'Google’s filter refused this picture. Change the wishes, or try once more.';
  if (status === 401 || code === 'authentication' || /api key/i.test(says)) return 'Google did not accept the API key. Check it in Settings, Google Gemini.';
  if (status === 402 || code === 'payment_required') return 'Google wants billing switched on for this key: pictures have no free tier.';
  // Google's own words go along: which limit it means decides what helps.
  if (status === 429) return `${/free.?tier/i.test(says) ? 'Google counts this key as being on the free plan, which does not cover this.' : 'A limit of your Google account is reached. Check billing and quota in Google AI Studio.'}${says ? ` Google says: ${says}` : ''}`;
  if (status === 403 || kind === 'permission_denied') return `Google does not allow this for your key${says ? `: ${says}` : '.'}`;
  if (status === 404) return 'Google does not know this model any more. Choose another one in Settings, Google Gemini.';
  return `Google answered ${status}${says ? `: ${says}` : '.'}`;
}

/** `refused`: Google said no to this one picture; the next may well work. A mark, not a class: see CLAUDE.md on shared modules. */
const refused = (text: string) => Object.assign(new Error(text), { refused: true });

async function call(doFetch: typeof fetch, key: string, path: string, seconds: number, body?: unknown): Promise<any> {
  if (!key) throw new Error('Add the Gemini API key in Settings first.');
  let res: Response;
  let data: any;
  try {
    // The key goes in a header, not in the address: addresses end up in logs.
    res = await doFetch(`${API}${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-goog-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(seconds * 1000) });
    data = await res.json().catch(() => null);
  } catch {
    throw new Error(body ? 'Google did not answer in time. The request may still have been charged.' : 'Google could not be reached.');
  }
  if (!res.ok || data?.error) {
    const error = Array.isArray(data) ? data[0]?.error : data?.error;
    const text = geminiProblem(res.status, error);
    throw BLOCKED.test(String(error?.code ?? '').toLowerCase()) ? refused(text) : new Error(text);
  }
  return data;
}

const blocksOf = (d: any): any[] => (Array.isArray(d?.steps) ? d.steps : []).filter((s: any) => s?.type === 'model_output').flatMap((s: any) => (Array.isArray(s.content) ? s.content : []));

/** Reads the model's description: free, and shows whether the key is known. */
export async function checkGemini(key: string, model: string, doFetch: typeof fetch = fetch): Promise<void> {
  await call(doFetch, key, `/models/${encodeURIComponent(model)}`, 20);
}

/** One wide picture from a description. Every call is charged by Google, so nothing here tries again by itself. */
export async function makeImage(key: string, model: string, prompt: string, size: '1K' | '2K' = '1K', doFetch: typeof fetch = fetch): Promise<Buffer> {
  // store: false, or Google keeps each request for weeks. 85 seconds: Cloudflare gives up on us after 100.
  const d = await call(doFetch, key, '/interactions', 85, { model, input: prompt, store: false, response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: '16:9', image_size: size } });
  const image = blocksOf(d).findLast((b: any) => b?.type === 'image' && typeof b.data === 'string' && b.data);
  if (!image) throw refused('Google sent no picture. Change the wishes, or try once more.');
  return Buffer.from(image.data, 'base64');
}

// ------------------------------- Translation --------------------------------

/** Always Google's newest fast text model: a translation is small and cheap. */
export const TEXT_MODEL = 'gemini-flash-latest';
export const TEXTS_A_CALL = 60;

/** The {names} in a text that the store fills in. A translation has to have the same ones. */
export const holesOf = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();

/** Whether a translation can be shown: something is there, with the same {names} and no markup, and it is not a runaway. */
export const goodTranslation = (source: string, text: unknown): text is string =>
  typeof text === 'string' && !!text.trim() && holesOf(text) === holesOf(source) && !/[<>]/.test(text) && text.length <= source.length * 3 + 40;

/** Translates texts of the store. What came back wrong or not at all is left out. */
export async function translateTexts(key: string, language: string, texts: string[], doFetch: typeof fetch = fetch): Promise<Record<string, string>> {
  const list = texts.slice(0, TEXTS_A_CALL);
  const input = `Translate the texts of an online store for travel eSIMs (mobile data abroad) from English into ${language}. They are headings, buttons, form labels, messages and emails.
Write the way good shops in that language do: natural, short, polite form of address, the usual words for mobile phones there. "Plan" is a package of mobile data, never an intention.
Keep names such as {days} exactly as they are, and eSIM, QR, Wi-Fi, WhatsApp, Stripe, Revolut, Telegram, Google Analytics, VPN, EID and *#06# too. Keep the punctuation at the end. A list of search words stays a list with commas.
Answer with every number and its translation.

${JSON.stringify(list.map((text, n) => ({ n, text })))}`;
  const schema = { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, text: { type: 'string' } }, required: ['n', 'text'] } };
  const d = await call(doFetch, key, '/interactions', 85, { model: TEXT_MODEL, input, store: false, response_format: { type: 'text', mime_type: 'application/json', schema } });
  let rows: any;
  try {
    rows = JSON.parse(blocksOf(d).filter((b: any) => b?.type === 'text').map((b: any) => b.text).join(''));
  } catch {
    throw refused('Google sent no usable translation.');
  }
  const out: Record<string, string> = {};
  for (const r of Array.isArray(rows) ? rows : []) if (list[r?.n] !== undefined && goodTranslation(list[r.n], r.text)) out[list[r.n]] = r.text.trim();
  return out;
}
