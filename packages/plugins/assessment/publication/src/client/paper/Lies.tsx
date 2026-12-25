import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// How a result lies among the others, or how much of what can be had somebody
// has: 56 upright pieces either way, so the two read as one column.

const styles = stylex.create({
  strip: { display: 'flex', height: 24, alignItems: 'center', gap: 1 },
  low: { height: 18 },
  piece: { height: 13, flexGrow: 1, flexBasis: '0%', borderRadius: 1 },
  pieceLow: { height: 10 },
  own: { height: 22, backgroundColor: tokens.foreground },
  ownLow: { height: 18 },
  ink: (share: number) => ({
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} ${String(share)}%, transparent)`,
  }),
})

const PIECES = 56
const EMPTY = 7

/** a piece with people in it, darker the more of them there are */
const inkOf = (many: number, most: number) =>
  many === 0 ? EMPTY : Math.round(14 + 36 * Math.sqrt(many / most))

export function Lies({
  bins,
  at,
  low = false,
}: {
  /** how many came to each piece of the range; null while that is not known */
  bins: readonly number[] | null
  /** the piece the reader is in */
  at?: number | undefined
  low?: boolean
}) {
  const pieces = bins ?? Array.from({ length: PIECES }, () => 0)
  const most = Math.max(...pieces, 1)
  return (
    <div aria-hidden data-slot="lies" {...stylex.props(styles.strip, low && styles.low)}>
      {pieces.map((many, piece) => (
        <span
          key={piece}
          {...stylex.props(
            styles.piece,
            low && styles.pieceLow,
            piece === at
              ? [styles.own, low && styles.ownLow]
              : styles.ink(bins === null ? EMPTY : inkOf(many, most)),
          )}
        />
      ))}
    </div>
  )
}

/** as many of the pieces as the share comes to; the one it ends in half as dark */
export function Reached({
  share,
  strong = false,
  low = false,
}: {
  /** from 0 to 1; null where there is no most to reach */
  share: number | null
  strong?: boolean
  low?: boolean
}) {
  if (share === null) return null
  const [full, part] = strong ? [100, 52] : [52, 26]
  return (
    <div aria-hidden data-slot="reached" {...stylex.props(styles.strip, low && styles.low)}>
      {Array.from({ length: PIECES }, (_, piece) => (
        <span
          key={piece}
          {...stylex.props(
            styles.piece,
            low && styles.pieceLow,
            styles.ink(
              piece + 1 <= share * PIECES + 1e-9 ? full : piece < share * PIECES ? part : 11,
            ),
          )}
        />
      ))}
    </div>
  )
}
