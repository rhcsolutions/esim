import type { Metadata } from 'next';
import { BRAND } from '@/lib/brand';
import { TERMS_VERSION } from '@/lib/customers';
import { accessReady } from '@/lib/firsty/access';
import { payWays } from '@/lib/firsty/payments';
import { legal } from '@/lib/settings';

/**
 * The terms a customer accepts when registering. In English only: a legal text
 * is not machine-translated. It describes what the store really does (delivery,
 * cancelling, adding plans), so change it together with that, and change
 * TERMS_VERSION when the wording changes.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Terms of service | eSIM Heimman', robots: { index: false, follow: true } };

export default function TermsPage() {
  const who = legal();
  const ways = payWays().map((w) => (w === 'revolut' ? 'Revolut' : 'Stripe')).join(' or ');
  return (
    <section className="rh-page" lang="en" dir="ltr">
      <div className="rh-wrap rh-text">
        <h1>Terms of service</h1>
        <p className="rh-lead">The agreement between you and us when you use this store or buy an eSIM here. Version {TERMS_VERSION}.</p>

        <h2>Who we are</h2>
        <p>{BRAND} is the store of {who.name}{who.address && `, ${who.address}`}{who.nif && `, tax number (NIF) ${who.nif}`} (“we”).{who.registration && ` ${who.registration}.`} You can reach us through <a href="/contacts">our contact page</a>{who.email && <> or at <a href={`mailto:${who.email}`}>{who.email}</a></>}.</p>
        <p>Where these terms say “consumer”, they mean a person who buys for private use and not for a business.</p>

        <h2>Your account</h2>
        <ul>
          <li>To buy, you need an account with your name, your country and an email address you have confirmed, and you must accept these terms.</li>
          <li>You must be 18 or older, or have the permission of a parent or guardian.</li>
          <li>Give correct details and keep your email address up to date: we send your eSIM there, and anyone who can read that mailbox can sign in.</li>
          <li>You can delete your account at any time. eSIMs you have already bought keep working.</li>
        </ul>

        <h2>What you buy</h2>
        <ul>
          <li>An eSIM with a prepaid data plan. The plan’s page shows the places it works in, the amount of data, how long it is valid and the price.</li>
          <li>Plans are for mobile data only. They include no phone number, calls or text messages. Your own SIM and number stay as they are, and your own operator may charge you for using them abroad.</li>
          <li>Your phone must support eSIM and must not be locked to one operator. Please check this before you buy.</li>
          <li>You need an internet connection, such as Wi-Fi, to install the eSIM.</li>
          <li>A plan ends when its data is used up or its validity is over, whichever comes first. It does not renew by itself, and data left over is not paid out.</li>
        </ul>

        <h2>Price and payment</h2>
        <ul>
          <li>You pay the price shown to you just before you pay. We add nothing to it. If the price has changed since you opened the page, we show you the new one before you pay.</li>
          <li>You can choose the currency. Prices in other currencies are converted with the reference rates of the European Central Bank. Your bank may charge its own fee.</li>
          <li>You pay once, on the payment page{ways && ` of ${ways}`}. We never see your card number.</li>
          <li>The agreement to buy is made when your payment succeeds.</li>
        </ul>

        <h2>Delivery</h2>
        <p>We order your eSIM as soon as you have paid. You see it on the screen, with a QR code, and we email you a link to it. This normally takes a few minutes. If it does not arrive, contact us. If we cannot deliver it, we refund the full price.</p>
        <p>Keep the link and the QR code to yourself: whoever has them can install the eSIM. An eSIM can normally be installed on one phone only, so do not delete it from your phone while you still need it.</p>

        <h2 id="withdrawal">Your right to withdraw</h2>
        <p>A consumer in the European Union can withdraw from a purchase within 14 days of buying, without giving a reason. Because an eSIM is delivered at once, this works as follows:</p>
        <ul>
          <li><strong>A new eSIM:</strong> before you pay, you ask us to deliver right away and accept that you lose this right once the eSIM is installed. Until it is installed, you can withdraw.</li>
          <li><strong>A plan added to an eSIM you have:</strong> it is ready to use at once. Before you pay, you ask us to add it right away and accept that you then lose this right.</li>
        </ul>
        <p>To withdraw, open the eSIM in <a href="/account">your account</a> and ask to cancel it, or tell us in any clear way through <a href="/contacts">our contact page</a>{who.email && ' or by email'}. You do not need a special form. We check that the eSIM has not been installed, end it, and refund everything you paid for it the way you paid, within 14 days of your message.</p>

        <h2>Cancelling later</h2>
        <p>If the 14 days are over and your eSIM has still not been installed or used, you can ask us in the same way. We look at each request and tell you the answer by email. Once an eSIM has been ended it cannot be brought back.</p>

        <h2>Adding or changing a plan</h2>
        <p>You can add another plan to an eSIM you bought here. A plan cannot be swapped for a different one.</p>

        <h2>If something is wrong</h2>
        <p>If your eSIM or plan does not work as described, contact us and tell us which phone you use and where you are. We help you get it working or replace it. If that is not possible within a reasonable time, you can have the price reduced or your money back. These are your legal rights when a digital service does not conform to the contract, and nothing in these terms takes them away, even after the eSIM is installed.</p>
        <p>The mobile networks belong to local operators. Coverage and speed depend on the place, the phone and how busy the network is, so we cannot promise a certain speed or a signal everywhere.</p>

        <h2>Fair use</h2>
        <p>Use your eSIM for ordinary personal or business travel. You may not:</p>
        <ul>
          <li>break the law with it, or send spam or harmful software;</li>
          <li>disturb a network, or get around its technical limits;</li>
          <li>resell eSIMs or plans without our written agreement;</li>
          <li>pay with a card or an account you are not allowed to use.</li>
        </ul>
        <p>The networks and {accessReady() ? 'our eSIM suppliers, Firsty and eSIM Access,' : 'our eSIM supplier, Firsty,'} may slow down or stop use that breaks these rules. If you seriously break them, we may end the eSIM or refuse new orders. Where we can, we tell you first and give you the chance to put it right.</p>

        <h2>Gift codes</h2>
        <p>A gift code gives you the plan it was made for. It works for a limited number of uses and may have an end date. It cannot be exchanged for money.</p>

        <h2>Companies</h2>
        <p>A company can buy eSIMs for its workers in one order. Each worker gets an email with their own eSIM, and the company sees whether it is installed. The company makes sure it may give us its workers’ names and email addresses, and that they know the fair use rules above. The right to withdraw is for consumers only; a company that wants to cancel can ask us.</p>

        <h2>What we are liable for</h2>
        <p>We are liable for damage we cause by breaking this agreement or the law. We are not liable for damage that comes from things outside our control, such as a failure of a local network, or that you could have avoided by following the instructions or these terms.</p>
        <p>Nothing here limits our liability for intent, gross negligence, death or injury, or any other liability the law does not let us limit. Do not rely on an eSIM as your only way to reach emergency services.</p>

        <h2>Your data</h2>
        <p>Our <a href="/privacy">privacy policy</a> says what we keep about you and why.</p>

        <h2>Changes to these terms</h2>
        <p>We may change these terms for later purchases. The version you accepted applies to what you have already bought.</p>

        <h2 id="complaints">Law and complaints</h2>
        <p>Please tell us first: most problems are solved quickly that way. If you are not satisfied, you can also:</p>
        <ul>
          <li>complain in the Portuguese electronic complaints book, <a href="https://www.livroreclamacoes.pt/" target="_blank" rel="noreferrer">Livro de Reclamações</a>;</li>
          <li>as a consumer, take the dispute to a consumer arbitration centre. The Portuguese consumer authority explains how at <a href="https://www.consumidor.gov.pt/" target="_blank" rel="noreferrer">consumidor.gov.pt</a>;</li>
          <li>go to court.</li>
        </ul>
        <p>Portuguese law applies. If you are a consumer living in another country, you also keep the protection that the law of your country gives you and cannot be taken away by agreement, and you can go to the courts there.</p>
      </div>
    </section>
  );
}
