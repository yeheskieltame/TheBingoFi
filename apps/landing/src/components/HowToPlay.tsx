import Image from "next/image";
import type { Locale } from "@thebingofi/i18n/locale";

import cornerLeft from "@/assets/bottom-left.webp";
import cornerRight from "@/assets/bottom-right.webp";

import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";
import { BOARD_DIM, buildDemoScript, callsToWin, DEMO_SEED, LINES, markedAfter } from "@/lib/demoBoard";

/** SVG user units per cell; the board is `BOARD_DIM` of them square. */
const CELL = 56;
const BOARD = BOARD_DIM * CELL;
/** How far a marked cell's fill stops short of the grid, so the grid still reads. */
const INSET = 2;
/** The page's ground, printed back out of the marked cells (see `WonBoard`). */
const GROUND = "#DADADA";

/** Centre of the cell at flat index `i`, in user units. */
function centre(index: number): { x: number; y: number } {
  return { x: (index % BOARD_DIM) * CELL + CELL / 2, y: Math.floor(index / BOARD_DIM) * CELL + CELL / 2 };
}

/**
 * The finished board of the demo match — the same seeded script the rest of
 * the site reasons about (`src/lib/demoBoard.ts`), drawn at the moment it
 * reaches five lines. Pure geometry resolved on the server: no client
 * JavaScript, no animation, no state.
 *
 * Marked cells are solid black with their number knocked out in the page's own
 * grey, stopping `INSET` short of the grid so the 5×5 structure survives a run
 * of five filled cells. The five completed lines are struck through in that
 * same grey — the only colour that can be seen against such a run, which is
 * exactly what a completed line is.
 *
 * Decorative: the three steps beside it carry every word, so the board is
 * `aria-hidden` rather than described.
 */
function WonBoard() {
  const script = buildDemoScript(DEMO_SEED);
  const marked = markedAfter(script, callsToWin(script));
  const wonLines = LINES.filter((line) => line.every((index) => marked[index]));
  const rules = Array.from({ length: BOARD_DIM + 1 }, (_, index) => index * CELL);

  return (
    <svg
      viewBox={`0 0 ${BOARD} ${BOARD}`}
      aria-hidden
      className="h-auto w-full max-w-[420px] text-black"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Marked cells, stopping short of the grid so a run of five still
          reads as five cells rather than one black bar. */}
      {script.board.map((value, index) => {
        if (marked[index] !== true) return null;
        const { x, y } = centre(index);
        return (
          <rect
            key={value}
            x={x - CELL / 2 + INSET}
            y={y - CELL / 2 + INSET}
            width={CELL - INSET * 2}
            height={CELL - INSET * 2}
            fill="currentColor"
          />
        );
      })}

      <g stroke="currentColor" strokeOpacity={0.7} strokeWidth={1}>
        {rules.map((offset) => (
          <line key={`h${offset}`} x1={0} y1={offset} x2={BOARD} y2={offset} />
        ))}
        {rules.map((offset) => (
          <line key={`v${offset}`} x1={offset} y1={0} x2={offset} y2={BOARD} />
        ))}
      </g>

      {wonLines.map((line) => {
        // Struck from edge to edge, not centre to centre: half a cell past the
        // two end centres puts every strike on or just inside the board's own
        // boundary — the rows and columns land exactly on it, the diagonal a
        // little inside each corner, because `reach` is half a cell measured
        // along the line rather than half a cell per axis.
        const head = centre(line[0] ?? 0);
        const tail = centre(line[line.length - 1] ?? 0);
        const run = Math.hypot(tail.x - head.x, tail.y - head.y);
        const reach = { x: ((tail.x - head.x) / run) * (CELL / 2), y: ((tail.y - head.y) / run) * (CELL / 2) };
        return (
          <line
            key={line.join("-")}
            x1={head.x - reach.x}
            y1={head.y - reach.y}
            x2={tail.x + reach.x}
            y2={tail.y + reach.y}
            stroke={GROUND}
            strokeWidth={3}
          />
        );
      })}

      {/* Last, so the numbers survive the strike that crosses them: a marked
          cell's number is drawn with a black halo before its grey fill. */}
      <g fontSize={12} textAnchor="middle" dominantBaseline="central">
        {script.board.map((value, index) => {
          const { x, y } = centre(index);
          const isMarked = marked[index] === true;
          return (
            <text
              key={value}
              x={x}
              y={y}
              fill={isMarked ? GROUND : "currentColor"}
              stroke={isMarked ? "currentColor" : "none"}
              strokeWidth={isMarked ? 3 : 0}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {value}
            </text>
          );
        })}
      </g>
    </svg>
  );
}

/** One bento tile: a large figure at the top, its caption pinned to the foot. */
function Tile({ figure, title, body }: { figure: string; title: string; body?: string }) {
  return (
    <li className="flex min-h-[200px] flex-col justify-between gap-8 rounded-3xl bg-white p-6 md:p-7">
      <span className="font-mono text-4xl tracking-tight md:text-5xl">{figure}</span>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium md:text-base">{title}</h3>
        {body && <p className="text-[13px] font-light leading-[1.6] text-black/65">{body}</p>}
      </div>
    </li>
  );
}

export interface HowToPlayProps {
  readonly locale: Locale;
}

/**
 * The three-step draft → call → win loop as a bento: two tiles either side of
 * the board they produce, the fourth tile a room-size fact.
 *
 * These three ARE a sequence, so unlike the sections themselves they are
 * numbered — `01 / 02 / 03` as each tile's figure.
 */
export function HowToPlay({ locale }: HowToPlayProps) {
  const t = getDictionary(locale);

  return (
    <EditorialSection
      id="how-to-play"
      title={t.howToPlay.title}
      centered
      className="z-20 overflow-hidden !bg-transparent pt-16 md:pt-[68px]"
    >
      {/* Winter-night corner art, transparent PNGs that fade into the page's
          #DADADA: decoration behind the bento, never over it. Hidden below
          `md`, where the stacked cards would sit on top of it. */}
      <Image
        src={cornerLeft}
        alt=""
        aria-hidden
        sizes="26vw"
        className="pointer-events-none absolute bottom-0 left-0 hidden h-auto w-[26vw] max-w-[420px] select-none md:block"
      />
      <Image
        src={cornerRight}
        alt=""
        aria-hidden
        sizes="26vw"
        className="pointer-events-none absolute bottom-0 right-0 hidden h-auto w-[26vw] max-w-[420px] select-none md:block"
      />
      <p className="relative mx-auto -mt-4 max-w-2xl text-center text-sm font-light leading-[1.7] text-black/65 md:-mt-6 md:text-[15px]">
        {t.howToPlay.subtitle}
      </p>
      {/* Mobile: one column in reading order, board after the steps. From lg,
          the board is the centre column spanning both rows and the tiles flow
          down the columns: 01·02 on the left, 03·fact on the right. */}
      <ol className="relative z-10 mx-auto mt-12 grid max-w-6xl gap-4 md:grid-cols-2 lg:grid-cols-[1fr_1.35fr_1fr] lg:grid-flow-col lg:grid-rows-2">
        {t.howToPlay.steps.map((step, index) => (
          <Tile key={step.title} figure={`0${index + 1}`} title={step.title} body={step.body} />
        ))}
        <Tile figure="2–5" title={t.howToPlay.factLabel} />
        <li
          aria-hidden
          className="relative flex items-center justify-center overflow-hidden rounded-3xl bg-white p-8 pb-24 md:col-span-2 lg:col-span-1 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          <WonBoard />
          <div className="absolute inset-x-6 bottom-6 flex justify-center gap-2 rounded-2xl bg-[#DADADA]/70 p-3 backdrop-blur">
            {"BINGO".split("").map((letter) => (
              <span
                key={letter}
                className="grid size-9 place-items-center rounded-lg bg-black text-sm font-black text-white"
              >
                {letter}
              </span>
            ))}
          </div>
        </li>
      </ol>
    </EditorialSection>
  );
}
