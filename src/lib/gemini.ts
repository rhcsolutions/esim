// A small client for Google's Gemini image models ("Nano Banana"), over the
// Interactions API. Plain HTTP, no SDK, no imports, so the tests can load it.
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
  const says = String(error?.message || '').slice(0, 200);
  if (BLOCKED.test(code)) return 'Google’s filter refused this picture. Change the wishes, or try once more.';
  if (status === 401 || code === 'authentication' || /api key/i.test(says)) return 'Google did not accept the API key. Check it in Settings, Google Gemini.';
  if (status === 402 || code === 'payment_required') return 'Google wants billing switched on for this key: pictures have no free tier.';
  if (status === 429) return 'The limit of your Google account is reached. Wait a little, or check billing and quota in Google AI Studio.';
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
    throw new Error(body ? 'Google did not answer in time. The picture may still have been charged.' : 'Google could not be reached.');
  }
  if (!res.ok || data?.error) {
    const error = Array.isArray(data) ? data[0]?.error : data?.error;
    const text = geminiProblem(res.status, error);
    throw BLOCKED.test(String(error?.code ?? '').toLowerCase()) ? refused(text) : new Error(text);
  }
  return data;
}

/** Reads the model's description: free, and shows whether the key is known. */
export async function checkGemini(key: string, model: string, doFetch: typeof fetch = fetch): Promise<void> {
  await call(doFetch, key, `/models/${encodeURIComponent(model)}`, 20);
}

/** One wide picture from a description. Every call is charged by Google, so nothing here tries again by itself. */
export async function makeImage(key: string, model: string, prompt: string, size: '1K' | '2K' = '1K', doFetch: typeof fetch = fetch): Promise<Buffer> {
  // store: false, or Google keeps each request for weeks. 85 seconds: Cloudflare gives up on us after 100.
  const d = await call(doFetch, key, '/interactions', 85, { model, input: prompt, store: false, response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: '16:9', image_size: size } });
  const blocks = (Array.isArray(d?.steps) ? d.steps : []).filter((s: any) => s?.type === 'model_output').flatMap((s: any) => (Array.isArray(s.content) ? s.content : []));
  const image = blocks.findLast((b: any) => b?.type === 'image' && typeof b.data === 'string' && b.data);
  if (!image) throw refused('Google sent no picture. Change the wishes, or try once more.');
  return Buffer.from(image.data, 'base64');
}
