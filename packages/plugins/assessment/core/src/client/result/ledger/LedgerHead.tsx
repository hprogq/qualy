import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { LiveMark, type LiveState } from '@qualy/ui/live-mark'
import { Portion } from '@qualy/ui/reveal'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Ticker } from '@qualy/ui/ticker'
import * as m from '#messages'
import type { Closed } from '../ResultLedger.tsx'
import type { LedgerModel } from '../ledger.ts'
import { inkAt } from './LedgerOutline.tsx'
import { ledgerStyles } from './styles.ts'
import { plain, two } from './words.ts'

// What an account comes to, before anything it came from.

const styles = stylex.create({
  head: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    columnGap: 40,
    rowGap: 14,
    paddingBottom: { default: 20, [breakpoints.phone]: 14 },
  },
  headMain: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 10 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 10 },
  title: {
    margin: 0,
    fontSize: 20,
    lineHeight: 1.3,
    fontWeight: 600,
    letterSpacing: '-0.02em',
  },
  totalLabel: { margin: 0, fontSize: 13, fontWeight: 500, color: tokens.mutedForeground },
  totalRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    fontVariantNumeric: 'tabular-nums',
  },
  total: {
    fontSize: { default: 40, [breakpoints.phone]: 36 },
    lineHeight: 1,
    fontWeight: 600,
    letterSpacing: '-0.035em',
  },
  outOf: { fontSize: 15, whiteSpace: 'nowrap', color: tokens.mutedForeground },
  note: {
    margin: 0,
    maxWidth: '56ch',
    fontSize: 13.5,
    lineHeight: 1.6,
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  shares: {
    display: 'flex',
    minWidth: { default: 420, [breakpoints.phone]: '100%' },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    gap: 9,
  },
  bar: {
    display: 'flex',
    height: 10,
    gap: 2,
    overflow: 'hidden',
    borderRadius: 9999,
    backgroundColor: tokens.surfaceMuted,
  },
  segment: { flexShrink: 0 },
  legend: { display: 'flex', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
  legendItem: {
    display: 'inline-flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    whiteSpace: 'nowrap',
  },
  // a long group name gives way to its figure rather than to the screen edge
  legendName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  swatch: { width: 8, height: 8, flexShrink: 0, borderRadius: 2 },
  legendValue: {
    flexShrink: 0,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** the page's first line: the total, what it is out of, and how it will move */
export function Head({
  model,
  heading,
  reader,
  closed,
  place,
  stream,
  polling,
}: {
  model: LedgerModel
  heading: ReactNode | undefined
  reader: 'owner' | 'staff'
  closed: Closed | null
  place: ReactNode
  stream: LiveState | null
  polling: boolean
}) {
  return (
    <header {...stylex.props(styles.head)}>
      <div {...stylex.props(styles.headMain)}>
        <div {...stylex.props(styles.titleRow)}>
          {heading === undefined ? (
            <p {...stylex.props(styles.totalLabel)}>{m.result_grandTotal()}</p>
          ) : (
            <h1 {...stylex.props(styles.title)}>{heading}</h1>
          )}
          {/* the account follows the round as it moves; a closed one no
              longer moves, which the note under the total says */}
          {stream !== null && (
            <LiveMark
              state={stream}
              data-testid="result-live"
              {...(stream === 'waiting'
                ? { hint: m.result_liveWaiting({ polling: polling ? 'yes' : 'no' }) }
                : {})}
            >
              {m.result_live({ state: stream })}
            </LiveMark>
          )}
        </div>
        <div {...stylex.props(styles.totalRow)}>
          {/* a figure that moves while it is read turns over digit by digit */}
          <span
            data-testid="result-total"
            data-total={two(model.totalCents)}
            {...stylex.props(styles.total, model.totalCents < 0 && ledgerStyles.negative)}
          >
            <Ticker value={two(model.totalCents)} />
          </span>
          {model.fullCents !== null && (
            <span
              data-testid="result-out-of"
              data-full={two(model.fullCents)}
              {...stylex.props(styles.outOf)}
            >
              {m.result_outOf({ full: plain(two(model.fullCents)) })}
            </span>
          )}
          {place}
        </div>
        <p
          data-testid="result-moving"
          data-pending={model.pending}
          data-drafts={model.drafts}
          data-trimmed={two(model.trimmedCents)}
          data-closed={closed ?? undefined}
          {...stylex.props(styles.note)}
        >
          {/* a closed account says why it stopped, not what a decision would do */}
          {closed === null
            ? m.result_headNote({
                pending: model.pending,
                drafts: model.drafts,
                trimmed: model.trimmedCents > 0 ? two(model.trimmedCents) : 'none',
              })
            : m.result_closedNote({
                kind: closed,
                reader,
                trimmed: model.trimmedCents > 0 ? two(model.trimmedCents) : 'none',
              })}
        </p>
      </div>
      {model.shares !== null && model.shares.length > 0 && (
        <div
          data-testid="result-shares"
          data-count={model.shares.length}
          {...stylex.props(styles.shares)}
        >
          <div {...stylex.props(styles.bar)}>
            {model.shares.map((share, index) => (
              <Portion
                key={share.id}
                share={share.pct}
                className={stylex.props(styles.segment, inkAt(index)).className}
              />
            ))}
          </div>
          <div {...stylex.props(styles.legend)}>
            {model.shares.map((share, index) => (
              <span key={share.id} {...stylex.props(styles.legendItem)}>
                <span aria-hidden {...stylex.props(styles.swatch, inkAt(index))} />
                <span title={share.name} {...stylex.props(styles.legendName)}>
                  {share.name}
                </span>
                <span {...stylex.props(styles.legendValue)}>{two(share.cents)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </header>
  )
}
