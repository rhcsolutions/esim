// The emails about the account itself, in the customer's language: a code, or a
// note that something about their sign-in changed.
import { CODE_MINUTES } from './customers';
import { E, esc, h1, p, shell } from './email-ui';
import { sendCustomerEmail } from './firsty/notify';
import { getTranslator, isRtl, LOCALES } from './i18n';

const SUBJECT = { signin: 'Your sign-in code', confirm: 'Your confirmation code', email: 'Confirm your new email address' };
const LEAD = { signin: 'Enter this code to sign in to your eSIM account:', confirm: 'Enter this code to confirm that it is you:', email: 'Enter this code to use this address for your eSIM account:' };

const pick = (locale: unknown) => (LOCALES.includes(String(locale)) ? String(locale) : 'en');

export async function sendCode(to: string, code: string, about: keyof typeof SUBJECT, wanted: unknown): Promise<boolean> {
  const locale = pick(wanted);
  const t = await getTranslator(locale);
  const html = shell(
    [
      h1(t(SUBJECT[about])),
      p(esc(t(LEAD[about]))),
      p(`<span dir="ltr" style="font-family:${E.mono};font-size:32px;line-height:44px;font-weight:700;letter-spacing:6px;color:${E.ink};">${code}</span>`),
      p(esc(t('It works for {minutes} minutes. If you did not ask for it, ignore this email.').replace('{minutes}', String(CODE_MINUTES)))),
    ].join(''),
    { lang: locale, rtl: isRtl(locale) },
  );
  return (await sendCustomerEmail({ to, name: '', subject: `${code} · ${t(SUBJECT[about])}`, html })).ok;
}

const NOTICE = { password: 'The password of your eSIM account was changed.', email: 'Your eSIM account now uses another email address.', deleted: 'Your eSIM account was deleted.' };

/** So that nobody changes someone's account unseen. */
export async function sendNotice(to: string, about: keyof typeof NOTICE, wanted: unknown): Promise<void> {
  const locale = pick(wanted);
  const t = await getTranslator(locale);
  const html = shell([h1(t(NOTICE[about])), p(esc(t('If this was not you, reply to this email right away.')))].join(''), { lang: locale, rtl: isRtl(locale) });
  await sendCustomerEmail({ to, name: '', subject: t(NOTICE[about]), html });
}
