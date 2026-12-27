import type { PayMethod } from '@/lib/pay-methods';

/** Logos of the ways to pay, each with its name for people who cannot see it. */
export default function PayLogos({ methods, label }: { methods: PayMethod[]; label: string }) {
  if (!methods.length) return null;
  return (
    <ul className="rh-pay" aria-label={label}>
      {methods.map((m) => (
        <li key={m.id} title={m.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {m.logo ? <img src={`/pay/${m.id}.svg`} alt={m.name} width={46} height={29} loading="lazy" /> : <span>{m.name}</span>}
        </li>
      ))}
    </ul>
  );
}
