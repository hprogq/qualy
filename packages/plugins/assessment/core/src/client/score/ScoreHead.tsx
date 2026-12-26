import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import { points } from '../claims/words.ts'
import { type BandPart, placeOf, type Statement } from './statement.ts'
import * as m from '#messages'

// What the statement comes to, before any of its lines: the total, out of
// how much, what may still be added, and how the total divides among the top
// groups, each as wide as the most it can hold.

const styles = stylex.create({
  title: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12 },
  name: {
    margin: 0,
    fontSize: 22,
    lineHeight: { default: '32px', [breakpoints.phone]: '30px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  asOf: { marginInlineStart: 'auto', fontSize: 13, color: tokens.mutedForeground },
  sum: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
    rowGap: 4,
    marginBlockStart: { default: 20, [breakpoints.phone]: 12 },
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: tokens.mutedForeground },
  total: { fontSize: 28, lineHeight: '36px', fontWeight: 600, letterSpacing: '-0.02em' },
  note: {
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  // ---- the band ----
  band: {
    display: 'grid',
    columnGap: { default: 5, [breakpoints.phone]: 4 },
    marginBlockStart: { default: 14, [breakpoints.phone]: 12 },
  },
  // a phone holds the names of four
  many: { display: { default: 'grid', [breakpoints.phone]: 'none' } },
  // the narrowest still has room for what it came to beside its limit
  columns: (wide: string, narrow: string) => ({
    gridTemplateColumns: { default: wide, [breakpoints.phone]: narrow },
  }),
  part: {
    display: 'block',
    minWidth: 0,
    paddingBlockEnd: 4,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  track: {
    display: 'block',
    height: { default: 14, [breakpoints.phone]: 12 },
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 11%, transparent)`,
  },
  full: { display: 'block', height: '100%', backgroundColor: tokens.foreground },
  share: (share: number) => ({ width: `${share * 100}%` }),
  words: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
    fontVariantNumeric: 'tabular-nums',
  },
  partName: { marginBlockStart: 8 },
  got: { fontWeight: 600, color: tokens.foreground },
  // a phone has no room for it in the narrower parts, and says it on the group's own line
  cap: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
})

export function ScoreHead({ own, statement }: { own: OwnClaims; statement: Statement }) {
  const when = useWhen()
  const note = noteOf(own, statement)
  return (
    <header>
      <div {...stylex.props(styles.title)}>
        <h1 {...stylex.props(styles.name)}>{m.result_tab()}</h1>
        {!own.closed && own.scoredAt > 0 && (
          <span data-testid="score-as-of" {...stylex.props(styles.asOf)}>
            {m.score_asOf({ at: when.moment(own.scoredAt) })}
          </span>
        )}
      </div>
      <div {...stylex.props(styles.sum)}>
        <span {...stylex.props(styles.quiet)}>{m.result_grandTotal()}</span>
        <span data-testid="score-total" {...stylex.props(styles.total)}>
          {points(statement.totalCents / 100)}
        </span>
        <span {...stylex.props(styles.quiet)}>
          {statement.fullCents === null
            ? m.mine_noLimit()
            : m.mine_outOf({ cap: points(statement.fullCents / 100) }).trim()}
        </span>
        {note !== null && (
          <span data-testid="score-note" {...stylex.props(styles.note)}>
            {note}
          </span>
        )}
      </div>
      {statement.band !== null && <Band parts={statement.band} />}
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
        styles.columns(columnsOf(parts, 100), columnsOf(parts, 76)),
      )}
    >
      {parts.map((part) => (
        <button
          key={part.id}
          type="button"
          onClick={() =>
            document.getElementById(placeOf(part.id))?.scrollIntoView({ block: 'start' })
          }
          {...stylex.props(styles.part)}
        >
          <span aria-hidden {...stylex.props(styles.track)}>
            <span
              {...stylex.props(
                styles.full,
                styles.share(Math.min(1, Math.max(0, part.cents) / part.capCents)),
              )}
            />
          </span>
          <span {...stylex.props(styles.words, styles.partName)}>{part.name}</span>
          <span {...stylex.props(styles.words, styles.quiet)}>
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
