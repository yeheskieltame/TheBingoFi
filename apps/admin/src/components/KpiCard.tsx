import Link from "next/link";

interface KpiCardProps {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  /** Makes the card a link (e.g. open flags -> the flags queue). */
  readonly href?: string;
}

export function KpiCard({ label, value, hint, href }: KpiCardProps) {
  const body = (
    <>
      <div className="text-[11px] font-semibold tracking-[0.1em] text-ink-2 uppercase">{label}</div>
      <div className="mt-1 text-2xl font-bold tracking-tight text-ink tabular-nums">{value}</div>
      {hint ? <div className="mt-0.5 text-ink-2">{hint}</div> : null}
    </>
  );
  const box =
    "card relative block overflow-hidden before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-gold";
  return href ? (
    <Link href={href} className={`${box} no-underline transition-shadow hover:shadow-md`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}
