import type { HintSpot } from './hints.ts'

// Where there is no room for a whole paper: the part of it a hint speaks of,
// as large as it can be read and with a little around it. All of it is said
// in lengths of the stylesheet, by the room the window has (`cqw`), so
// nothing has to be measured, and nothing moves as it is turned or widened.

export type Place = NonNullable<HintSpot['place']>

/** how much of the window the places take at most, across it and down */
const ACROSS = 0.9
const DOWN = 0.72
/** a picture is drawn no larger than this many points to one of its own */
const LARGEST = 1.5
/** what is taller than the window begins this far under its edge */
const EDGE = 12
/** about as wide as a window is, for what has to be decided before it is known */
const ABOUT = 370

const extent = (places: readonly Place[]) => {
  const side = (at: 0 | 1 | 2 | 3, of: (...all: number[]) => number) =>
    of(...places.map((place) => place[at])) / 1000
  return {
    l: side(0, Math.min),
    t: side(1, Math.min),
    r: side(2, Math.max),
    b: side(3, Math.max),
  }
}

/** the first of the places, and those of the others that are in sight together with it */
const together = (places: readonly Place[], ratio: number, tall: number): readonly Place[] => {
  const [first, ...others] = places
  let shown: readonly Place[] = [first!]
  for (const place of others) {
    const { t, b } = extent([...shown, place])
    if ((b - t) * ratio * ABOUT <= tall) shown = [...shown, place]
  }
  return shown
}

/** how wide the picture is drawn behind its window, and where in it it begins */
export const cropOf = (
  places: readonly [Place, ...Place[]],
  { width, height }: { width: number; height: number },
  {
    tall,
    line,
  }: {
    /** how tall the window is */
    tall: number
    /** about how tall a line of what is written stands in it */
    line: number
  },
): { readonly paper: string; readonly left: string; readonly top: string } => {
  const ratio = height / width
  const shown = together(places, ratio, tall)
  const { l, t, r, b } = extent(shown)
  // everything as a part of how wide the picture is
  const wide = Math.max(r - l, 0.01)
  const high = Math.max((b - t) * ratio, 0.001)
  const lines = shown
    .map(([, top, , end]) => ((end - top) / 1000) * ratio)
    .toSorted((a, z) => a - z)
  const one = Math.max(lines[Math.floor(lines.length / 2)]!, 0.001)
  const px = (length: number) => `${length.toFixed(2)}px`
  const back = (part: number) => `var(--paper) * ${(-part).toFixed(5)}`
  return {
    paper: `max(100cqw, min(${((100 * ACROSS) / wide).toFixed(2)}cqw, ${px((tall * DOWN) / high)}, ${px(line / one)}, ${px(width * LARGEST)}))`,
    // in the middle of it, and never past an edge of the picture
    left: `min(0px, max(100cqw - var(--paper), 50cqw + ${back((l + r) / 2)}))`,
    top: `min(0px, max(${px(tall)} + ${back(ratio)}, ${px(tall / 2)} + ${back(((t + b) / 2) * ratio)}, ${px(EDGE)} + ${back(t * ratio)}))`,
  }
}
