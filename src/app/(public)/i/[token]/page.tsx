import type { Metadata } from 'next';
import { getHandover } from '@/lib/firsty';
import { getOrderByToken } from '@/lib/firsty/store';

/**
 * A customer's private install page: QR code, install buttons and the manual
 * values for their eSIM. Opened from the link in their email; the token is 128
 * random bits. The eSIM is read from Firsty on each view (the activation code
 * is not stored here). Never indexed: noindex here, in the middleware's
 * X-Robots-Tag and in robots.txt.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Install your eSIM | RHC Solutions',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rh-phero rh-gridbg">
      <div className="rh-wrap rh-esim" style={{ position: 'relative', zIndex: 2 }}>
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
        <p className="lead">This eSIM link is not valid. Open the link from your email again, or contact us and we will help.</p>
        <div className="rh-cta-row">
          <a href="https://rhcsolutions.com/contact" className="rh-btn rh-btn-ghost">Get in touch</a>
        </div>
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
        <p className="lead">We could not read your eSIM just now. Wait a minute and reload this page. If it keeps happening, contact us.</p>
        <div className="rh-cta-row">
          <a href="https://rhcsolutions.com/contact" className="rh-btn rh-btn-ghost">Get in touch</a>
        </div>
      </Shell>
    );
  }

  const plan = order.planName || order.planReference;
  return (
    <Shell title="Install your eSIM">
      <p className="lead">Install it before you travel, while you still have Wi-Fi or mobile data. Keep this page private: it installs your eSIM.</p>

      {h.sandbox && (
        <p className="rh-esim-note"><strong>Test eSIM.</strong> This is a sandbox eSIM for testing. It cannot be installed on a phone and gives no data.</p>
      )}

      <div className="rh-esim-card">
        <h2>Your plan</h2>
        <dl className="rh-esim-facts">
          <div><dt>Plan</dt><dd>{plan}</dd></div>
          {h.iccid && <div><dt>eSIM number (ICCID)</dt><dd className="rh-ltr">{h.iccid}</dd></div>}
          {h.packages.map((p) => (
            <div key={p.packageReference}>
              <dt>Data</dt>
              <dd>{[p.status, p.total && `${p.remaining || p.total} of ${p.total} left`, p.expiresAt && `until ${p.expiresAt.slice(0, 10)}`].filter(Boolean).join(' · ')}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="rh-esim-card">
        <h2>On the phone that will use the eSIM</h2>
        <p>Open this page on that phone and tap the button for it.</p>
        <div className="rh-cta-row">
          <a href={h.iosLink} className="rh-btn rh-btn-pri">Install on iPhone</a>
          <a href={h.androidLink} className="rh-btn rh-btn-ghost">Install on Android</a>
        </div>
        <p style={{ fontSize: 'var(--rh-fs-sm)', color: 'var(--rh-ts)' }}>The iPhone button needs iOS 17.4 or later. On an older iPhone, scan the QR code or enter the details by hand.</p>
      </div>

      <div className="rh-esim-card">
        <h2>From another screen</h2>
        <p>Show this QR code on a computer or another phone and scan it with the camera of the phone that will use the eSIM.</p>
        {/* A data: image made on the server; the code is not sent to any other host. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="rh-esim-qr" src={h.qrDataUrl} width={260} height={260} alt="QR code that installs your eSIM" />
      </div>

      <div className="rh-esim-card">
        <h2>Enter the details by hand</h2>
        <p>In the phone’s settings choose to add an eSIM, then “enter details manually”.</p>
        <span className="rh-esim-label">SM-DP+ address</span>
        <code className="rh-esim-code rh-ltr">{h.smdpAddress}</code>
        <span className="rh-esim-label">Activation code</span>
        <code className="rh-esim-code rh-ltr">{h.matchingId}</code>
      </div>

      <div className="rh-esim-card">
        <h2>After installing</h2>
        <ol className="rh-esim-steps">
          <li>Keep the eSIM switched off until you arrive, unless your plan already covers where you are.</li>
          <li>On arrival, switch the eSIM on and allow data roaming for it.</li>
          <li>Choose it as the line for mobile data.</li>
        </ol>
        <p>Need help? <a href="https://rhcsolutions.com/contact">Contact us</a>.</p>
      </div>
    </Shell>
  );
}
