import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { useList, useLocale } from '@qualy/web-i18n'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { AttachmentLink } from '../../entry/AttachmentLink.tsx'
import { useWhen } from '@qualy/web-runtime/when'
import { ActMark } from '../ActMark.tsx'
import { Long } from '../Long.tsx'
import {
  foldedOf,
  type HistoryDto,
  type TrailMark,
  trailOf,
  type TrailPart,
  type TrailRow,
} from './trail.ts'
import { PersonKey } from '../../people/PersonKey.tsx'
import * as m from '#messages'

// The way a claim went, the latest on top: one list of steps for each time it
// was handed in, the last open and the earlier ones a press away.

const styles = stylex.create({
  part: { marginBlockEnd: 8 },
  title: {
    display: 'flex',
    minHeight: 36,
    margin: 0,
    alignItems: 'center',
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
  },
  head: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 8,
    padding: 0,
    borderRadius: tokens.radiusSm,
    fontSize: 13,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  no: { fontWeight: 600 },
  about: { color: tokens.mutedForeground },
  // what a step came to stays one word, however little room is left beside its name
  outcome: { display: 'inline-block', fontWeight: 400, whiteSpace: 'nowrap' },
  ending: { marginInlineStart: 'auto', color: tokens.mutedForeground },
  glyph: {
    width: 15,
    height: 15,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
  list: { margin: 0, marginBlockStart: 6, marginBlockEnd: 14, padding: 0, listStyle: 'none' },
  row: {
    position: 'relative',
    paddingInlineStart: 32,
    paddingBlockEnd: { default: 16, ':last-child': 0 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  // the line from one step to the next stops at the last of them
  rule: {
    position: 'absolute',
    insetInlineStart: 8.25,
    insetBlockStart: 22,
    insetBlockEnd: -4,
    width: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 14%, transparent)`,
  },
  mark: { position: 'absolute', insetInlineStart: 0, insetBlockStart: 2 },
  line: { display: 'flex', alignItems: 'baseline', gap: 10 },
  // the two keep a gap beside one another, and none before a line of its own
  name: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    columnGap: 8,
    fontWeight: 500,
    overflowWrap: 'anywhere',
  },
  nameNow: { fontWeight: 600 },
  nameAhead: { fontWeight: 400, color: tokens.mutedForeground },
  at: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: {
    margin: 0,
    marginBlockStart: 3,
    fontSize: 13.5,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  who: {
    marginBlockStart: 2,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  piece: { marginBlockStart: 6, fontSize: 13.5, lineHeight: '21px' },
  pieceName: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  files: { display: 'flex', flexDirection: 'column', gap: 4, marginBlockStart: 2 },
  fold: {
    minHeight: 22,
    padding: 0,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    cursor: 'pointer',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  none: { margin: 0, fontSize: 14, color: tokens.mutedForeground },
})

/** the row of a record the office made: that it stands is all there is to it, and no step passed it */
const RECORDED = 'recorded'

/** what kind of row it is, for whoever cannot see its mark */
const SAID: Readonly<Partial<Record<TrailMark, () => string>>> = {
  passed: m.claims_endPassed,
  refused: m.claims_endRefused,
  asked: m.claims_endAsked,
  raised: m.claims_actRaised,
}

/** what a reader who may know more is told under a row */
type MoreOf = ((row: TrailRow) => ReactNode) | undefined

function Row({
  row,
  last,
  toldAt,
  more,
}: {
  row: TrailRow
  last: boolean
  toldAt: string | null
  more: MoreOf
}) {
  const { moment } = useWhen()
  const word = SAID[row.mark]?.()
  return (
    <li data-mark={row.mark} {...stylex.props(styles.row)}>
      {!last && <span aria-hidden {...stylex.props(styles.rule)} />}
      <ActMark mark={row.mark} xstyle={styles.mark} />
      <div {...stylex.props(styles.line)}>
        <span
          {...stylex.props(
            styles.name,
            row.mark === 'now' && styles.nameNow,
            row.mark === 'ahead' && styles.nameAhead,
          )}
          {...(row.mark === 'now' ? { 'aria-current': 'step' as const } : {})}
        >
          {row.title}
          {/* a step's name says where; what was decided there is only the mark's to show */}
          {word !== undefined && word !== row.title && row.key !== RECORDED && (
            <span {...stylex.props(styles.about, styles.outcome)}>{word}</span>
          )}
        </span>
        <span {...stylex.props(styles.at)}>
          {row.at === null
            ? row.mark === 'now'
              ? m.claims_endUnderWay()
              : null
            : moment(Date.parse(row.at))}
        </span>
      </div>
      {row.who !== null && (
        <div {...stylex.props(styles.who)}>
          <PersonKey
            who={row.who}
            role={
              row.key === RECORDED
                ? m.office_recordedBy()
                : row.judged !== null
                  ? m.records_reviewer()
                  : m.person_doer()
            }
            reviews={row.judged !== null}
          />
        </div>
      )}
      {(row.at !== null && row.at === toldAt ? [] : row.says).map((words) => (
        <div key={words} {...stylex.props(styles.says)}>
          <Long text={words} lines={6} room={20} />
        </div>
      ))}
      {row.pieces.map((piece) => (
        <div key={piece.label} {...stylex.props(styles.piece)}>
          <div {...stylex.props(styles.pieceName)}>{piece.label}</div>
          {piece.kind === 'text' ? (
            <div {...stylex.props(styles.says)}>
              <Long text={piece.text} lines={6} room={20} />
            </div>
          ) : (
            <div {...stylex.props(styles.files)}>
              {piece.ids.map((id) => (
                <AttachmentLink key={id} attachmentId={id} variant="row" />
              ))}
            </div>
          )}
        </div>
      ))}
      {more?.(row)}
    </li>
  )
}

function Rows({
  rows,
  toldAt,
  more,
}: {
  rows: readonly TrailRow[]
  toldAt: string | null
  more: MoreOf
}) {
  const [whole, setWhole] = useState(false)
  // the latest on top, as the rounds are: what is still ahead stands over
  // where the claim is now, and what was done under it
  const shown = (
    whole ? rows.map((row) => ({ kind: 'row', row }) as const) : foldedOf(rows)
  ).toReversed()
  return (
    <ol {...stylex.props(styles.list)}>
      {shown.map((one, index) =>
        one.kind === 'row' ? (
          <Row
            key={one.row.key}
            row={one.row}
            last={index === shown.length - 1}
            toldAt={toldAt}
            more={more}
          />
        ) : (
          <li key={one.key} data-fold={one.side} {...stylex.props(styles.row)}>
            {index < shown.length - 1 && <span aria-hidden {...stylex.props(styles.rule)} />}
            <ActMark mark="fold" xstyle={styles.mark} />
            <button type="button" onClick={() => setWhole(true)} {...stylex.props(styles.fold)}>
              {(one.side === 'before' ? m.claims_foldBefore : m.claims_foldAfter)({
                count: one.count,
              })}
            </button>
          </li>
        ),
      )}
    </ol>
  )
}

function Part({
  part,
  alone,
  whole,
  toldAt,
  more,
}: {
  part: TrailPart
  alone: boolean
  whole: boolean
  toldAt: string | null
  more: MoreOf
}) {
  const [open, setOpen] = useState(whole || (part.round?.open ?? true))
  const { round } = part
  if (round === null || alone)
    return (
      <section {...stylex.props(styles.part)}>
        <Rows rows={part.rows} toldAt={toldAt} more={more} />
      </section>
    )
  return (
    <section data-round={round.no} {...stylex.props(styles.part)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...stylex.props(styles.head)}
      >
        <span {...stylex.props(styles.no)}>{m.claims_roundNo({ no: round.no })}</span>
        <span {...stylex.props(styles.about)}>{round.title}</span>
        <span {...stylex.props(styles.ending)}>{round.ending}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, open && styles.turned)} />
      </button>
      {open && <Rows rows={part.rows} toldAt={toldAt} more={more} />}
    </section>
  )
}

export function TrailList({
  history,
  office,
  whole = false,
  title,
  toldAt = null,
  more,
}: {
  history: HistoryDto
  /** what stands over it, where that is not how it was reviewed or recorded */
  title?: string
  /** every time it was handed in stands open, not only the last */
  whole?: boolean
  /** the act whose words stand over the list already, by when it was */
  toldAt?: string | null
  more?: MoreOf
  /** the office recorded it, so there was never a review to tell of */
  office: {
    readonly at: string
    readonly batch: boolean
    readonly basis: string | null
    /** who recorded it, for whoever may be told */
    readonly by?: TrailRow['who']
  } | null
}) {
  const listed = useList()
  const parts = trailOf(history, listed, useLocale())
  const rounds = parts.filter((part) => part.round !== null).length
  const recorded: TrailPart | null =
    office === null
      ? null
      : {
          key: 'recorded',
          round: null,
          rows: [
            {
              key: RECORDED,
              mark: 'passed',
              title: (office.batch ? m.claims_actImported : m.claims_actRecorded)(),
              at: office.at,
              says: office.basis === null ? [] : [office.basis],
              who: office.by ?? null,
              pieces: [],
              judged: null,
            },
          ],
        }
  const told = recorded === null ? parts : [...parts, recorded]
  return (
    <div data-testid="claim-trail">
      {rounds <= 1 && (
        <h3 {...stylex.props(styles.title)}>
          {title ?? (office === null ? m.claims_trail : m.claims_trailRecorded)()}
        </h3>
      )}
      {told.length === 0 ? (
        <p {...stylex.props(styles.none)}>{m.claims_notSent()}</p>
      ) : (
        told.map((part) => (
          <Part
            key={part.key}
            part={part}
            alone={rounds <= 1}
            whole={whole}
            toldAt={toldAt}
            more={more}
          />
        ))
      )}
    </div>
  )
}
