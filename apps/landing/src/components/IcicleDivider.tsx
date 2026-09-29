import Image from "next/image";

import icicles from "@/assets/icicles.webp";

/**
 * The seam between Modes and Skills: the edge of a frozen ice shelf (2048×540
 * after cropping the painted 2048×768 piece to its content), a snow-topped
 * ledge with icicles hanging from it — a few with ice-blue shards frozen
 * inside, a nod to the skill cards below. Replaces the hairline.
 *
 * The negative top margin (% of the width, so it scales with the art) lifts
 * the ledge into Modes' bottom padding, just under "Play now"; the negative
 * bottom margin pulls Skills up so its eyebrow sits right under the tips
 * (Skills is transparent and stacked above this band, so its text wins).
 * Static, server-rendered, decoration only.
 */
export function IcicleDivider() {
  return (
    <div aria-hidden className="pointer-events-none relative z-10 -mb-[1.5%] -mt-[5.5%] w-full select-none">
      <Image src={icicles} alt="" sizes="100vw" className="h-auto w-full" />
    </div>
  );
}
