import type { Locale } from "@thebingofi/i18n/locale";

import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";
import { BOARD_DIM, buildDemoScript, callsToWin, DEMO_SEED, LINES, markedAfter } from "@/lib/demoBoard";

/** SVG user units per cell; the board is `BOARD_DIM` of them square. */
const CELL = 56;
const BOARD = BOARD_DIM * CELL;
/** How far a marked cell's fill stops short of the grid, so the grid still reads. */
const INSET = 2;
/** The page's ground, printed back out of the marked cells (see `WonBoard`). */
const GROUND = "#050a14";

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
      className="h-auto w-full max-w-[420px] text-[#e9e4d6]"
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

export interface HowToPlayProps {
  readonly locale: Locale;
}

/**
 * The three-step draft → call → win loop, beside the board it produces.
 *
 * These three ARE a sequence, so unlike the sections themselves they are
 * numbered — `01 / 02 / 03` in the same tracked micro-type the section
 * eyebrows use.
 */
export function HowToPlay({ locale }: HowToPlayProps) {
  const t = getDictionary(locale);

  return (
    <EditorialSection id="how-to-play" label={t.nav.howToPlay} title={t.howToPlay.title}>
      <div className="grid gap-12 lg:grid-cols-[1fr_minmax(280px,420px)]">
        <ol className="flex flex-col gap-10">
          {t.howToPlay.steps.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-3">
              <span className="microlabel text-[11px] tracking-[0.25em] text-white/60">{`0${index + 1}`}</span>
              <h3 className="text-lg font-medium md:text-xl">{step.title}</h3>
              <p className="max-w-md text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="lg:self-center">
          <WonBoard />
        </div>
      </div>
    </EditorialSection>
  );
}
