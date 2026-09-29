import Image from "next/image";

import lanterns from "@/assets/lanterns.webp";

/**
 * The seam between Skills and Community: a string of small lanterns hung
 * between two snowy pine tops (2048×580 after cropping the painted 2048×768
 * piece to its content) — the page's first warm light, for the section about
 * playing together. Replaces the hairline.
 *
 * The negative top margin (% of the width, so it scales with the art) hangs
 * the rope in Skills' bottom padding; the negative bottom margin pulls
 * Community up under the lowest lanterns. Community is transparent and stacked
 * above this band, so its text always wins. Static, decoration only.
 */
export function LanternDivider() {
  return (
    <div aria-hidden className="pointer-events-none relative z-10 -mb-[3%] -mt-[6%] w-full select-none">
      <Image src={lanterns} alt="" sizes="100vw" className="h-auto w-full" />
    </div>
  );
}
