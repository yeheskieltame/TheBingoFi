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
      <div className="text-[11px] font-semibold tracking-wide text-neutral-600 uppercase">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {hint ? <div className="text-neutral-600">{hint}</div> : null}
    </>
  );
  const box = "block border border-black p-3";
  return href ? (
    <Link href={href} className={`${box} no-underline hover:bg-neutral-100`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}
