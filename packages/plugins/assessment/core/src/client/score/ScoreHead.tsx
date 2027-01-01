import * as stylex from '@stylexjs/stylex'
import { ChevronsDownUpIcon, ChevronsUpDownIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import { points } from '../claims/words.ts'
import { type BandPart, placeOf, type Statement } from './statement.ts'
import type { StatementFolds } from './folds.ts'
import { Until } from '../times/Until.tsx'
import * as m from '#messages'

// What the statement comes to, before any of its lines: the total, out of
// how much, what may still be added, and how the total divides among the top
// groups, each as wide as the most it can hold.

/** a piece and the gap after it, as in every strip of the product */
const STEP = '8px'
const GAP = '3px'

const styles = stylex.create({
  title: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 14 },
  name: {
    margin: 0,
    fontSize: 22,
    lineHeight: { default: '36px', [breakpoints.phone]: '30px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  tail: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    justifyContent: { default: 'flex-end', [breakpoints.phone]: 'space-between' },
    flexGrow: 1,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  // its words end where the amounts under it do
  all: { marginInlineEnd: { default: -10, [breakpoints.phone]: -12 }, color: tokens.foreground },
  // the total, and what it is made of beside it
  sum: {
    display: 'grid',
    gridTemplateColumns: { default: 'auto minmax(0, 1fr)', [breakpoints.phone]: 'minmax(0, 1fr)' },
    columnGap: 44,
    rowGap: 16,
    marginBlockStart: { default: 14, [breakpoints.phone]: 12 },
    fontVariantNumeric: 'tabular-nums',
  },
  label: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  figure: { display: 'flex', alignItems: 'baseline', columnGap: 7, whiteSpace: 'nowrap' },
  total: {
    fontSize: { default: 36, [breakpoints.phone]: 32 },
    lineHeight: '44px',
    fontWeight: 600,
    letterSpacing: '-0.025em',
  },
  of: { fontSize: 15, color: tokens.mutedForeground },
  note: {
    marginBlockStart: 10,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  // ---- the band ----
  band: { display: 'grid', columnGap: { default: 10, [breakpoints.phone]: 8 } },
  // a phone holds the names of four
  many: { display: { default: 'grid', [breakpoints.phone]: 'none' } },
  // the narrowest still has room for what it came to beside its limit
  columns: (wide: string, narrow: string) => ({
    gridTemplateColumns: { default: wide, [breakpoints.phone]: narrow },
  }),
  part: {
    display: 'block',
    minWidth: 0,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  words: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // Pieces of one size, whatever the group may hold: as many as go into its
  // room, and the share that is there told to the nearest of them.
  strip: {
    display: 'block',
    width: `calc(round(down, 100% + ${GAP}, ${STEP}) - ${GAP})`,
    height: 12,
    marginBlock: '4px 5px',
    backgroundColor: marks.ahead,
    maskImage: `linear-gradient(90deg, #000 calc(${STEP} - ${GAP}), transparent 0)`,
    maskSize: `${STEP} 100%`,
  },
  full: { display: 'block', height: '100%', backgroundColor: tokens.foreground },
  // neither some nor nearly all of it is rounded away
  share: (share: number) => ({
    width:
      share <= 0
        ? '0'
        : share >= 1
          ? '100%'
          : `clamp(${STEP}, round(nearest, ${String(share * 100)}%, ${STEP}), calc(100% - ${STEP} + ${GAP}))`,
  }),
  got: { fontWeight: 600, color: tokens.foreground },
  // a phone has no room for it in the narrower parts, and says it on the group's own line
  cap: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
})

export function ScoreHead({
  own,
  statement,
  all,
}: {
  own: OwnClaims
  statement: Statement
  /** opens or folds all there is to fold under it; null where the statement is not what is shown */
  all: StatementFolds['all']
}) {
  const when = useWhen()
  const note = noteOf(own, statement)
  return (
    <header>
      <div {...stylex.props(styles.title)}>
        <h1 {...stylex.props(styles.name)}>{m.result_tab()}</h1>
        {!own.closed && <Until batchId={own.batch.id} code="assessment.entry.appeal" />}
        <div {...stylex.props(styles.tail)}>
          {!own.closed && own.scoredAt > 0 && (
            <span data-testid="score-as-of">{m.score_asOf({ at: when.moment(own.scoredAt) })}</span>
          )}
          {all !== null && (
            <Button
              variant="ghost"
              size="sm"
              data-testid="statement-turn"
              onClick={all.turn}
              className={stylex.props(styles.all).className}
            >
              {all.opens ? <ChevronsUpDownIcon aria-hidden /> : <ChevronsDownUpIcon aria-hidden />}
              {(all.opens ? m.score_openAll : m.score_foldAll)()}
            </Button>
          )}
        </div>
      </div>
      <div {...stylex.props(styles.sum)}>
        <div>
          <div {...stylex.props(styles.label)}>{m.result_grandTotal()}</div>
          <div {...stylex.props(styles.figure)}>
            <span data-testid="score-total" {...stylex.props(styles.total)}>
              {points(statement.totalCents / 100)}
            </span>
            <span {...stylex.props(styles.of)}>
              {statement.fullCents === null
                ? m.mine_noLimit()
                : m.mine_outOf({ cap: points(statement.fullCents / 100) }).trim()}
            </span>
          </div>
        </div>
        {statement.band !== null && <Band parts={statement.band} />}
      </div>
      {note !== null && (
        <div data-testid="score-note" {...stylex.props(styles.note)}>
          {note}
        </div>
      )}
    </header>
  )
}

/** what may still change the total, or why nothing will */
const noteOf = (own: OwnClaims, { waiting, drafts }: Statement): string | null => {
  if (own.closed) return (own.offRoster ? m.score_offRoster : m.score_archived)()
  if (waiting > 0 && drafts > 0) return m.score_waitingAndDrafts({ count: waiting, drafts })
  if (waiting > 0) return m.score_waiting({ count: waiting })
  return drafts > 0 ? m.score_drafts({ count: drafts }) : null
}

const columnsOf = (parts: readonly BandPart[], least: number) =>
  parts.map(({ capCents }) => `minmax(${String(least)}px, ${String(capCents)}fr)`).join(' ')

function Band({ parts }: { parts: readonly BandPart[] }) {
  return (
    <div
      data-testid="score-band"
      {...stylex.props(
        styles.band,
        parts.length > 4 && styles.many,
        styles.columns(columnsOf(parts, 92), columnsOf(parts, 76)),
      )}
    >
      {parts.map((part) => (
        <button
          key={part.id}
          type="button"
          title={part.name}
          onClick={() =>
            document.getElementById(placeOf(part.id))?.scrollIntoView({ block: 'start' })
          }
          {...stylex.props(styles.part)}
        >
          <span {...stylex.props(styles.words)}>{part.name}</span>
          <span aria-hidden {...stylex.props(styles.strip)}>
            <span
              {...stylex.props(styles.full, styles.share(Math.max(0, part.cents) / part.capCents))}
            />
          </span>
          <span {...stylex.props(styles.words)}>
            <span {...stylex.props(styles.got)}>{points(part.cents / 100)}</span>
            <span {...stylex.props(styles.cap)}>
              {m.mine_outOf({ cap: points(part.capCents / 100) })}
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
