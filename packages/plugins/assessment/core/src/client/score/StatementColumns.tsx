import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { restingState } from '../claims/model.ts'
import { points } from '../claims/words.ts'
import type {
  CutRow,
  GroupRow,
  ItemRow,
  StatedClaim,
  Statement,
  StatementRow,
} from './statement.ts'
import * as m from '#messages'

// A statement that will not change any more, its groups side by side: each
// with its questions, what they came to, and the claims behind them. Nothing
// folds, since it is read once and as a whole. What is different from another
// statement is told where it is: how many in a group, and on the line itself.

const styles = stylex.create({
  columns: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
    columnGap: 52,
    rowGap: 34,
    alignItems: 'start',
  },
  part: { minWidth: 0 },
  head: { display: 'flex', alignItems: 'baseline', gap: 10, paddingBlockEnd: 9 },
  ruled: {
    marginBlockEnd: 5,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  name: { margin: 0, minWidth: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  got: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  large: { fontSize: 16, fontWeight: 600 },
  of: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  line: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: { default: 34, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 8,
    padding: 0,
    fontSize: 14,
    lineHeight: '22px',
    textAlign: 'start',
  },
  inset: (depth: number) => ({ paddingInlineStart: depth * 16 }),
  strong: { fontWeight: 600 },
  key: {
    width: 'calc(100% + 16px)',
    marginInline: -8,
    paddingInline: 8,
    borderRadius: 7,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyInset: (depth: number) => ({ paddingInlineStart: 8 + depth * 16 }),
  note: { flexShrink: 0, fontSize: 12.5, color: tokens.mutedForeground },
  leader: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'dotted',
    borderBlockEndColor: marks.past,
    transform: 'translateY(5px)',
  },
  claim: {
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    gap: 9,
    fontSize: 13.5,
    color: tokens.surfaceMutedForeground,
  },
  // ---- what is different from the statement it is held against ----
  // under the line it is about, which keeps its room and stays on one line
  marked: { display: 'block', paddingBlockEnd: 7 },
  within: {
    display: 'flex',
    minHeight: { default: 30, [breakpoints.phone]: 34 },
    alignItems: 'center',
    gap: 'inherit',
  },
  marks: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 3,
    fontSize: 12.5,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  // beside the ring of a claim, where its name begins
  beside: { paddingInlineStart: 25 },
  mark: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    height: 20,
    flexShrink: 0,
    alignItems: 'center',
    gap: 5,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: tokens.foreground,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 2 },
  added: { backgroundColor: tokens.success },
  changed: { backgroundColor: marks.due },
  gone: { backgroundColor: tokens.danger },
  // it is no part of this statement any more, and stands there for that reason
  goneName: { textDecorationLine: 'line-through', color: tokens.mutedForeground },
  before: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    textDecorationLine: 'line-through',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  after: { marginInlineStart: 0 },
  count: { flexShrink: 0, fontSize: 12.5, fontWeight: 400, color: tokens.mutedForeground },
  less: { color: tokens.danger },
  quiet: { color: tokens.mutedForeground },
  claimName: { display: 'flex', minWidth: 0 },
  worth: { color: tokens.foreground },
  trimmed: { color: tokens.warningForeground, fontSize: 13.5 },
  rest: {
    fontSize: 13,
    textDecorationLine: 'underline',
    textDecorationColor: tokens.border,
    textUnderlineOffset: 4,
  },
})

/** past this many claims on one question the rest are asked for */
const FIRST = 20

/** what is different about a claim, or a question where that is the claim itself */
export interface StatementMark {
  /** it counts now and did not, counts for something else, or does not count any more */
  readonly how: 'added' | 'changed' | 'gone' | null
  /** why, in a word */
  readonly says: string | null
  /** what it counted for before */
  readonly fromCents: number | null
  /** what has become of it since, which is no part of the statement */
  readonly later?: string | undefined
}

interface Shared {
  /** what is different from the statement it is held against, by a claim's or a question's id */
  readonly marked: ReadonlyMap<string, StatementMark>
  readonly onOpen: (claim: string) => void
}

const Amount = ({ cents }: { cents: number }) => (
  <span {...stylex.props(cents < 0 && styles.less, cents === 0 && styles.quiet)}>
    {points(cents / 100)}
  </span>
)

const Cap = ({ cents }: { cents: number | null }) =>
  cents === null ? null : (
    <span {...stylex.props(styles.of)}>{m.mine_outOf({ cap: points(cents / 100) })}</span>
  )

const HOW = {
  added: m.score_markAdded,
  changed: m.score_markChanged,
  gone: m.score_markGone,
} as const

/** a line, and under it what is different about it */
function Marked({
  mark,
  beside = false,
  children,
}: {
  mark: StatementMark
  /** the line begins with a ring */
  beside?: boolean
  children: ReactNode
}) {
  return (
    <>
      <span {...stylex.props(styles.within)}>{children}</span>
      <span {...stylex.props(styles.marks, beside && styles.beside)}>
        {mark.how !== null && (
          <>
            <span data-testid="moved" data-how={mark.how} {...stylex.props(styles.mark)}>
              <span aria-hidden {...stylex.props(styles.dot, styles[mark.how])} />
              {HOW[mark.how]()}
            </span>
            {mark.says !== null && <span>{mark.says}</span>}
          </>
        )}
        {mark.later !== undefined && <span data-testid="moved-later">{mark.later}</span>}
      </span>
    </>
  )
}

/** what it counted for before, where that was something */
const Before = ({ mark }: { mark: StatementMark | undefined }) =>
  mark?.fromCents == null || mark.how === null ? null : (
    <s {...stylex.props(styles.before)}>{points(mark.fromCents / 100)}</s>
  )

/** how many of the lines of a group are different */
const markedIn = (rows: readonly StatementRow[], marked: Shared['marked']): number =>
  rows.reduce(
    (sum, row) =>
      row.kind !== 'item'
        ? sum
        : sum +
          [row.id, ...row.claims.map(({ id }) => id)].filter(
            (id) => (marked.get(id)?.how ?? null) !== null,
          ).length,
    0,
  )

const noteOf = ({ standing, claims, counted }: ItemRow): string =>
  standing === 'granted'
    ? m.items_modeAutomatic()
    : standing === 'withdrawn'
      ? m.items_statusVoided()
      : standing === 'recorded'
        ? m.claims_actRecorded()
        : claims.length > 1 && counted > 1
          ? m.score_noteCounted({ count: counted })
          : ''

function GroupLine({ row }: { row: GroupRow }) {
  return (
    <div
      data-testid="statement-group"
      data-group={row.id}
      {...stylex.props(styles.line, styles.strong, styles.inset(row.depth - 1))}
    >
      <span {...stylex.props(styles.cut)} title={row.name}>
        {row.name}
      </span>
      <span {...stylex.props(styles.got)}>
        <Amount cents={row.cents} />
        <Cap cents={row.capCents} />
      </span>
    </div>
  )
}

function ClaimLine({
  claim,
  depth,
  marked,
  onOpen,
}: Shared & { claim: StatedClaim; depth: number }) {
  const mark = marked.get(claim.id)
  const counts = claim.state === 'settled' && claim.worth !== null
  const words = (
    <>
      <ClaimRing state={restingState(claim.state, true)} course={claim.course} size={16} />
      <span {...stylex.props(styles.claimName, mark?.how === 'gone' && styles.goneName)}>
        <ClaimName name={claim.name} question={claim.question} />
      </span>
      <Before mark={mark} />
      <span
        {...stylex.props(
          styles.got,
          mark?.fromCents != null && mark.how !== null && styles.after,
          counts ? styles.worth : styles.quiet,
        )}
      >
        {counts ? <Amount cents={Math.round(Number(claim.worth) * 100)} /> : claim.says}
      </span>
    </>
  )
  return (
    <button
      type="button"
      data-testid="statement-claim"
      data-claim={claim.id}
      onClick={() => onOpen(claim.id)}
      {...stylex.props(
        styles.line,
        styles.key,
        styles.claim,
        styles.keyInset(depth),
        mark !== undefined && styles.marked,
      )}
    >
      {mark === undefined ? (
        words
      ) : (
        <Marked mark={mark} beside>
          {words}
        </Marked>
      )}
    </button>
  )
}

function ItemLines({ row, marked, onOpen }: Shared & { row: ItemRow }) {
  const [all, setAll] = useState(false)
  const depth = row.depth - 1
  const note = noteOf(row)
  const [sole, ...others] = row.claims
  // what the office put on record once is the question itself, and opens from it
  const itself = row.standing === 'recorded' && sole !== undefined && others.length === 0
  const mark = marked.get(row.id) ?? (itself ? marked.get(sole.id) : undefined)
  const line = (
    <>
      <span
        {...stylex.props(styles.cut, mark?.how === 'gone' && styles.goneName)}
        title={row.title}
      >
        {row.title}
      </span>
      {note !== '' && <span {...stylex.props(styles.note)}>{note}</span>}
      <span aria-hidden {...stylex.props(styles.leader)} />
      <Before mark={mark} />
      <span {...stylex.props(styles.got)}>
        <Amount cents={row.cents} />
      </span>
    </>
  )
  const words = mark === undefined ? line : <Marked mark={mark}>{line}</Marked>
  if (itself)
    return (
      <button
        type="button"
        data-testid="statement-item"
        data-item={row.id}
        data-claim={sole.id}
        onClick={() => onOpen(sole.id)}
        {...stylex.props(
          styles.line,
          styles.key,
          styles.keyInset(depth),
          mark !== undefined && styles.marked,
        )}
      >
        {words}
      </button>
    )
  const shown = all ? row.claims : row.claims.slice(0, FIRST)
  return (
    <>
      <div
        data-testid="statement-item"
        data-item={row.id}
        {...stylex.props(styles.line, styles.inset(depth), mark !== undefined && styles.marked)}
      >
        {words}
      </div>
      {shown.map((claim) => (
        <ClaimLine key={claim.id} claim={claim} depth={depth + 1} marked={marked} onOpen={onOpen} />
      ))}
      {shown.length < row.claims.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          {...stylex.props(
            styles.line,
            styles.key,
            styles.claim,
            styles.rest,
            styles.keyInset(depth + 1),
          )}
        >
          {m.result_showRest({ count: row.claims.length - shown.length })}
        </button>
      )}
    </>
  )
}

function CutLine({ row, whole = false }: { row: CutRow; whole?: boolean }) {
  return (
    <div
      data-testid="statement-cut"
      data-rule={row.rule}
      {...stylex.props(styles.line, styles.trimmed, styles.inset(Math.max(0, row.depth - 1)))}
    >
      <span>{(whole ? m.score_cutWhole : m.score_cut)({ rule: row.rule })}</span>
      <span {...stylex.props(styles.got)}>
        {row.cents > 0 ? '+' : ''}
        {points(row.cents / 100)}
      </span>
    </div>
  )
}

const Line = ({ row, ...shared }: Shared & { row: StatementRow }) =>
  row.kind === 'group' ? (
    <GroupLine row={row} />
  ) : row.kind === 'cut' ? (
    <CutLine row={row} />
  ) : (
    <ItemLines row={row} {...shared} />
  )

export function StatementColumns({ statement, marked, onOpen }: Shared & { statement: Statement }) {
  const { sections, limit } = statement
  return (
    <div data-testid="statement">
      <div {...stylex.props(styles.columns)}>
        {sections.map(({ id, rows }) => {
          const [first, ...inside] = rows
          // questions in no group stand by themselves, one step further out than those in one
          const top = first?.kind === 'group' && first.depth === 0 ? first : null
          const lines =
            top === null ? rows.map((row) => ({ ...row, depth: row.depth + 1 })) : inside
          const many = markedIn(rows, marked)
          return (
            <section key={id ?? 'loose'} {...stylex.props(styles.part)}>
              {top !== null && (
                <div {...stylex.props(styles.head, styles.ruled)}>
                  <h3 {...stylex.props(styles.name, styles.cut)} title={top.name}>
                    {top.name}
                  </h3>
                  {many > 0 && (
                    <span data-testid="moved-in" {...stylex.props(styles.count)}>
                      {m.score_changedIn({ count: many })}
                    </span>
                  )}
                  <span {...stylex.props(styles.got)}>
                    <span {...stylex.props(styles.large)}>
                      <Amount cents={top.cents} />
                    </span>
                    <Cap cents={top.capCents} />
                  </span>
                </div>
              )}
              {lines.map((row) => (
                <Line key={`${row.kind} ${row.id}`} row={row} marked={marked} onOpen={onOpen} />
              ))}
            </section>
          )
        })}
      </div>
      {limit !== null && <CutLine row={limit} whole />}
    </div>
  )
}
