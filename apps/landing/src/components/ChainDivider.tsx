import Image from "next/image";

import iceChain from "@/assets/ice-chain.webp";

/**
 * The seam between Community and On-chain: a chain of frozen ice links draped
 * across the page, anchored in snow at both edges, with one gold link at the
 * centre holding a small ice cube — a block on a chain (2048×620 after
 * cropping the painted 2048×768 piece to its content). Replaces the hairline.
 *
 * The negative top margin (% of the width, so it scales with the art) lifts
 * the chain's ends into Community's bottom padding; the negative bottom margin
 * pulls On-chain up under the cube. On-chain is transparent and stacked above
 * this band, so its text always wins. Static, decoration only.
 */
export function ChainDivider() {
  return (
    <div aria-hidden className="pointer-events-none relative z-10 -mb-[3%] -mt-[6%] w-full select-none">
      <Image src={iceChain} alt="" sizes="100vw" className="h-auto w-full" />
    </div>
  );
}
