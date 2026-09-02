/**
 * Mask cleanup for `frameBank.ts`'s `keyStudioFloor` (Phase 7b revision 6), as
 * a pure function: no canvas, no `ImageData`, just the boolean candidate grid
 * a colour/flatness key already produced.
 *
 * The colour key alone is not sound: it looks at each pixel in isolation, so
 * a bright, flat, desaturated patch of fabric or feather INSIDE the figure's
 * own silhouette can pass every one of its gates exactly as the real studio
 * floor does, and gets keyed out as a hole in the middle of the subject. The
 * fix is a fact about the footage, not a tighter threshold: the studio floor
 * always touches the frame's own TOP edge or a SIDE, and the figure never
 * grows large enough to fully enclose it there. So a key candidate that
 * cannot be reached from the top/left/right border by walking only through
 * OTHER candidates is not floor — it is, by construction, exactly the false
 * positive above — and `keepBorderConnected` removes it from the mask
 * rather than leaving it to be keyed.
 *
 * The BOTTOM edge is deliberately excluded from the seed set (revision 7):
 * the figure in this footage always exits the frame through the bottom, so
 * fabric there can accidentally pass the colour/flatness gates too, and a
 * bottom seed would pull those pixels into the "floor" region and cut
 * ragged bites out of the hem. The bottom's own two corners still seed —
 * they belong to the left/right columns, which run the full height — so a
 * wide shot where the visible floor reaches both bottom corners still keys
 * correctly; only the bottom edge's interior is excluded.
 */

/**
 * The flood fill's visited/result buffer — one per module, resized only when
 * a frame's `width × height` actually changes, and reused across every frame
 * the bank builds instead of allocating a fresh grid each time.
 */
let reachable: Uint8Array | null = null;

/**
 * Keep only the candidates in `mask` (1 = key candidate, 0 = not) that are
 * 4-connected to the grid's TOP row or its LEFT/RIGHT columns through other
 * candidates — an iterative scanline flood fill seeded from those three
 * sides only, never the bottom row's interior (this function's own doc
 * comment above has why), with no recursion (a single connected region can
 * cover a million-pixel frame, far past what the call stack survives).
 * Returns a same-size `Uint8Array` with only the reached candidates still
 * marked 1; every other candidate — an interior island the fill never
 * reached, which now includes one touching only the bottom edge — comes
 * back 0, restored to "not key" exactly like a pixel that never passed the
 * colour gates at all.
 *
 * 4-connectivity only: a candidate touching the reached region solely at a
 * corner (diagonal, not up/down/left/right) is NOT pulled in. The scanline
 * fill gets this for free — each horizontal run only seeds the row above and
 * below within its own exact `[left, right]` column span, never one column
 * wider, so a diagonal neighbour just outside that span is never visited.
 *
 * `mask` itself is read-only. The returned buffer is the module's own reused
 * one — valid only until the next call, exactly like `getImageData`'s own
 * buffer is only valid until the next `putImageData` — so callers must
 * finish reading it before keying another frame.
 */
export function keepBorderConnected(mask: Uint8Array, width: number, height: number): Uint8Array {
  const size = width * height;
  if (reachable === null || reachable.length !== size) {
    reachable = new Uint8Array(size);
  } else {
    reachable.fill(0);
  }
  const result = reachable;
  if (size === 0) return result;

  const index = (x: number, y: number): number => y * width + x;

  // Every pixel that is both a candidate and awaiting a first visit becomes a
  // fill seed. The stack holds flat indices, not `[x, y]` pairs, so pushing
  // one is a single write instead of an allocation.
  const stack: number[] = [];
  const seed = (x: number, y: number): void => {
    const i = index(x, y);
    if (mask[i] === 1 && result[i] === 0) stack.push(i);
  };
  // Top row, plus the full left/right columns — NOT the bottom row's
  // interior. The two bottom corners still seed here: they are the last
  // element of the left/right column loop below, not of a separate bottom
  // pass, so a wide shot where the floor visibly reaches both bottom
  // corners keys exactly as before; only a candidate whose sole connection
  // to the edge runs along the bottom's interior is left unseeded.
  for (let x = 0; x < width; x++) {
    seed(x, 0);
  }
  for (let y = 0; y < height; y++) {
    seed(0, y);
    if (width > 1) seed(width - 1, y);
  }

  // Seeds a run in `row` that overlaps columns `[left, right]`: once, at the
  // first unvisited candidate column in range, not once per pixel — the run
  // itself gets filled when its own seed is popped off the stack.
  const seedRow = (left: number, right: number, row: number): void => {
    let x = left;
    while (x <= right) {
      const i = index(x, row);
      if (mask[i] === 1 && result[i] === 0) {
        stack.push(i);
        while (x <= right && mask[index(x, row)] === 1) x++;
      } else {
        x++;
      }
    }
  };

  while (stack.length > 0) {
    const i = stack.pop()!;
    if (result[i] === 1) continue; // an earlier run already covered this pixel.
    const y = Math.floor(i / width);
    const x0 = i - y * width;

    // Grow the run left and right from the seed, through unvisited candidates only.
    let left = x0;
    while (left > 0 && mask[index(left - 1, y)] === 1 && result[index(left - 1, y)] === 0) left--;
    let right = x0;
    while (right < width - 1 && mask[index(right + 1, y)] === 1 && result[index(right + 1, y)] === 0) right++;

    for (let x = left; x <= right; x++) result[index(x, y)] = 1;

    if (y > 0) seedRow(left, right, y - 1);
    if (y < height - 1) seedRow(left, right, y + 1);
  }

  return result;
}
