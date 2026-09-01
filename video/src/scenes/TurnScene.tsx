import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { BOARD_SIZE, Board, BingoLetters, DEMO_BOARD, cellCenter } from "../components/Board";
import { Cursor } from "../components/Cursor";
import { ChapterTag } from "../components/Comic";
import { Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * THE TURN (11.3 - 22.3s)
 *
 * The single most important part of the whole video. If the viewer only
 * remembers one thing, it has to be this: THE PLAYER CALLS THE NUMBERS
 * HERE. Not the server, not a random machine. That's the one rule change
 * that turns bingo from a draw into a game, and everything else (skills,
 * ranked, NFTs) stands on top of it.
 *
 * That's why the click is staged: the cursor is seen choosing, the camera
 * pushes in exactly as the button goes down, the cell bounces, then one
 * line completes and the B letter lights up. The cause and effect must be
 * impossible to misread.
 */

/** The board is mounted centered horizontally within the station. */
const BOARD_LEFT = 960 - BOARD_SIZE / 2;
const BOARD_TOP = 400;

/** The cell the player clicks: value 7, right in the middle, completes the third row. */
const PICK = 12;
/** The cell marked by the OPPONENT's call, proving a call hits every board. */
const OPPONENT_PICK = 2;

/*
 * Timing here is locked to the camera path (camera/path.ts), not
 * standalone: the click lands right as the camera finishes pushing in
 * (local 175), and the opponent's call waits until the camera pulls back
 * again (local 285) so the player panel on the right isn't cropped out
 * during the very beat that explains it.
 */
const CLICK = 178;
const OPPONENT_CALL = 296;

/**
 * Cells already marked before the click. Deliberately arranged so the third
 * row (index 10..14) is missing exactly ONE cell - the one that gets
 * clicked - so that a single click immediately completes a line and the B
 * letter lights up.
 */
const PRE_MARKED = [0, 6, 10, 11, 13, 14, 18, 21, 24];

const markedAt = new Map<number, number>([
  ...PRE_MARKED.map((i, n): [number, number] => [i, 46 + n * 3]),
  [PICK, CLICK + 2],
  [OPPONENT_PICK, OPPONENT_CALL],
]);

const pickCenter = cellCenter(PICK);

export const TurnScene: React.FC = () => {
  const frame = useCurrentFrame();
  const marked = frame >= CLICK + 2;

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", left: 78, top: 74 }}>
        <Reveal>
          <ChapterTag>01 / The turn</ChapterTag>
        </Reveal>
        <Reveal delay={8} style={{ marginTop: 18 }}>
          <Title size={78}>You call the numbers</Title>
        </Reveal>
      </div>

      {/* The B-I-N-G-O row: one letter per completed line, same as in a match. */}
      <Reveal
        delay={22}
        style={{ position: "absolute", left: 0, right: 0, top: 244, display: "flex", justifyContent: "center" }}
      >
        <BingoLetters litAt={[CLICK + 14]} size={76} />
      </Reveal>

      {/* Status pill, mirroring the turn banner on the web. */}
      <StatusPill />

      <Reveal delay={34} style={{ position: "absolute", left: BOARD_LEFT, top: BOARD_TOP }}>
        <Board numbers={DEMO_BOARD} markedAt={markedAt} hovered={marked ? null : PICK} />

        {/* The newly called number floats out of the clicked cell.
            This is the cause-and-effect link: this cell -> this call. */}
        <CalledChip value={7} at={CLICK + 4} x={pickCenter.x} y={pickCenter.y} />
      </Reveal>

      {/* The cursor briefly visits another cell before choosing. That momentary
          hesitation is what sells "this is a decision": a cursor gliding
          straight to one cell looks like a predetermined animation, not a choice. */}
      <Cursor
        stops={[
          { f: 110, x: BOARD_LEFT + BOARD_SIZE + 150, y: BOARD_TOP + BOARD_SIZE - 40 },
          { f: 146, x: BOARD_LEFT + cellCenter(23).x, y: BOARD_TOP + cellCenter(23).y },
          { f: CLICK - 2, x: BOARD_LEFT + pickCenter.x, y: BOARD_TOP + pickCenter.y },
          { f: CLICK + 48, x: BOARD_LEFT + pickCenter.x, y: BOARD_TOP + pickCenter.y },
          { f: CLICK + 98, x: BOARD_LEFT + BOARD_SIZE + 220, y: BOARD_TOP + BOARD_SIZE + 60 },
        ]}
        clickAt={[CLICK]}
        hideAfter={CLICK + 102}
      />

      {/* Opponent row. Appears later so it doesn't pull the eye away during the click. */}
      <OpponentRow />
    </div>
  );
};

/** Status pill above the board: your turn -> opponent calling. */
const StatusPill: React.FC = () => {
  const frame = useCurrentFrame();
  const yours = frame < CLICK + 20;
  const t = interpolate(frame, [30, 44], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 344,
        display: "flex",
        justifyContent: "center",
        opacity: t,
      }}
    >
      <span
        style={{
          padding: "10px 30px",
          borderRadius: 999,
          fontFamily: FONT.display,
          fontSize: 26,
          fontWeight: 800,
          color: yours ? C.glacierInk : C.frost,
          background: yours ? C.frost : alpha(C.frost, 0.1),
          border: `1.5px solid ${yours ? C.frost : alpha(C.frost, 0.2)}`,
        }}
      >
        {yours ? "Your turn, pick a number" : "Bot Lv7 is calling"}
      </span>
    </div>
  );
};

/** The called number, floating up from the clicked cell then fading out. */
const CalledChip: React.FC<{
  readonly value: number;
  readonly at: number;
  readonly x: number;
  readonly y: number;
}> = ({ value, at, x, y }) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [at, at + 46], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (frame < at || t >= 1) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        transform: `translate(-50%, -50%) translateY(${interpolate(t, [0, 1], [0, -130])}px) scale(${interpolate(t, [0, 0.25, 1], [0.6, 1.15, 1])})`,
        opacity: interpolate(t, [0, 0.2, 0.75, 1], [0, 1, 1, 0]),
        padding: "8px 22px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        fontFamily: FONT.display,
        fontSize: 30,
        fontWeight: 800,
        color: C.glacierInk,
        background: C.frost,
        boxShadow: `0 16px 40px ${alpha(C.frost, 0.3)}`,
      }}
    >
      called {value}
    </div>
  );
};

/**
 * Two player rows below the board. Their one job: showing that a call HITS
 * EVERYONE - the opponent also advances from the same call.
 */
const OpponentRow: React.FC = () => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [OPPONENT_CALL - 30, OPPONENT_CALL - 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (t <= 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        right: 96,
        top: 470,
        width: 400,
        opacity: t,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div
        style={{
          fontFamily: FONT.display,
          fontSize: 20,
          fontWeight: 700,
          letterSpacing: 3,
          textTransform: "uppercase",
          color: alpha(C.ice, 0.5),
        }}
      >
        Every call marks every board
      </div>
      {[
        { name: "You", lines: 1 },
        { name: "Bot Lv7", lines: 0 },
      ].map((p) => (
        <div
          key={p.name}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 22px",
            borderRadius: 16,
            background: alpha(C.frost, 0.06),
            border: `1.5px solid ${alpha(C.frost, 0.1)}`,
            fontFamily: FONT.display,
            fontSize: 26,
            fontWeight: 700,
            color: C.frost,
          }}
        >
          <span>{p.name}</span>
          <BingoLetters litAt={p.lines > 0 ? [CLICK + 14] : []} size={30} />
        </div>
      ))}
    </div>
  );
};
