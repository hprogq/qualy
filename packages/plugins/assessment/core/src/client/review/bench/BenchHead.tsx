import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, ChevronDownIcon, ChevronUpIcon, KeyboardIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { bench } from './widths.stylex.ts'
import type { BenchRun, BenchSide } from './Bench.tsx'
import type { Decided } from './decided.ts'
import { KeysList } from './KeysList.tsx'
import { RunStrip } from './RunStrip.tsx'
import * as m from '#messages'

// The one bar over a claim: the way out, which question it is on and at which
// step, how long it has waited, how far the run has got, and the ways through
// it.

const styles = stylex.create({
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 64,
    flexShrink: 0,
    alignItems: 'center',
    gap: 15,
    paddingInlineStart: 22,
    paddingInlineEnd: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.background,
  },
  back: {
    height: 34,
    flexShrink: 0,
    marginInlineStart: -8,
    gap: 8,
    paddingInlineStart: 8,
    paddingInlineEnd: 10,
    fontWeight: 500,
  },
  rule: {
    width: 1,
    height: 22,
    flexShrink: 0,
    backgroundColor: tokens.border,
  },
  // the ring takes a thing or two with it as the claim before it leaves
  claim: { display: 'flex', minWidth: 0, flexGrow: 1, alignItems: 'center', gap: 15 },
  waits: { marginInlineStart: 'auto' },
  run: { display: 'flex', flexShrink: 0, width: { default: 150, [bench.narrow]: 90 } },
  place: {
    height: 34,
    flexShrink: 0,
    gap: 6,
    paddingInline: 9,
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
  },
  side: {
    display: { default: 'none', [bench.narrow]: 'inline-flex' },
    height: 34,
    flexShrink: 0,
    fontWeight: 400,
  },
  ways: { display: 'flex', flexShrink: 0, gap: 2, marginInlineStart: -8 },
  queue: { gap: 0, padding: 0, fontSize: 14 },
  keys: { gap: 0, paddingBlock: 14, paddingInline: 18, overflowY: 'auto' },
})

export function BenchHead({
  claim,
  waits,
  run,
  handled,
  side,
  listed,
  queue,
  onListed,
  onBack,
  onMove,
}: {
  /** which question it is on, and at which step it stands */
  claim: ReactNode
  /** and how long it has waited there */
  waits: ReactNode
  /** where it stands in the run; null for one opened from elsewhere */
  run: BenchRun | null
  handled: readonly Decided[]
  /** the key that brings the column of rules back where there is no room for it */
  side: BenchSide | undefined
  /** which of its two lists hangs open */
  listed: 'queue' | 'keys' | null
  /** the claims of the run */
  queue: ReactNode
  onListed: (listed: 'queue' | 'keys' | null) => void
  onBack: () => void
  onMove: (step: 1 | -1) => void
}) {
  return (
    <header {...stylex.props(styles.bar)}>
      <Button
        variant="ghost"
        data-testid="bench-back"
        onClick={onBack}
        className={stylex.props(styles.back).className}
      >
        <ArrowLeftIcon aria-hidden />
        {m.review_tab()}
      </Button>
      <span aria-hidden {...stylex.props(styles.rule)} />
      <div data-arrives="" {...stylex.props(styles.claim)}>
        {claim}
        <div {...stylex.props(styles.waits)}>{waits}</div>
      </div>
      {run !== null && (
        <>
          <span aria-hidden {...stylex.props(styles.rule)} />
          <span {...stylex.props(styles.run)}>
            <RunStrip handled={handled} at={run.at} total={run.total} room={20} fill />
          </span>
          <Popover
            open={listed === 'queue'}
            onOpenChange={(open) => onListed(open ? 'queue' : null)}
          >
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                aria-label={m.bench_place({ at: run.at + 1, total: run.total })}
                data-testid="bench-place"
                className={stylex.props(styles.place).className}
              >
                {m.bench_placeShort({ at: run.at + 1, total: run.total })}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              width={420}
              fitViewport
              aria-label={m.bench_queue()}
              xstyle={styles.queue}
            >
              {queue}
            </PopoverContent>
          </Popover>
        </>
      )}
      {side !== undefined && (
        <Button
          variant="outline"
          aria-expanded={side.open}
          onClick={side.turn}
          className={stylex.props(styles.side).className}
        >
          {side.name}
        </Button>
      )}
      <span {...stylex.props(styles.ways)}>
        {run !== null && (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.bench_previous()}
              title={m.bench_withKey({ name: m.bench_previous(), key: 'K' })}
              disabled={!run.before}
              onClick={() => onMove(-1)}
            >
              <ChevronUpIcon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.bench_next()}
              title={m.bench_withKey({ name: m.bench_next(), key: 'J' })}
              disabled={!run.after}
              onClick={() => onMove(1)}
            >
              <ChevronDownIcon aria-hidden />
            </Button>
          </>
        )}
        <Popover open={listed === 'keys'} onOpenChange={(open) => onListed(open ? 'keys' : null)}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.review_keysTitle()}
              title={m.bench_withKey({ name: m.review_keysTitle(), key: '?' })}
            >
              <KeyboardIcon aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            width={336}
            fitViewport
            aria-label={m.review_keysTitle()}
            xstyle={styles.keys}
          >
            <KeysList />
          </PopoverContent>
        </Popover>
      </span>
    </header>
  )
}
