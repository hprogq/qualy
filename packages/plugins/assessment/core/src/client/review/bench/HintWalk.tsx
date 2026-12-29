import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { Spinner } from '@qualy/ui/spinner'
import { Strip, type StripPiece } from '@qualy/ui/strip'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Doubt } from './doubts.ts'
import { Sparkle } from './HintMarks.tsx'
import type { Hints } from './hints.ts'
import * as m from '#messages'

// How many things somebody who looked at the material before would have the
// reviewer look at, and the way through them, one after the other.

const styles = stylex.create({
  walk: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    whiteSpace: 'nowrap',
  },
  name: { fontWeight: 500 },
  says: { color: tokens.surfaceMutedForeground, fontVariantNumeric: 'tabular-nums' },
  many: { marginInlineStart: 2, fontWeight: 600, color: tokens.warningForeground },
  keys: {
    display: 'flex',
    marginInlineStart: { default: 2, [breakpoints.phone]: 'auto' },
    marginInlineEnd: { default: -6, [breakpoints.phone]: -12 },
  },
  key: {
    width: { default: 26, [breakpoints.phone]: 40 },
    height: { default: 26, [breakpoints.phone]: 40 },
  },
  glyph: { width: 15, height: 15 },
  far: (pieces: number) => ({ width: pieces * 8, marginInlineStart: 4 }),
})

/** of more than this many pieces a strip is no longer read one by one */
const PIECES = 12

/** how far it has come, as pieces; null while nobody can say of how many */
const piecesOf = (progress: Hints['progress']): readonly StripPiece[] | null => {
  if (progress === null || progress.of === 0) return null
  const count = Math.min(progress.of, PIECES)
  const at = Math.min(count - 1, Math.floor((progress.done / progress.of) * count))
  return Array.from({ length: count }, (_, n) =>
    n === at ? { tone: 'ink', tall: true, busy: true } : { tone: n < at ? 'past' : 'ahead' },
  )
}

export function HintWalk({
  hints,
  doubts,
  at,
  onWalk,
  xstyle,
}: {
  hints: Hints
  doubts: readonly Doubt[]
  /** the one the reader is at */
  at: string | null
  onWalk: (by: 1 | -1) => void
  xstyle?: stylex.StyleXStyles
}) {
  const working = hints.state === 'working'
  const here = doubts.findIndex(({ key }) => key === at)
  const far = piecesOf(hints.progress)
  return (
    <div
      data-testid="bench-hints-head"
      data-state={hints.state}
      title={working ? (hints.progress?.says ?? m.bench_hintGoesOn()) : undefined}
      {...stylex.props(styles.walk, xstyle)}
    >
      <Sparkle />
      <span role="status">
        <span {...stylex.props(generated.ink, styles.name)}>
          {working ? m.bench_hintWorkingAt({ name: hints.name }) : hints.name}
        </span>{' '}
        {doubts.length > 0 ? (
          <span {...stylex.props(styles.many)}>
            {here < 0
              ? m.bench_hintMany({ count: doubts.length })
              : m.bench_hintAt({ at: here + 1, count: doubts.length })}
          </span>
        ) : (
          !working && (
            <span {...stylex.props(styles.says)}>
              {(hints.state === 'failed' ? m.bench_hintNothing : m.bench_hintAgrees)()}
            </span>
          )
        )}
      </span>
      {working &&
        (far === null ? <Spinner /> : <Strip pieces={far} xstyle={styles.far(far.length)} />)}
      {doubts.length > 0 && (
        <span {...stylex.props(styles.keys)}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.bench_hintPrevious()}
            title={m.bench_withKey({ name: m.bench_hintPrevious(), key: 'P' })}
            onClick={() => onWalk(-1)}
            className={stylex.props(styles.key).className}
          >
            <ChevronUpIcon aria-hidden {...stylex.props(styles.glyph)} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.bench_hintNext()}
            title={m.bench_withKey({ name: m.bench_hintNext(), key: 'N' })}
            onClick={() => onWalk(1)}
            className={stylex.props(styles.key).className}
          >
            <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
          </Button>
        </span>
      )}
    </div>
  )
}
