import { memo, type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { Strip } from '@qualy/ui/strip'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { restingState } from '../claims/model.ts'
import { points } from '../claims/words.ts'
import { piecesOf } from './pieces.ts'
import { barOf, type CutRow, type GroupRow, type ItemRow, type StatedClaim } from './statement.ts'
import { statement as at } from './widths.stylex.ts'
import * as m from '#messages'

// The lines of the statement: a group with what it holds and may hold, a
// question with what its claims come to, a claim with what it counts for or
// why it does not, and what a limit took away.

const styles = stylex.create({
  row: {
    boxSizing: 'border-box',
    display: 'grid',
    alignItems: 'center',
    gridTemplateColumns: { default: at.columns, [breakpoints.phone]: at.phone },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontVariantNumeric: 'tabular-nums',
  },
  key: {
    width: `calc(100% + 2 * ${at.outset})`,
    marginInline: `calc(-1 * ${at.outset})`,
    paddingInline: at.outset,
    borderRadius: 7,
    textAlign: 'start',
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  lit: { backgroundColor: tokens.surfaceMuted },
  inset: (depth: number) => ({ paddingInlineStart: depth * 22 }),
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  number: {
    gridColumnStart: { default: '3', [breakpoints.phone]: '2' },
    textAlign: 'end',
    whiteSpace: 'nowrap',
  },
  quiet: { color: tokens.mutedForeground },
  less: { color: tokens.danger },
  calls: { color: tokens.warningForeground },
  // a hair between one line and the next, short of the ground of a line on both sides
  ruled: {
    backgroundImage: `linear-gradient(${tokens.divider}, ${tokens.divider})`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: '50% 0',
  },
  hair: { backgroundSize: '100% 1px' },
  hairShort: { backgroundSize: `calc(100% - 2 * ${at.outset}) 1px` },
  // ---- a group ----
  top: { minHeight: 48, fontSize: 16, fontWeight: 600 },
  part: { minHeight: { default: 42, [breakpoints.phone]: 46 }, fontWeight: 600 },
  // the group being read stays over its lines
  held: {
    position: 'sticky',
    zIndex: 1,
    insetBlockStart: 0,
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: tokens.background },
  },
  name: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    margin: 0,
    fontSize: 'inherit',
    fontWeight: 'inherit',
    lineHeight: 'inherit',
  },
  fold: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 8,
    marginInlineStart: -6,
    paddingInline: 6,
    borderRadius: tokens.radiusSm,
    fontWeight: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  glyph: {
    width: 15,
    height: 15,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  shut: { transform: 'rotate(-90deg)' },
  full: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    gridColumnStart: 2,
    width: 112,
    justifySelf: 'end',
  },
  pieces: { height: 10 },
  of: {
    gridColumnStart: { default: '4', [breakpoints.phone]: '3' },
    paddingInlineStart: 5,
    fontSize: 13,
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  // nothing in it counts, which takes the place of both
  worthless: {
    gridColumnStart: { default: '3', [breakpoints.phone]: '2' },
    gridColumnEnd: { default: '5', [breakpoints.phone]: '4' },
    textAlign: 'end',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  // ---- a question ----
  item: { minHeight: { default: 42, [breakpoints.phone]: 46 } },
  words: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 9,
    gridColumnStart: 1,
    gridColumnEnd: { default: 3, [breakpoints.phone]: 2 },
  },
  // what opens it hangs in the margin of its name, so every name begins on one line
  turn: {
    width: 14,
    height: 14,
    flexShrink: 0,
    marginInlineStart: -20,
    marginInlineEnd: -3,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(90deg)' },
  title: { flexShrink: 1, minWidth: 0 },
  note: {
    flexShrink: 0,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    color: tokens.mutedForeground,
  },
  worth: { fontWeight: 500 },
  // ---- a claim ----
  claim: {
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    color: tokens.surfaceMutedForeground,
  },
  claimWords: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 9,
    gridColumnStart: 1,
    gridColumnEnd: 2,
  },
  // words take the room a figure leaves
  claimSays: {
    gridColumnStart: 2,
    gridColumnEnd: { default: 4, [breakpoints.phone]: 3 },
    paddingInlineStart: 12,
  },
  rest: {
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: tokens.border,
    textUnderlineOffset: '4px',
  },
  // ---- what a limit took ----
  trimmed: {
    minHeight: { default: 38, [breakpoints.phone]: 42 },
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    color: tokens.warningForeground,
  },
})

/** an amount as the statement writes it: red where it takes away, quiet where it is nothing */
export function Amount({ cents, xstyle }: { cents: number; xstyle?: stylex.StyleXStyles }) {
  return (
    <span
      {...stylex.props(
        styles.number,
        xstyle,
        cents < 0 && styles.less,
        cents === 0 && styles.quiet,
      )}
    >
      {points(cents / 100)}
    </span>
  )
}

export function GroupLine({
  row,
  open,
  onTurn,
  held = false,
}: {
  row: GroupRow
  open: boolean
  /** folds what the group holds; none where everything stands open */
  onTurn?: (() => void) | undefined
  /** its name stays at the top of what scrolls, for as long as its lines go by under it */
  held?: boolean
}) {
  const bar = barOf(row)
  const { capCents } = row
  return (
    <div
      data-testid="statement-group"
      data-group={row.id}
      {...stylex.props(
        styles.row,
        row.depth === 0 ? styles.top : [styles.part, styles.ruled, styles.hair],
        held && row.depth === 0 && styles.held,
      )}
    >
      <div
        role="heading"
        aria-level={Math.min(6, row.depth + 2)}
        {...stylex.props(styles.name, styles.inset(row.depth))}
      >
        {onTurn === undefined ? (
          <span {...stylex.props(styles.cut)} title={row.name}>
            {row.name}
          </span>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            onClick={onTurn}
            {...stylex.props(styles.fold)}
          >
            <span {...stylex.props(styles.cut)}>{row.name}</span>
            <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, !open && styles.shut)} />
          </button>
        )}
      </div>
      {bar !== null && (
        <div {...stylex.props(styles.full)}>
          <Strip pieces={piecesOf(bar, 14)} xstyle={styles.pieces} />
        </div>
      )}
      {capCents === 0 ? (
        <span {...stylex.props(styles.worthless)}>{m.mine_worthless()}</span>
      ) : (
        <>
          <span {...stylex.props(styles.number)}>{points(row.cents / 100)}</span>
          {capCents !== null && (
            <span {...stylex.props(styles.of)}>
              {m.mine_outOf({ cap: points(capCents / 100) }).trim()}
            </span>
          )}
        </>
      )}
    </div>
  )
}

/** what a question's points come from, or how its claims stand */
const noteOf = (row: ItemRow, closed: boolean): string => {
  if (row.standing === 'granted') return m.items_modeAutomatic()
  const many =
    row.counted > 1 || (row.standing === 'recorded' && row.claims.length > 1)
      ? [
          m.score_noteCounted({
            count: row.standing === 'recorded' ? row.claims.length : row.counted,
          }),
        ]
      : []
  if (row.standing === 'withdrawn') return m.items_statusVoided()
  if (row.standing === 'recorded') return [m.claims_actRecorded(), ...many].join(m.score_join())
  // what was refused is only worth a word where there is nothing else to say
  const waits = row.off.filter(({ as }) => as !== 'refused')
  const off = waits.length > 0 || row.counted > 0 ? waits : row.off
  const said = closed ? m.score_noteEnded : m.score_noteOff
  return [...many, ...off.map(({ as, many: count }) => said({ as, count }))].join(m.score_join())
}

/** past this many claims on one question the rest are asked for */
const FIRST = 20

export const ItemLine = memo(function ItemLine({
  row,
  open,
  closed,
  lit,
  onTurn,
  onOpen,
  onNear,
}: {
  row: ItemRow
  open: boolean
  /** the round is over for this reader: nothing on it is still to come */
  closed: boolean
  /** the claim whose change is pointed at beside the statement */
  lit: string | null
  /** folds its claims away; none where everything stands open */
  onTurn: ((id: string) => void) | undefined
  onOpen: (claim: string) => void
  onNear: ((claim: string | null) => void) | undefined
}) {
  const [all, setAll] = useState(false)
  const note = noteOf(row, closed)
  const shown = all ? row.claims : row.claims.slice(0, FIRST)
  const line: ReactNode = (
    <>
      <span {...stylex.props(styles.words, styles.inset(row.depth))}>
        {onTurn !== undefined && row.claims.length > 0 && (
          <ChevronRightIcon aria-hidden {...stylex.props(styles.turn, open && styles.turned)} />
        )}
        <span title={row.title} {...stylex.props(styles.cut, styles.title)}>
          {row.title}
        </span>
        {note !== '' && <span {...stylex.props(styles.note)}>{note}</span>}
      </span>
      <Amount cents={row.cents} xstyle={styles.worth} />
    </>
  )
  const [sole] = row.claims
  const itself = (
    <div
      data-testid="statement-item"
      data-item={row.id}
      {...stylex.props(styles.row, styles.item, styles.ruled, styles.hair)}
    >
      {line}
    </div>
  )
  if (sole === undefined) return itself
  // what the office put on record once is the question itself, and opens from it
  if (onTurn === undefined && row.standing === 'recorded' && row.claims.length === 1)
    return (
      <button
        type="button"
        data-testid="statement-item"
        data-item={row.id}
        data-claim={sole.id}
        onClick={() => onOpen(sole.id)}
        {...stylex.props(styles.row, styles.key, styles.item, styles.ruled, styles.hairShort)}
      >
        {line}
      </button>
    )
  return (
    <>
      {onTurn === undefined ? (
        itself
      ) : (
        <button
          type="button"
          data-testid="statement-item"
          data-item={row.id}
          aria-expanded={open}
          onClick={() => onTurn(row.id)}
          {...stylex.props(styles.row, styles.key, styles.item, styles.ruled, styles.hairShort)}
        >
          {line}
        </button>
      )}
      {open &&
        shown.map((claim) => (
          <ClaimLine
            key={claim.id}
            claim={claim}
            depth={row.depth + 1}
            closed={closed}
            lit={lit === claim.id}
            onOpen={onOpen}
            onNear={onNear}
          />
        ))}
      {open && shown.length < row.claims.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          {...stylex.props(styles.row, styles.key, styles.rest)}
        >
          <span {...stylex.props(styles.inset(row.depth + 1))}>
            {m.result_showRest({ count: row.claims.length - shown.length })}
          </span>
        </button>
      )}
    </>
  )
})

function ClaimLine({
  claim,
  depth,
  closed,
  lit,
  onOpen,
  onNear,
}: {
  claim: StatedClaim
  depth: number
  closed: boolean
  lit: boolean
  onOpen: (claim: string) => void
  onNear: ((claim: string | null) => void) | undefined
}) {
  return (
    <button
      type="button"
      data-testid="statement-claim"
      data-claim={claim.id}
      data-lit={lit || undefined}
      onClick={() => onOpen(claim.id)}
      onPointerEnter={() => onNear?.(claim.id)}
      onPointerLeave={() => onNear?.(null)}
      onFocus={() => onNear?.(claim.id)}
      onBlur={() => onNear?.(null)}
      {...stylex.props(styles.row, styles.key, styles.claim, lit && styles.lit)}
    >
      <span {...stylex.props(styles.claimWords, styles.inset(depth))}>
        <ClaimRing state={restingState(claim.state, closed)} course={claim.course} size={17} />
        <ClaimName name={claim.name} question={claim.question} fresh={claim.fresh} />
      </span>
      {claim.state === 'settled' && claim.worth !== null ? (
        <Amount cents={Math.round(Number(claim.worth) * 100)} />
      ) : (
        <span
          {...stylex.props(
            styles.number,
            styles.claimSays,
            styles.quiet,
            claim.calls === true && styles.calls,
          )}
        >
          {claim.says}
        </span>
      )}
    </button>
  )
}

export function CutLine({ row, whole = false }: { row: CutRow; whole?: boolean }) {
  return (
    <div
      data-testid="statement-cut"
      data-rule={row.rule}
      {...stylex.props(styles.row, styles.trimmed, styles.ruled, styles.hair)}
    >
      <span {...stylex.props(styles.inset(row.depth))}>
        {(whole ? m.score_cutWhole : m.score_cut)({ rule: row.rule })}
      </span>
      <span {...stylex.props(styles.number, styles.worth)}>
        {row.cents > 0 ? '+' : ''}
        {points(row.cents / 100)}
      </span>
    </div>
  )
}
