import Image from "next/image";

import cloudbank from "@/assets/cloudbank.webp";

/**
 * The seam between the pinned hero film and the first section: a painted bank
 * of cloud and falling snow (2048×768, transparent at the top, flat page grey
 * at the bottom) that the film sinks into, replacing the hairline.
 *
 * Its negative margins are % of the width, so they scale with the art: the top
 * one pulls the band up so the film's hard bottom edge lands at ~75% of the
 * band's height — below the bank's central dip, where it is solid across; the
 * bottom one tucks the flat grey under How to Play's top padding (never as far
 * as its eyebrow; How to Play is transparent and stacked above this band, so
 * its text always wins). A CSS fade over the bottom ~42%, solid #DADADA from its
 * middle down, covers the painted grey's drift (it has a darker streak near
 * the foot) so the band ends in exactly the page's colour. Static, server-rendered,
 * decoration only.
 */
export function CloudDivider() {
  return (
    <div aria-hidden className="pointer-events-none relative z-10 -mb-[5%] -mt-[28%] w-full select-none">
      <Image src={cloudbank} alt="" sizes="100vw" className="h-auto w-full" />
      <div className="absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-b from-transparent via-[#DADADA] via-55% to-[#DADADA]" />
    </div>
  );
}
