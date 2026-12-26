import { NextResponse } from 'next/server';
import { adminOf } from '@/lib/auth';
import { alertsStatus } from '@/lib/firsty/alerts';
import { paymentsStatus } from '@/lib/firsty/payments';
import { deleteSecret, getSecret, setSecrets } from '@/lib/settings';
import { SETTING_FIELDS, SETTING_GROUPS } from '@/lib/settings-fields';

/**
 * The app's settings, for /admin/settings.
 *   GET   every field: its value, or for a secret only whether it is filled in
 *   POST  { values: { KEY: 'value' } }  save the fields given ('' clears one)
 * A secret is never sent back. The Firsty account and the Stripe key cannot be
 * changed while alerts or card payment are registered with them.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function view() {
  return {
    groups: SETTING_GROUPS.map((g) => ({
      id: g.id,
      title: g.title,
      about: g.about,
      fields: g.fields.map((f) => {
        const value = getSecret(f.key);
        return { key: f.key, label: f.label, hint: f.hint || '', secret: !!f.secret, choices: f.choices || null, filled: value !== '', value: f.secret ? '' : value };
      }),
    })),
  };
}

export async function GET(request: Request) {
  if (!adminOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  return NextResponse.json(view(), { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!adminOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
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
  if (Object.keys(errors).length) return NextResponse.json({ ok: false, error: 'Some fields need another look. Nothing was saved.', errors, ...view() }, { status: 400, headers: NO_STORE });

  setSecrets(save);
  for (const k of clear) deleteSecret(k);
  return NextResponse.json({ ok: true, saved: touched.length, ...view() }, { headers: NO_STORE });
}
