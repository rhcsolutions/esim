// Cloudflare Turnstile: the public form is refused without a token that
// Cloudflare confirms (fail closed, also when the secret is not set up).
import { getSecret } from './settings';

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
