import type { PayMethod } from '@/lib/pay-methods';

/** Logos of the ways to pay, each with its name for people who cannot see it. `mono`: in the site's own colour, for the footer. */
export default function PayLogos({ methods, label, mono }: { methods: PayMethod[]; label: string; mono?: boolean }) {
  if (!methods.length) return null;
  return (
    <ul className={mono ? 'rh-pay rh-pay-mono' : 'rh-pay'} aria-label={label}>
      {methods.map((m) => (
        <li key={m.id} title={m.name} className={!m.logo && m.name.length > 12 ? 'long' : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {m.logo ? <img src={`/pay${mono ? '-mono' : ''}/${m.id}.svg`} alt={m.name} width={46} height={29} loading="lazy" /> : <span>{m.name}</span>}
        </li>
      ))}
    </ul>
  );
}
