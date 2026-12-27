import { NextResponse } from 'next/server';
import { superOf } from '@/lib/auth';
import { alertsStatus } from '@/lib/firsty/alerts';
import { paymentsStatus, revolutStatus } from '@/lib/firsty/payments';
import { signInCheckOn } from '@/lib/turnstile';
import { secretEnds } from '@/lib/secret-ends';
import { deleteSecret, getSecret, setSecrets } from '@/lib/settings';
import { SETTING_FIELDS, SETTING_GROUPS } from '@/lib/settings-fields';

/**
 * The app's settings, for /admin/settings.
 *   GET   every field: its value, or for a secret whether it is filled in and its first and last 4 characters
 *   POST  { values: { KEY: 'value' } }  save the fields given ('' clears one)
 * A whole secret is never sent back. The Firsty account and the Stripe and Revolut keys
 * cannot be changed while alerts or payments are registered with them.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function view() {
  return {
    groups: SETTING_GROUPS.map((g) => ({
      id: g.id,
      section: g.section,
      title: g.title,
      test: g.test || '',
      steps: g.steps,
      about: g.about,
      // Zoho's code is used up when it connects, so an empty field says nothing.
      connected: g.id === 'zoho' ? getSecret('ZOHO_REFRESH_TOKEN') !== '' : null,
      fields: g.fields.map((f) => {
        const value = getSecret(f.key);
        return { key: f.key, label: f.label, hint: f.hint || '', secret: !!f.secret, choices: f.choices || null, filled: value !== '', value: f.secret ? '' : value, ends: f.secret ? secretEnds(value) : '' };
      }),
    })),
  };
}

export async function GET(request: Request) {
  if (!superOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  return NextResponse.json(view(), { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!superOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Bad request.' }, { status: 400, headers: NO_STORE });
  }
  const given = body?.values && typeof body.values === 'object' ? (body.values as Record<string, unknown>) : {};
  const errors: Record<string, string> = {};
  const save: Record<string, string> = {};
  const clear: string[] = [];
  for (const f of SETTING_FIELDS) {
    if (!(f.key in given)) continue;
    const v = String(given[f.key] ?? '').trim();
    if (v === getSecret(f.key)) continue;
    if (v === '') {
      clear.push(f.key);
      continue;
    }
    if (v.length > 2000) errors[f.key] = 'Too long.';
    else if (f.choices && !f.choices.some((c) => c.value === v)) errors[f.key] = 'Choose one of the options.';
    else if (f.check && f.check(v)) errors[f.key] = f.check(v);
    else save[f.key] = v;
  }
  const touched = [...Object.keys(save), ...clear];
  if (touched.some((k) => k.startsWith('FIRSTY_')) && alertsStatus().ready) {
    for (const k of touched.filter((k) => k.startsWith('FIRSTY_'))) errors[k] = 'Turn off alerts on the eSIMs page first: they are registered with this Firsty account.';
  }
  if (touched.includes('STRIPE_SECRET_KEY') && paymentsStatus().receiving) errors.STRIPE_SECRET_KEY = 'Turn off card payment on the eSIMs page first: it is registered with this Stripe key.';
  if (touched.some((k) => k.startsWith('REVOLUT_')) && revolutStatus().receiving) {
    for (const k of touched.filter((k) => k.startsWith('REVOLUT_'))) errors[k] = 'Turn off Revolut on the eSIMs page first: it is registered with this key.';
  }
  if (Object.keys(errors).length) return NextResponse.json({ ok: false, error: 'Some fields need another look. Nothing was saved.', errors, ...view() }, { status: 400, headers: NO_STORE });

  // A wrong Turnstile key would block the sign-in form, so the check there waits for the owner to try the new keys.
  const paused = signInCheckOn() && (touched.includes('TURNSTILE_SITE_KEY') || touched.includes('TURNSTILE_SECRET_KEY'));
  if (paused) save.TURNSTILE_SIGNIN = 'off';
  setSecrets(save);
  for (const k of clear) deleteSecret(k);
  return NextResponse.json({ ok: true, saved: touched.length, message: paused ? 'Saved. The Turnstile check on the admin sign-in is off until you turn it on again.' : 'Saved.', ...view() }, { headers: NO_STORE });
}
