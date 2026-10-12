/** Small presentational primitives shared by every page. */

import type { ReactNode } from "react";

import { errorMessage } from "@/lib/errors";
import { formatDateTime, relativeTime, shortWallet } from "@/lib/format";

export function PageHeader({ title, children }: { readonly title: string; readonly children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Section({
  title,
  children,
  actions,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
}) {
  return (
    <section className="mb-8" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[12px] font-semibold tracking-[0.12em] text-ink-2 uppercase">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function ErrorNotice({ error }: { readonly error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="my-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
      {errorMessage(error)}
    </p>
  );
}

export function Loading({ label = "Loading…" }: { readonly label?: string }) {
  return (
    <p role="status" className="my-2 text-ink-2">
      {label}
    </p>
  );
}

export function Empty({ children }: { readonly children: ReactNode }) {
  return (
    <p className="my-2 rounded-xl border border-dashed border-line bg-white px-4 py-6 text-center text-ink-2">
      {children}
    </p>
  );
}

export function LoadMore({
  hasMore,
  loading,
  onClick,
}: {
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly onClick: () => void;
}) {
  if (!hasMore) return null;
  return (
    <div className="mt-2">
      <button type="button" className="btn" onClick={onClick} disabled={loading}>
        {loading ? "Loading…" : "Load more"}
      </button>
    </div>
  );
}

export function Badge({ children, strong = false }: { readonly children: ReactNode; readonly strong?: boolean }) {
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-[10px] leading-4 font-bold tracking-wide uppercase ${
        strong ? "bg-navy text-gold-bright" : "bg-[#eceef5] text-ink-2"
      }`}
    >
      {children}
    </span>
  );
}

export function Mono({ children, title }: { readonly children: ReactNode; readonly title?: string }) {
  return (
    <span className="font-mono text-[12px]" title={title}>
      {children}
    </span>
  );
}

export function Wallet({ wallet }: { readonly wallet: string | null }) {
  return <Mono title={wallet ?? undefined}>{shortWallet(wallet)}</Mono>;
}

/** Relative time with the exact UTC time on hover. */
export function Time({ at }: { readonly at: string | number | null }) {
  if (at === null) return <span>—</span>;
  const iso = typeof at === "number" ? new Date(at).toISOString() : at;
  return (
    <time dateTime={iso} title={formatDateTime(at)} className="whitespace-nowrap">
      {relativeTime(at)}
    </time>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  readonly label: string;
  readonly htmlFor: string;
  readonly hint?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <span className="mt-0.5 text-[11px] text-ink-2">{hint}</span> : null}
    </div>
  );
}

/** Two-column definition list. */
export function Facts({ items }: { readonly items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
      {items.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-ink-2">{term}</dt>
          <dd className="min-w-0 break-all">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Horizontally scrollable wrapper so wide tables never break the page. */
export function TableWrap({ children }: { readonly children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-[0_1px_2px_rgb(11_18_48/0.04)]">
      {children}
    </div>
  );
}
