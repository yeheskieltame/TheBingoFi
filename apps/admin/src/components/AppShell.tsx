"use client";

import type { AdminRole } from "@thebingofi/protocol";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { Badge, Wallet } from "@/components/ui";

const NAV: readonly { readonly href: string; readonly label: string }[] = [
  { href: "/", label: "Overview" },
  { href: "/players", label: "Players" },
  { href: "/matches", label: "Matches" },
  { href: "/flags", label: "Flags" },
  { href: "/points", label: "Points" },
  { href: "/quests", label: "Quests" },
  { href: "/skills", label: "Skills" },
  { href: "/referrals", label: "Referrals" },
  { href: "/plaza", label: "Plaza" },
  { href: "/seasons", label: "Seasons" },
  { href: "/audit", label: "Audit log" },
  { href: "/settings", label: "Settings" },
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

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-black text-white">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
          <div className="flex items-baseline gap-3">
            <span className="font-semibold">TheBingoFi back office</span>
            <span className="font-mono text-[11px] text-neutral-400" title="Game server API">
              {apiUrl}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Wallet wallet={wallet} />
            <span className="border border-white px-1 text-[11px] font-semibold uppercase">{role}</span>
            <button
              type="button"
              onClick={onSignOut}
              className="border border-white px-2 py-0.5 hover:bg-white hover:text-black"
            >
              Sign out
            </button>
          </div>
        </div>
        <nav aria-label="Sections" className="border-t border-neutral-700 px-2">
          <ul className="flex flex-wrap">
            {NAV.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`block px-2 py-1.5 no-underline ${
                      active ? "bg-white text-black" : "text-neutral-300 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      {role === "viewer" ? (
        <p className="border-b border-neutral-300 bg-neutral-100 px-4 py-1 text-neutral-700">
          <Badge>Read only</Badge> Viewer role: actions are hidden.
        </p>
      ) : null}
      <main className="w-full max-w-[1400px] flex-1 px-4 py-4">{children}</main>
    </div>
  );
}
