import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { BenchRun } from './Bench.tsx'
import type { Decided } from './decided.ts'
import { RunStrip } from './RunStrip.tsx'
import * as m from '#messages'

// The bar over a claim in the hand: the way out, how far the run has got, and
// the ways through it.

const styles = stylex.create({
  bar: {
    display: 'flex',
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    paddingInlineStart: 6,
    paddingInlineEnd: 4,
  },
  strip: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    paddingInline: 6,
  },
  place: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
})

export function HandHead({
  run,
  handled,
  onBack,
  onMove,
}: {
  run: BenchRun | null
  handled: readonly Decided[]
  onBack: () => void
  onMove: (step: 1 | -1) => void
}) {
  return (
    <header {...stylex.props(styles.bar)}>
      <Button
        variant="ghost"
        size="icon-lg"
        data-testid="bench-back"
        aria-label={m.bench_backTo({ page: m.review_tab() })}
        onClick={onBack}
      >
        <ArrowLeftIcon aria-hidden />
      </Button>
      <div {...stylex.props(styles.strip)}>
        {run !== null && (
          <RunStrip handled={handled} at={run.at} total={run.total} room={40} fill />
        )}
      </div>
      {run !== null && (
        <>
          <span
            data-testid="bench-place"
            aria-label={m.bench_place({ at: run.at + 1, total: run.total })}
            role="img"
            {...stylex.props(styles.place)}
          >
            {m.bench_placeShort({ at: run.at + 1, total: run.total })}
          </span>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={m.bench_previous()}
            disabled={!run.before}
            onClick={() => onMove(-1)}
          >
            <ChevronUpIcon aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={m.bench_next()}
            disabled={!run.after}
            onClick={() => onMove(1)}
          >
            <ChevronDownIcon aria-hidden />
          </Button>
        </>
      )}
    </header>
  )
}
