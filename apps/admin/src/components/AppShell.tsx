"use client";

import type { AdminRole } from "@thebingofi/protocol";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Wallet } from "@/components/ui";

const NAV: readonly { readonly group: string; readonly items: readonly { href: string; label: string }[] }[] = [
  {
    group: "",
    items: [
      { href: "/", label: "Overview" },
      { href: "/metrics", label: "Metrics" },
    ],
  },
  {
    group: "Players & economy",
    items: [
      { href: "/players", label: "Players" },
      { href: "/points", label: "Bingo Points" },
      { href: "/referrals", label: "Referrals" },
      { href: "/flags", label: "Review flags" },
    ],
  },
  {
    group: "Game content",
    items: [
      { href: "/quests", label: "Quests" },
      { href: "/skills", label: "Skills" },
      { href: "/seasons", label: "Seasons" },
      { href: "/matches", label: "Matches" },
    ],
  },
  {
    group: "Community",
    items: [
      { href: "/plaza", label: "Plaza" },
      { href: "/clubs", label: "Clubs" },
    ],
  },
  {
    group: "System",
    items: [
      { href: "/audit", label: "Audit log" },
      { href: "/settings", label: "Settings" },
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

interface AppShellProps {
  readonly wallet: string;
  readonly role: AdminRole;
  readonly apiUrl: string;
  readonly onSignOut: () => void;
  readonly children: ReactNode;
}

export function AppShell({ wallet, role, apiUrl, onSignOut, children }: AppShellProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <div className="text-lg font-bold tracking-tight text-white">
          TheBingo<span className="text-gold-bright">Fi</span>
        </div>
        <div className="text-[11px] font-semibold tracking-[0.18em] text-white/45 uppercase">Back office</div>
      </div>
      <nav aria-label="Sections" className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((section) => (
          <div key={section.group || "top"} className="mb-4">
            {section.group ? (
              <div className="px-2 pb-1.5 text-[10px] font-semibold tracking-[0.14em] text-white/40 uppercase">
                {section.group}
              </div>
            ) : null}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center rounded-lg px-2.5 py-1.5 font-medium no-underline transition-colors ${
                        active
                          ? "bg-white/10 text-gold-bright shadow-[inset_3px_0_0_var(--color-gold)]"
                          : "text-white/70 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="space-y-2 border-t border-white/10 px-5 py-4 text-white/80">
        <div className="flex items-center justify-between gap-2">
          <Wallet wallet={wallet} />
          <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold tracking-wide text-gold-bright uppercase">
            {role}
          </span>
        </div>
        <div className="truncate font-mono text-[10px] text-white/35" title="Game server API">
          {apiUrl}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full rounded-lg border border-white/15 py-1.5 text-white/80 transition-colors hover:border-white/40 hover:text-white"
        >
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-60">
      {/* Desktop: fixed sidebar. Mobile: a top bar and a drawer. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-navy lg:block">{sidebar}</aside>
      <header className="sticky top-0 z-20 flex items-center justify-between bg-navy px-4 py-3 lg:hidden">
        <span className="font-bold text-white">
          TheBingo<span className="text-gold-bright">Fi</span>{" "}
          <span className="text-xs font-semibold text-white/50">Back office</span>
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-label="Menu"
          onClick={() => setOpen((value) => !value)}
          className="rounded-lg border border-white/20 px-3 py-1 text-white"
        >
          Menu
        </button>
      </header>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-navy/50"
            onClick={() => setOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-64 bg-navy shadow-2xl">{sidebar}</aside>
        </div>
      ) : null}

      {role === "viewer" ? (
        <p className="border-b border-line bg-white px-6 py-2 text-ink-2">
          <span className="mr-2 rounded-full bg-canvas px-2 py-0.5 text-[11px] font-semibold uppercase">Read only</span>
          Viewer role: actions are hidden.
        </p>
      ) : null}
      <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
