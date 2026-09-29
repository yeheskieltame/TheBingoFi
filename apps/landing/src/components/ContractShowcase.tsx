"use client";

import Image, { type StaticImageData } from "next/image";
import { useState } from "react";

import seal from "@/assets/contract-seal.webp";

export interface ShowcaseContract {
  readonly name: string;
  readonly role: string;
  readonly address: string;
  readonly shortAddress: string;
  readonly explorerUrl: string;
}

export interface ContractShowcaseProps {
  readonly contracts: readonly ShowcaseContract[];
  /** Decorative artwork for the circles either side of the centre, outermost first. */
  readonly art: readonly StaticImageData[];
  readonly title: string;
  readonly network: string;
  readonly addressLabel: string;
  readonly viewOnExplorer: string;
  readonly previous: string;
  readonly next: string;
}

/** Circle diameters from the outermost pair to the one beside the centre, in px. */
const RING = [72, 112, 148] as const;

/** The one place on the page set in a monospaced face: hexadecimal addresses. */
const MONO = "font-[ui-monospace,SFMono-Regular,Menlo,monospace]";

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      <path d="M4 12 12 4M5.5 4H12v6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The four deployed contracts as a picker: a column of pills on the left (the
 * pill selects, its arrow is the explorer link) and, on the right, a band of
 * circles that swells toward a black centre disc holding the selected
 * contract. The outer circles are game art — decoration, `aria-hidden`.
 */
export function ContractShowcase({
  contracts,
  art,
  title,
  network,
  addressLabel,
  viewOnExplorer,
  previous,
  next,
}: ContractShowcaseProps) {
  const [active, setActive] = useState(0);
  const count = contracts.length;
  const current = contracts[active] ?? contracts[0];
  const step = (delta: number) => setActive((index) => (index + delta + count) % count);
  // The art turns with the selection, so stepping through the contracts moves
  // the whole band rather than only the centre disc.
  const pick = (i: number) => art[(i + active * 2) % Math.max(art.length, 1)];
  const left = RING.map((size, i) => ({ size, image: pick(i) }));
  const right = [...RING].reverse().map((size, i) => ({ size, image: pick(RING.length + i) }));

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(260px,340px)_1fr] lg:gap-16">
      <ul className="flex flex-col gap-3">
        {contracts.map((contract, index) => {
          const selected = index === active;
          return (
            <li
              key={contract.name}
              className={`flex items-center gap-3 rounded-full border py-1.5 pl-5 pr-1.5 transition-colors duration-300 ${
                selected ? "border-black/40" : "border-black/10 hover:border-black/25"
              }`}
            >
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => setActive(index)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
              >
                <span
                  aria-hidden
                  className={`size-1.5 rounded-full transition-colors ${selected ? "bg-black" : "bg-black/20"}`}
                />
                <span className={`truncate text-sm ${selected ? "text-black" : "text-black/55"}`}>{contract.name}</span>
              </button>
              <a
                href={contract.explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${contract.name} · ${viewOnExplorer}`}
                title={viewOnExplorer}
                className="grid size-9 shrink-0 place-items-center rounded-full text-black/60 transition-colors duration-300 hover:bg-black hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                <Arrow />
              </a>
            </li>
          );
        })}
      </ul>

      <div className="flex min-w-0 flex-col gap-8">
        <div className="flex items-center justify-between gap-4">
          <p className="microlabel text-[11px] uppercase tracking-[0.25em] text-black/60">{title}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={previous}
              onClick={() => step(-1)}
              className="grid size-8 place-items-center rounded-full text-black/70 transition-colors hover:bg-black/5 hover:text-black"
            >
              <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.5}>
                <path d="M10 3 5 8l5 5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <span aria-hidden className="flex items-center gap-1">
              {contracts.map((contract, index) => (
                <span
                  key={contract.name}
                  className={`h-1 rounded-full transition-all duration-300 ${
                    index === active ? "w-4 bg-black" : "w-1 bg-black/20"
                  }`}
                />
              ))}
            </span>
            <button
              type="button"
              aria-label={next}
              onClick={() => step(1)}
              className="grid size-8 place-items-center rounded-full text-black/70 transition-colors hover:bg-black/5 hover:text-black"
            >
              <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.5}>
                <path d="m6 3 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>

        {/* The band: full-colour art circles, ringed in frost, swell toward a
            night-blue centre disc, straight on the page's grey.
            Below `md` the outermost pair is dropped and the band is clipped
            evenly at the edges, so it fits a phone. */}
        <div className="flex items-center justify-center overflow-hidden py-6">
          {left.map(({ size, image }, i) => (
            <Circle key={`l${size}`} size={size} image={image} hideOnMobile={i < 1} />
          ))}
          <div
            aria-live="polite"
            className="relative z-10 mx-2 grid size-[240px] shrink-0 place-items-center rounded-full p-12 text-center text-white shadow-[0_0_40px_rgba(111,168,220,0.7)] md:size-[260px]"
          >
            {/* A frozen seal: gold-and-ice ornament in the rim, dark ice in the
                middle, with a little extra shade behind the text. */}
            <Image src={seal} alt="" aria-hidden fill sizes="260px" className="rounded-full object-cover" />
            <span
              aria-hidden
              className="absolute inset-[18%] rounded-full bg-[radial-gradient(circle,rgba(8,18,33,0.55),transparent_75%)]"
            />
            {current && (
              <div key={current.name} className="relative flex flex-col items-center gap-2">
                <span className="microlabel text-[9px] uppercase tracking-[0.25em] text-[#CFE2F3]">{network}</span>
                <span className="text-base font-medium [text-shadow:0_1px_8px_rgba(8,18,33,0.9)]">{current.name}</span>
                <span className="text-[12px] font-light text-[#E3ECF4] [text-shadow:0_1px_6px_rgba(8,18,33,0.9)]">
                  {current.role}
                </span>
                <span className={`${MONO} mt-1 text-[11px] text-[#F6C453]`} title={current.address}>
                  <span className="sr-only">{`${addressLabel}: ${current.address}`}</span>
                  <span aria-hidden>{current.shortAddress}</span>
                </span>
              </div>
            )}
          </div>
          {right.map(({ size, image }, i) => (
            <Circle key={`r${size}`} size={size} image={image} hideOnMobile={i >= 2} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Circle({
  size,
  image,
  hideOnMobile,
}: {
  size: number;
  image: StaticImageData | undefined;
  hideOnMobile: boolean;
}) {
  return (
    <div
      aria-hidden
      className={`relative mx-1 shrink-0 overflow-hidden rounded-full bg-[#CFE2F3] shadow-[0_0_0_3px_rgba(255,255,255,0.85),0_10px_24px_-8px_rgba(47,111,174,0.55)] ${
        hideOnMobile ? "hidden md:block" : ""
      }`}
      style={{ width: size, height: size }}
    >
      {image && <Image src={image} alt="" fill sizes={`${size}px`} className="object-cover" />}
    </div>
  );
}
