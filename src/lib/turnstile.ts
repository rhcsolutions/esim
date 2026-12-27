// Cloudflare Turnstile: the public form is refused without a token that
// Cloudflare confirms (fail closed, also when the secret is not set up).
import { getSecret } from './settings';

/** Whether the admin sign-in asks for the check too. */
export const signInCheckOn = () => getSecret('TURNSTILE_SIGNIN') !== 'off' && !!getSecret('TURNSTILE_SITE_KEY') && !!getSecret('TURNSTILE_SECRET_KEY');

/** Is the stored secret key known to Cloudflare? Asked with a made-up token, which only a good key gets refused for. */
export async function testTurnstile(): Promise<{ ok: boolean; error: string }> {
  const r = await verifyTurnstileToken('settings-test');
  return r.error === 'invalid-input-response' ? { ok: true, error: '' } : { ok: false, error: r.error === 'invalid-input-secret' ? 'Cloudflare does not know this secret key.' : `Cloudflare said: ${r.error}` };
}

export async function verifyTurnstileToken(token: string): Promise<{ success: boolean; error?: string }> {
  const secret = getSecret('TURNSTILE_SECRET_KEY');
  if (!secret) {
    console.error('[turnstile] the secret key is not set up');
    return { success: false, error: 'not set up' };
  }
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(10_000),
    });
    const data: any = await res.json();
    if (data?.success) return { success: true };
    console.warn('[turnstile] refused:', data?.['error-codes']);
    return { success: false, error: data?.['error-codes']?.[0] || 'refused' };
  } catch (e) {
    console.error('[turnstile]', e instanceof Error ? e.message : e);
    return { success: false, error: 'could not be checked' };
  }
}
