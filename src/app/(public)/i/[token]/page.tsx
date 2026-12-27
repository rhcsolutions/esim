import type { Metadata } from 'next';
import { FaApple } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { dataSize, placeNamer } from '@/lib/destinations';
import { getHandover } from '@/lib/firsty';
import { getOrderByToken, soldOf } from '@/lib/firsty/store';

/**
 * A customer's private install page: QR code, install buttons and the manual
 * values for their eSIM. Opened from the link in their email; the token is 128
 * random bits. The eSIM is read from Firsty on each view (the activation code
 * is not stored here). Never indexed: noindex here, in the middleware's
 * X-Robots-Tag and in robots.txt.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Install your eSIM | eSIM Heimman',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rh-page">
      <div className="rh-wrap">
        <h1>{title}</h1>
        {children}
      </div>
    </section>
  );
}

export default async function InstallPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = getOrderByToken(token);
  if (!order) {
    return (
      <Shell title="Link not recognised">
        <p className="rh-lead">This eSIM link is not valid. Open the link from your email again, or contact us and we will help.</p>
        <p className="rh-gap"><a href={`/contacts?i=${token}`} className="rh-btn rh-btn-ghost">Get in touch</a></p>
      </Shell>
    );
  }

  let h: Awaited<ReturnType<typeof getHandover>> | null = null;
  try {
    h = await getHandover(order.id);
  } catch {
    h = null;
  }
  if (!h || !h.activationCode) {
    return (
      <Shell title="Your eSIM is not ready yet">
        <p className="rh-lead">We could not read your eSIM just now. Wait a minute and reload this page. If it keeps happening, contact us.</p>
        <p className="rh-gap"><a href={`/contacts?i=${token}`} className="rh-btn rh-btn-ghost">Get in touch</a></p>
      </Shell>
    );
  }

  // Firsty's own name for a plan ("GB 1GB TS NR") says little to a customer.
  const sold = soldOf(order.id);
  const plan = sold?.destination ? [placeNamer('en', (s) => s)(sold.destination), dataSize(sold.megabytes)].filter(Boolean).join(', ') : order.planName || order.planReference;
  return (
    <Shell title="Install your eSIM">
      <p className="rh-lead">Install it before you travel, while you still have Wi-Fi or mobile data. Keep this page private: it installs your eSIM.</p>

      {h.sandbox && (
        <p className="rh-warn"><strong>Test eSIM.</strong> This is a sandbox eSIM for testing. It cannot be installed on a phone and gives no data.</p>
      )}

      <div className="rh-install">
      <div className="rh-card">
        <h2>Your plan</h2>
        <dl className="rh-facts">
          <div><dt>Plan</dt><dd>{plan}</dd></div>
          {h.iccid && <div><dt>eSIM number (ICCID)</dt><dd className="rh-ltr">{h.iccid}</dd></div>}
          {h.packages.map((p) => (
            <div key={p.packageReference}>
              <dt>Data</dt>
              <dd>{[p.status, p.total && `${p.remaining || p.total} of ${p.total} left`, p.expiresAt && `until ${new Date(p.expiresAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })}`].filter(Boolean).join(' · ')}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="rh-card">
        <h2>On the phone that will use the eSIM</h2>
        <p>Open this page on that phone and tap the button for it.</p>
        <div className="rh-duo">
          <a href={h.iosLink} className="rh-btn rh-btn-pri"><FaApple aria-hidden="true" />Install on iPhone</a>
          <a href={h.androidLink} className="rh-btn rh-btn-ghost"><FcGoogle aria-hidden="true" />Install on Android</a>
        </div>
        <p className="rh-fine">The iPhone button needs iOS 17.4 or later. On an older iPhone, scan the QR code or enter the details by hand.</p>
      </div>

      <div className="rh-card">
        <h2>From another screen</h2>
        <p>Show this QR code on a computer or another phone and scan it with the camera of the phone that will use the eSIM.</p>
        {/* A data: image made on the server; the code is not sent to any other host. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="rh-qr" src={h.qrDataUrl} width={260} height={260} alt="QR code that installs your eSIM" />
      </div>

      <div className="rh-card">
        <h2>Enter the details by hand</h2>
        <p>In the phone’s settings choose to add an eSIM, then “enter details manually”.</p>
        <div className="rh-copy"><span>SM-DP+ address</span><code className="rh-ltr">{h.smdpAddress}</code></div>
        <div className="rh-copy"><span>Activation code</span><code className="rh-ltr">{h.matchingId}</code></div>
      </div>

      <div className="rh-card">
        <h2>After installing</h2>
        <ol className="rh-num">
          <li>Keep the eSIM switched off until you arrive, unless your plan already covers where you are.</li>
          <li>On arrival, switch the eSIM on and allow data roaming for it.</li>
          <li>Choose it as the line for mobile data.</li>
        </ol>
        <p>Need help? <a href={`/contacts?i=${token}`}>Contact us</a>.</p>
      </div>
      </div>
    </Shell>
  );
}
