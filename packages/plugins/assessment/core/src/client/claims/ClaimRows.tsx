import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from './ClaimName.tsx'
import { ClaimRing } from './ClaimRing.tsx'
import { list as room } from './list.stylex.ts'
import { type Claim, restingState } from './model.ts'
import { points, spanWord, stepWord } from './words.ts'
import * as m from '#messages'

// Claims in a list, a line to each: a ring that says how far it has got, what
// it is called, and what there is to know while it stands as it does.
//
// What waits on its owner has its keys on the line, since a list is where it
// is dealt with. The others are one key each, the whole line, and open the
// claim. Where the list has no room for columns the same things stand under
// the name and at the end of the line.

const styles = stylex.create({
  list: { containerType: 'inline-size', containerName: 'claims' },
  // the line is a little wider than its words, so that its ground is not cut to them
  line: {
    boxSizing: 'border-box',
    width: 'calc(100% + 24px)',
    marginInline: -12,
    paddingInline: 12,
    borderRadius: 9,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  key: {
    display: 'grid',
    columnGap: 14,
    alignItems: 'center',
    textAlign: 'start',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    gridTemplateColumns: '22px minmax(0, 1fr) auto',
    minHeight: 58,
    paddingBlock: 6,
  },
  review: {
    gridTemplateColumns: {
      default: '22px minmax(0, 1fr) auto',
      [room.wide]: '22px minmax(0, 1fr) minmax(0, 190px) 112px 92px',
    },
  },
  undated: {
    gridTemplateColumns: {
      default: '22px minmax(0, 1fr) auto',
      [room.wide]: '22px minmax(0, 1fr) minmax(0, 220px) 112px',
    },
  },
  refused: {
    gridTemplateColumns: {
      default: '22px minmax(0, 1fr) auto',
      [room.wide]: '22px minmax(0, 1fr) minmax(0, 300px) 112px',
    },
  },
  settled: {
    minHeight: { default: 58, [room.wide]: 38 },
    gridTemplateColumns: {
      default: '22px minmax(0, 1fr) auto',
      [room.wide]: '22px minmax(0, 1fr) minmax(0, 200px) 88px 112px',
    },
  },
  // the question is the page's own heading: nothing says it again
  settledHere: {
    gridTemplateColumns: {
      default: '22px minmax(0, 1fr) auto',
      [room.wide]: '22px minmax(0, 1fr) 88px 112px',
    },
  },
  cell: { display: 'block', minWidth: 0 },
  wide: { display: { default: 'none', [room.wide]: 'block' } },
  narrow: { display: { default: 'block', [room.wide]: 'none' } },
  end: { textAlign: 'end' },
  top: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    lineHeight: '22px',
    fontVariantNumeric: 'tabular-nums',
  },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  strong: { fontWeight: 500 },
  quiet: { color: tokens.mutedForeground },
  less: { color: tokens.danger },
  // ---- what waits on its owner ----
  owed: {
    display: 'flex',
    cursor: 'pointer',
    minHeight: 64,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 8,
    paddingBlock: { default: 9, [breakpoints.phone]: 10 },
  },
  owedKey: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: '100%', [room.wide]: 220 },
    alignItems: 'flex-start',
    gap: 14,
    padding: 0,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  words: { display: 'block', minWidth: 0 },
  nameLine: { display: 'flex', minWidth: 0, flexWrap: 'wrap', columnGap: 10 },
  name: {
    minWidth: 0,
    maxWidth: '100%',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 500,
  },
  where: {
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '22px',
    color: tokens.mutedForeground,
  },
  note: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  left: {
    flexShrink: 0,
    width: { default: 'auto', [room.wide]: 148 },
    // under the words, level with where they begin
    marginInlineStart: { default: 36, [room.wide]: 0 },
    textAlign: { default: 'start', [room.wide]: 'end' },
  },
  leftSoon: { fontWeight: 600, color: tokens.warningForeground },
  leftTop: {
    display: 'block',
    fontWeight: 500,
    lineHeight: '21px',
    fontVariantNumeric: 'tabular-nums',
  },
  keys: {
    display: 'flex',
    flexShrink: 0,
    width: { default: 'auto', [room.wide]: 172 },
    marginInlineStart: 'auto',
    justifyContent: 'flex-end',
    gap: 4,
  },
  act: { height: { default: 32, [breakpoints.phone]: 44 }, minWidth: 84 },
  drop: {
    height: { default: 32, [breakpoints.phone]: 44 },
    color: tokens.surfaceMutedForeground,
  },
})

/** the room a list of claims decides its columns by */
export function ClaimList({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.list)}>{children}</div>
}

/** two short lines: something, and what it is */
const cellOf = (
  top: ReactNode,
  under: ReactNode,
  ...how: readonly stylex.StyleXStyles[]
): ReactNode => (
  <span {...stylex.props(styles.cell, ...how)}>
    <span {...stylex.props(styles.top)}>{top}</span>
    {under !== null && <span {...stylex.props(styles.under)}>{under}</span>}
  </span>
)

export function ClaimRow({
  claim,
  now,
  dated = true,
  here = false,
  over = false,
  onOpen,
}: {
  claim: Claim
  now: number
  /** any of the list is expected to be done by a day, so there is a column for it */
  dated?: boolean
  /** the list is of one question's claims, whose name stands over it */
  here?: boolean
  /** the round is over: nobody is waited for, and nothing is expected */
  over?: boolean
  onOpen: (id: string) => void
}) {
  const when = useWhen()
  const listed = useList()
  const { course, entry, state } = claim
  // one that says nothing about itself yet is called by its question already
  const question = here || claim.name.length === 0 ? null : claim.item.title
  const name = (strong: boolean) => (
    <ClaimName
      name={claim.name}
      question={claim.item.title}
      fresh={claim.fresh}
      xstyle={[styles.top, strong && styles.strong]}
    />
  )
  const cells = (): ReactNode => {
    if (state === 'review') {
      const step = course?.step == null ? m.claims_stateReview() : stepWord(course.step, listed)
      const of =
        course === null || course.total === 0
          ? null
          : m.claims_stepOf({ at: Math.min(course.done + 1, course.total), of: course.total })
      const waited =
        over || course?.waitingSince == null
          ? null
          : spanWord(now - Date.parse(course.waitingSince))
      const expected =
        over || course?.expectedAt == null ? null : when.day(Date.parse(course.expectedAt))
      return (
        <>
          <span {...stylex.props(styles.cell)}>
            {name(true)}
            {question !== null && (
              <span {...stylex.props(styles.under, styles.wide)}>{question}</span>
            )}
            <span {...stylex.props(styles.under, styles.narrow)}>
              {of === null ? step : m.claims_stepAt({ step, of })}
            </span>
          </span>
          {cellOf(step, of, styles.wide)}
          {cellOf(waited, waited === null ? null : m.claims_factWaited(), styles.wide, styles.end)}
          {dated &&
            cellOf(
              expected,
              expected === null ? null : m.claims_factExpected(),
              styles.wide,
              styles.end,
            )}
          {/* no room for both: the date where there is one, else how long it has been */}
          {cellOf(
            expected ?? waited,
            expected !== null
              ? m.claims_factExpected()
              : waited === null
                ? null
                : m.claims_factWaited(),
            styles.narrow,
            styles.end,
          )}
        </>
      )
    }
    if (state === 'refused') {
      const why = entry.refusal?.reason ?? entry.refusal?.comment ?? m.claims_stateRefused()
      const ended = entry.refusal === null ? null : when.day(Date.parse(entry.refusal.at))
      return (
        <>
          <span {...stylex.props(styles.cell)}>
            {name(true)}
            {question !== null && (
              <span {...stylex.props(styles.under, styles.wide)}>{question}</span>
            )}
            <span {...stylex.props(styles.under, styles.narrow)}>{why}</span>
          </span>
          {cellOf(why, m.claims_noticeRefused(), styles.wide)}
          {cellOf(ended, ended === null ? null : m.claims_factEnded(), styles.end)}
        </>
      )
    }
    const worth = claim.worth === null ? null : points(claim.worth)
    const less = claim.worth !== null && Number(claim.worth) < 0
    const ended =
      entry.recognition === null ? null : when.day(Date.parse(entry.recognition.createdAt))
    return (
      <>
        <span {...stylex.props(styles.cell)}>
          {name(false)}
          <span {...stylex.props(styles.under, styles.narrow)}>{question ?? ended}</span>
        </span>
        {!here && (
          <span {...stylex.props(styles.cell, styles.wide)}>
            <span {...stylex.props(styles.top, styles.quiet)}>{question}</span>
          </span>
        )}
        <span {...stylex.props(styles.cell, styles.end)}>
          <span {...stylex.props(styles.top, styles.strong, less && styles.less)}>
            {worth ?? m.claims_countsNot()}
          </span>
          <span {...stylex.props(styles.under, styles.narrow)}>
            {question === null ? m.claims_factScore() : ended}
          </span>
        </span>
        <span {...stylex.props(styles.cell, styles.wide, styles.end)}>
          <span {...stylex.props(styles.top, styles.quiet)}>{ended}</span>
        </span>
      </>
    )
  }
  return (
    <button
      type="button"
      data-claim={claim.id}
      data-state={state}
      data-fresh={claim.fresh || undefined}
      onClick={() => onOpen(claim.id)}
      {...stylex.props(
        styles.line,
        styles.key,
        state === 'review' && (dated ? styles.review : styles.undated),
        state === 'refused' && styles.refused,
        state === 'settled' && (here ? styles.settledHere : styles.settled),
      )}
    >
      <ClaimRing state={state} course={course} size={state === 'settled' ? 18 : 22} />
      {cells()}
    </button>
  )
}

export function OwedRow({
  claim,
  now,
  dueAt,
  note,
  act,
  here = false,
  over = false,
  busy,
  onOpen,
  onProceed,
  onDrop,
}: {
  claim: Claim
  now: number
  /** until when it can be done; null where nobody has said */
  dueAt: number | null
  /** what is wanted, or what is still missing */
  note: string | null
  /** what its key does; null where there is nothing its owner can do about it now */
  act: string | null
  here?: boolean
  /** the round is over: it calls for nobody any more */
  over?: boolean
  busy: boolean
  onOpen: (id: string) => void
  onProceed: (claim: Claim) => void
  onDrop: ((claim: Claim) => void) | null
}) {
  const when = useWhen()
  const left = dueAt === null ? null : dueAt - now
  const soon = left !== null && left < DAY
  return (
    <div
      data-claim={claim.id}
      data-state={claim.state}
      // the room between its words and its keys is of the same line
      onClick={(event) => {
        if ((event.target as Element).closest('button') === null) onOpen(claim.id)
      }}
      {...stylex.props(styles.line, styles.owed)}
    >
      <button type="button" onClick={() => onOpen(claim.id)} {...stylex.props(styles.owedKey)}>
        <ClaimRing state={restingState(claim.state, over)} course={claim.course} />
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.nameLine)}>
            <ClaimName
              name={claim.name}
              question={claim.item.title}
              fresh={claim.fresh}
              xstyle={styles.name}
            />
            {!here && claim.name.length > 0 && (
              <span {...stylex.props(styles.where)}>{claim.item.title}</span>
            )}
          </span>
          {note !== null && <span {...stylex.props(styles.note)}>{note}</span>}
        </span>
      </button>
      <span {...stylex.props(styles.left)}>
        {left !== null && dueAt !== null && (
          <>
            <span {...stylex.props(styles.leftTop, soon && styles.leftSoon)}>
              {m.claims_timeLeft({ left: spanWord(left) })}
            </span>
            <span {...stylex.props(styles.under)}>{m.deadline_at({ at: when.until(dueAt) })}</span>
          </>
        )}
      </span>
      <span {...stylex.props(styles.keys)}>
        {onDrop !== null && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onDrop(claim)}
            className={stylex.props(styles.drop).className}
          >
            {m.claims_drop()}
          </Button>
        )}
        {act !== null && (
          <Button
            size="sm"
            variant={claim.state === 'draft' ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => onProceed(claim)}
            className={stylex.props(styles.act).className}
          >
            {act}
          </Button>
        )}
      </span>
    </div>
  )
}

const DAY = 86_400_000
