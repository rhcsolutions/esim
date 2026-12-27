/** Where the buyer is on the way from an account to an eSIM. */
export default function BuySteps({ now, t }: { now: 1 | 2 | 3 | 4 | 5; t: (s: string) => string }) {
  const steps = ['Your account', 'Email check', 'Destination and plan', 'Payment', 'Your eSIM'];
  return (
    <ol className="rh-steps" aria-label={t('Steps to your eSIM')}>
      {steps.map((s, i) => <li key={s} className={i + 1 < now ? 'done' : ''} aria-current={i + 1 === now ? 'step' : undefined}><span>{t(s)}</span></li>)}
    </ol>
  );
}
