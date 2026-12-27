import { MdExpandMore } from 'react-icons/md';
import { jsonLd } from '@/lib/seo';

/** What people ask before they buy. The same words go to search engines and AI as structured data. */
export const QUESTIONS: [string, string][] = [
  ['What is a travel eSIM?', 'An eSIM is a SIM card built into your phone. You buy a data plan online, install it with a tap or a QR code, and have mobile internet abroad without a plastic SIM card or roaming charges from your own operator.'],
  ['Which phones support eSIM?', 'Most iPhones from 2018 on, Google Pixel phones and newer Samsung Galaxy models. The phone must not be locked to a network. To check, dial *#06#: a phone with eSIM shows an EID number.'],
  ['Do I keep my own number and WhatsApp?', 'Yes. Your own SIM stays in the phone for calls and texts. The travel eSIM carries only mobile data, so WhatsApp and other apps keep your number.'],
  ['Is an eSIM safer than public Wi-Fi?', 'With your own mobile data you do not need open Wi-Fi in hotels, airports and cafés, where others may be able to watch your traffic. An eSIM also cannot be taken out of a lost phone. It does not replace a VPN.'],
  ['What about my privacy?', 'To buy, you give only your name, email address and country. This store has no advertising trackers, and your card details go to the payment provider, never to us.'],
  ['When should I install the eSIM?', 'Before you leave, while you have Wi-Fi. When you arrive, switch the eSIM on and allow data roaming for it.'],
];

export default function StoreQuestions({ t }: { t: (s: string) => string }) {
  return (
    <section className="rh-band" id="questions">
      <div className="rh-wrap">
        <h2>{t('Questions about travel eSIMs')}</h2>
        <div className="rh-faq">
          {QUESTIONS.map(([q, a]) => <details key={q}><summary>{t(q)}<MdExpandMore aria-hidden="true" /></summary><p>{t(a)}</p></details>)}
        </div>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: QUESTIONS.map(([q, a]) => ({ '@type': 'Question', name: t(q), acceptedAnswer: { '@type': 'Answer', text: t(a) } })) })} />
    </section>
  );
}
