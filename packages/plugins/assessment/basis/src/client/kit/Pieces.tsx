import * as stylex from '@stylexjs/stylex'
import { Strip, type StripPiece } from '@qualy/ui/strip'

const PIECES_MOST = 12
const WIDE = 4
const APART = 3

const styles = stylex.create({
  way: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  strip: (pieces: number) => ({ width: pieces * (WIDE + APART) - APART, flexShrink: 0 }),
  words: { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
})

/** as many pieces as there are parts, or as many as are told apart at a glance */
const piecesOf = (done: number, of: number): readonly StripPiece[] => {
  const many = Math.min(PIECES_MOST, Math.max(1, of))
  const full = Math.min(many, Math.floor((done / Math.max(1, of)) * many))
  return Array.from({ length: many }, (_, at) =>
    at < full
      ? { tone: 'past' }
      : at === full
        ? { tone: 'ink', tall: true, busy: true }
        : { tone: 'ahead' },
  )
}

/** how far something has got, in pieces, and the same in words */
export function Pieces({
  done,
  of,
  words,
}: {
  readonly done: number
  readonly of: number
  readonly words: string
}) {
  const pieces = piecesOf(done, of)
  return (
    <span
      role="progressbar"
      aria-label={words}
      aria-valuemin={0}
      aria-valuemax={of}
      aria-valuenow={Math.min(done, of)}
      {...stylex.props(styles.way)}
    >
      <Strip pieces={pieces} xstyle={styles.strip(pieces.length)} />
      <span {...stylex.props(styles.words)}>{words}</span>
    </span>
  )
}
