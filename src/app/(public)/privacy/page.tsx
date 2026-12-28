import type { Metadata } from 'next';
import { crmOn } from '@/lib/crm';
import { TERMS_VERSION } from '@/lib/customers';
import { accessReady } from '@/lib/firsty/access';
import { BACKUPS_KEPT } from '@/lib/db';
import { googleIds } from '@/lib/google';
import { ownerChannels } from '@/lib/firsty/notify';
import { payWays } from '@/lib/firsty/payments';
import { KEEP_IP_DAYS, KEEP_REQUEST_DAYS, KEEP_UNPAID_DAYS } from '@/lib/firsty/store';
import { legal } from '@/lib/settings';

/**
 * What the store does with personal data (GDPR, article 13). In English only:
 * a legal text is not machine-translated. The services named are the ones that
 * are switched on, and the periods are the ones the code uses, so the page
 * cannot fall behind. When the wording changes, change TERMS_VERSION.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Privacy policy of the eSIM store | eSIM Heimman', robots: { index: false, follow: true } };

export default function PrivacyPage() {
  const who = legal();
  const google = googleIds();
  const ways = payWays();
  const contact = who.email ? <a href={`mailto:${who.email}`}>{who.email}</a> : <a href="/contacts">our contact page</a>;
  return (
    <section className="rh-page" lang="en" dir="ltr">
      <div className="rh-wrap rh-text">
        <h1>Privacy policy</h1>
        <p className="rh-lead">What this eSIM store keeps about you, why, for how long, and how to see or delete it. Version {TERMS_VERSION}.</p>

        <h2>Who is responsible</h2>
        <p>{who.name}{who.address && `, ${who.address}`}{who.nif && `, tax number (NIF) ${who.nif}`}.{who.registration && ` ${who.registration}.`} Write to us about your data through {contact}.</p>

        <h2>What we keep, and why</h2>
        <ul>
          <li><strong>Your account:</strong> name, email address, country, a scrambled form of your password if you set one, when you accepted the terms, and the devices you are signed in on. We need it to run your account and deliver what you buy (contract).</li>
          <li><strong>Your orders:</strong> the plan, the price, when you paid and through whom, your eSIM’s number, and when it was installed, first used and ended. We need it to deliver and support your eSIM (contract) and for our books (legal duty).</li>
          <li><strong>Gift codes and requests:</strong> the name, email address, destination and message you send with them, to answer you (steps before a contract).</li>
          <li><strong>Messages from the contact form:</strong> your name, email address and message, with your eSIMs and orders when you are signed in, go straight to our staff so that they can answer. The store itself does not keep them.</li>
          <li><strong>Your IP address</strong> when you buy, send a form or ask for a code, to stop fraud and floods of requests (our legitimate interest).</li>
        </ul>
        <p>We never see your card number. We do not see which websites you visit or what you do online with your eSIM. We make no profiles and no automated decisions about you, and we send no advertising.</p>

        <h2>Who else gets some of it</h2>
        <ul>
          <li><strong>Firsty</strong> supplies the eSIMs. It gets a random customer number, not your name or email address, and sees the technical use of the eSIM.</li>
          {accessReady() && <li><strong>eSIM Access</strong> supplies some of the eSIMs. It gets a random order number, not your name or email address, and sees the technical use of the eSIM.</li>}
          {ways.length > 0 && <li><strong>{ways.map((w) => (w === 'revolut' ? 'Revolut' : 'Stripe')).join(' and ')}</strong> {ways.length > 1 ? 'take' : 'takes'} the payment and {ways.length > 1 ? 'get' : 'gets'} your email address, the plan and the price{ways.includes('revolut') ? '; Revolut also gets your name' : ''}. What you type on the payment page goes only to them.</li>}
          <li><strong>Brevo</strong> sends our emails, so it handles your name, your email address and the emails.</li>
          <li><strong>Cloudflare</strong> protects the site and checks that forms are filled in by people. It handles your IP address and technical details of your browser.</li>
          {ownerChannels().telegram && <li><strong>Telegram</strong> carries messages to our own staff about new orders and messages from the contact form, with the customer’s name, email address, eSIMs and message.</li>}
          {google && <li><strong>Google</strong> counts visits to the store pages with {[google.analytics && 'Google Analytics', google.tagManager && 'Google Tag Manager'].filter(Boolean).join(' and ')}. {google.analytics && 'Until you answer our question about it, Google only gets a signal that a page with our destinations or plans was opened, with your IP address and technical details of your browser, and sets no cookies. '}If you agree, it also sets cookies, to see which of these pages one visitor opens. If you say no, nothing from Google is loaded any more. It gets nothing from your account, payment or install pages.</li>}
          {crmOn() && <li><strong>Zoho</strong> hosts our customer records: your name, email address, country and purchases.</li>}
          <li><strong>Your employer,</strong> when it bought the eSIM for you: it sees your name, the email address it gave us, and whether the eSIM is installed.</li>
        </ul>
        <p>Some of these companies also work outside the European Economic Area. Your data then goes there under an adequacy decision or the European Commission’s standard contractual clauses. Ask us for details.</p>

        <h2>How long we keep it</h2>
        <ul>
          <li>Your account: until you delete it.</li>
          <li>Payment records with your name and email address: {who.recordYears} years, for our books.</li>
          <li>Checkouts you did not pay: {KEEP_UNPAID_DAYS} days. Answered requests and used gift codes: {KEEP_REQUEST_DAYS} days.</li>
          <li>IP addresses: {KEEP_IP_DAYS} days. Emailed codes: one day.</li>
          <li>Backups: {BACKUPS_KEPT} days. Something you delete is gone from them after that.</li>
        </ul>

        <h2>Your rights</h2>
        <p>You can see, correct, download and delete your data yourself under <a href="/account/settings">Account information</a>. Deleting your account erases everything except the payment records we have to keep. You can also ask us to do any of this, to limit how we use your data, or object to it. If you think we handle your data wrongly, you can complain to the data protection authority of your country.</p>

        <h2>Cookies</h2>
        <p>These the store cannot work without, so we do not ask for consent for them: one keeps you signed in (30 days), and two remember the language and currency you chose (one year). Cloudflare’s form check may set its own for security. {google ? 'There are no advertising cookies.' : 'There are no advertising or statistics cookies.'}</p>
        {google && <p>If you agree to it, Google Analytics sets cookies to tell visits apart (up to two years, consent). Your answer is kept for six months. You can change it at any time under “Cookie settings” at the bottom of each page.</p>}
      </div>
    </section>
  );
}
