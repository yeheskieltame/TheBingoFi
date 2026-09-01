import React from "react";

import { Stamp } from "../components/Comic";
import { LogoMark, Wordmark } from "../components/Logo";
import { Reveal } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * TITLE (6.3 - 11.3s)
 *
 * The camera has just pulled back out of the logo, so this scene doesn't
 * need to visually introduce anything else - it just names what's already
 * been seen, then hands the stage over to gameplay.
 */
export const TitleScene: React.FC = () => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 30,
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 34 }}>
      <LogoMark size={128} />
      <Wordmark size={104} />
    </div>

    <Reveal delay={14}>
      <div
        style={{
          fontFamily: FONT.display,
          fontSize: 44,
          fontWeight: 700,
          color: alpha(C.ice, 0.9),
          letterSpacing: 0.5,
        }}
      >
        Web2 gameplay. Web3 ownership.
      </div>
    </Reveal>

    {/* Each stamp's tilt angle is deliberately different. Three stamps with
        identical tilt read as a row of tabs again; varied tilt reads as
        stickers slapped on one at a time. */}
    <Reveal delay={26} style={{ display: "flex", alignItems: "center", gap: 26, marginTop: 22 }}>
      <Stamp tilt={-1.8} size={24}>
        Free to play
      </Stamp>
      <Stamp tone={C.ice} tilt={1} size={24}>
        2 to 5 players
      </Stamp>
      {/* Written large right from the start, not hidden in an FAQ: this game
          isn't gambling, and that's the one claim that must be impossible to misread. */}
      <Stamp tone={C.amber} tilt={-1.2} size={24}>
        No betting, ever
      </Stamp>
    </Reveal>
  </div>
);
