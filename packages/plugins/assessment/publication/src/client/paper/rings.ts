// The rings of a publication, as paths of an svg: everybody of a unit with
// one of them slid out, the points somebody got out of all there are, a small
// one beside each level. Worked out here, away from the drawing.

export const FULL = 2 * Math.PI

/** the box the large rings are drawn in, and where the band of the ring runs */
export const BOX = 252
const MIDDLE = BOX / 2
const INNER = 80
const OUTER = 110

const spot = (x: number, y: number, radius: number, angle: number) =>
  `${(x + radius * Math.sin(angle)).toFixed(2)} ${(y - radius * Math.cos(angle)).toFixed(2)}`

/** a piece of a ring from one angle to another, slid out of it by so much */
export const pieceOf = (
  middle: number,
  inner: number,
  outer: number,
  from: number,
  to: number,
  out = 0,
): string => {
  const half = (from + to) / 2
  const x = middle + out * Math.sin(half)
  const y = middle - out * Math.cos(half)
  const large = to - from > Math.PI ? 1 : 0
  return [
    `M${spot(x, y, outer, from)}`,
    `A${String(outer)} ${String(outer)} 0 ${String(large)} 1 ${spot(x, y, outer, to)}`,
    `L${spot(x, y, inner, to)}`,
    `A${String(inner)} ${String(inner)} 0 ${String(large)} 0 ${spot(x, y, inner, from)}Z`,
  ].join('')
}

/** up to this many people each has a piece of the ring to themselves */
const EACH = 120
const MOST = 90

export interface PlacePiece {
  readonly path: string
  readonly part: 'own' | 'ahead' | 'behind'
}

export interface PlaceRingShape {
  readonly pieces: readonly PlacePiece[]
  /** every piece is one person, in the order of their places */
  readonly each: boolean
}

/**
 * Everybody of a unit, those ahead lighter, and the one it is about slid out.
 * Several people may have one place: `at` says which of the pieces is theirs,
 * where that is known.
 */
export const placeRing = (place: number, of: number, at = place - 1): PlaceRingShape => {
  const each = of <= EACH
  const many = each ? of : MOST
  const step = FULL / many
  const gap = many === 1 ? 0 : Math.min(step * 0.3, 0.034)
  const own = Math.min(many - 1, Math.floor((at / of) * many))
  return {
    each,
    pieces: Array.from({ length: many }, (_, at) => {
      const half = (at + 0.5) * step
      const wide = (at === own ? Math.max(step - gap, 0.1) : step - gap) / 2
      // a whole turn of one piece is two halves to an arc
      const reach = Math.min(wide, Math.PI - 0.001)
      return {
        path: pieceOf(
          MIDDLE,
          INNER,
          OUTER,
          half - reach,
          half + reach,
          at === own && many > 1 ? 11 : 0,
        ),
        part: at === own ? 'own' : at < own ? 'ahead' : 'behind',
      }
    }),
  }
}

export interface ScorePiece {
  readonly path: string
  readonly part: 'got' | 'partly' | 'left'
}

/**
 * What somebody came to out of all there is, a few pieces for each group by
 * how much it can hold. Without full marks there is nothing it is out of, and
 * the ring is divided by what each group brought.
 */
export const scoreRing = (
  groups: readonly { readonly cents: number; readonly capCents: number | null }[],
): readonly ScorePiece[] => {
  const capped = groups.length > 0 && groups.every(({ capCents }) => (capCents ?? 0) > 0)
  const parts = (
    capped
      ? groups.map(({ cents, capCents }) => ({ room: capCents!, got: Math.max(0, cents) }))
      : groups.map(({ cents }) => ({ room: Math.max(0, cents), got: Math.max(0, cents) }))
  ).filter(({ room }) => room > 0)
  const whole = parts.reduce((sum, { room }) => sum + room, 0)
  if (whole === 0)
    return [{ path: pieceOf(MIDDLE, INNER, OUTER, 0.001, FULL - 0.001), part: 'left' }]
  const counts = parts.map(({ room }) => Math.max(3, Math.round((room / whole) * 96)))
  const space = parts.length === 1 ? 0 : 1.7
  const unit = FULL / (counts.reduce((sum, many) => sum + many, 0) + space * parts.length)
  let at = space / 2
  return parts.flatMap(({ room, got }, part) => {
    const many = counts[part]!
    const done = Math.min(1, got / room) * many
    const pieces = Array.from({ length: many }, (_, step): ScorePiece => {
      const from = (at + step) * unit
      return {
        path: pieceOf(MIDDLE, INNER, OUTER, from + unit * 0.15, from + unit * 0.85),
        part: step + 1 <= done + 1e-9 ? 'got' : step < done ? 'partly' : 'left',
      }
    })
    at += many + space
    return pieces
  })
}

/** the ring of nothing yet, in as many pieces */
export const blankRing = (many = 24): readonly string[] =>
  Array.from({ length: many }, (_, at) =>
    pieceOf(MIDDLE, INNER, OUTER, (at * FULL) / many + 0.05, ((at + 1) * FULL) / many - 0.05),
  )

/** the small ring beside a level: how many are ahead, how many behind, and where one stands */
export const levelRing = (place: number, of: number) => {
  const half = 0.24
  const wanted = ((place - 0.5) / of) * FULL
  const from = Math.max(half + 0.1, Math.min(FULL - half - 0.1, wanted)) - half
  const to = from + 2 * half
  return {
    ahead: place > 1 && from > 0.2 ? pieceOf(17, 8, 13.5, 0.06, from - 0.1) : null,
    behind: place < of && to < FULL - 0.2 ? pieceOf(17, 8, 13.5, to + 0.1, FULL - 0.06) : null,
    own: pieceOf(17, 8, 13.5, from, to, 2.4),
  }
}

/** among the first so many in a hundred, never better than it is */
export const topShare = (place: number, of: number): string =>
  (Math.ceil((place / of) * 1000 - 1e-9) / 10).toFixed(1)
