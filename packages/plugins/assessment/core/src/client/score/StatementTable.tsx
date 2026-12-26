import { useCallback, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronsDownUpIcon, ChevronsUpDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { points } from '../claims/words.ts'
import { placeOf, type Statement } from './statement.ts'
import { CutLine, GroupLine, ItemLine } from './StatementRows.tsx'
import { statement as at } from './widths.stylex.ts'
import * as m from '#messages'

// The statement itself, a top group at a time and the total under them.
//
// A question opens to its claims in place. Where a round has more top groups
// than can be read at once those are what stands folded, and a question
// inside an open one opens as it does anywhere. Whoever reads somebody else's
// reads all of it at once, and nothing folds.

const styles = stylex.create({
  // on a phone every line has one amount, and nothing over it to name
  head: {
    position: { default: 'sticky', [breakpoints.phone]: 'static' },
    zIndex: 2,
    // at the very top of what scrolls, over the room its body keeps there
    insetBlockStart: { default: -14, [breakpoints.phone]: 0 },
    display: 'grid',
    gridTemplateColumns: { default: at.columns, [breakpoints.phone]: at.phone },
    alignItems: 'end',
    paddingBlockStart: { default: 12, [breakpoints.phone]: 0 },
    paddingBlockEnd: { default: 8, [breakpoints.phone]: 0 },
    borderBlockEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    backgroundColor: tokens.surface,
  },
  // on a phone the tab over it says what it is
  name: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  end: { display: { default: 'block', [breakpoints.phone]: 'none' }, textAlign: 'end' },
  // its words begin where the names under it do
  all: {
    display: 'inline-flex',
    justifySelf: 'start',
    height: { default: 26, [breakpoints.phone]: 44 },
    marginInlineStart: -7,
    marginBlockEnd: { default: -4, [breakpoints.phone]: 0 },
    alignItems: 'center',
    gap: 5,
    paddingInlineStart: 7,
    paddingInlineEnd: 9,
    borderRadius: 7,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  allGlyph: { width: 14, height: 14, color: tokens.mutedForeground },
  section: {
    // brought to from the band over the statement, it stands clear of the heads
    scrollMarginBlockStart: 40,
    paddingBlock: '10px 14px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  folded: { paddingBlock: 4 },
  total: {
    display: 'grid',
    minHeight: 60,
    alignItems: 'center',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    fontSize: 16,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  of: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
})

const NONE: ReadonlySet<string> = new Set()

export function StatementTable({
  statement,
  closed,
  whole = false,
  lit = NONE,
  onOpen,
  onNear,
}: {
  statement: Statement
  closed: boolean
  /** every question stands open to its claims, and there is no key that folds anything */
  whole?: boolean
  /** the claims whose change is pointed at beside the statement */
  lit?: ReadonlySet<string>
  onOpen: (claim: string) => void
  onNear?: ((claim: string | null) => void) | undefined
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const turn = useCallback(
    (id: string) =>
      setOpen((was) => {
        const next = new Set(was)
        if (!next.delete(id)) next.add(id)
        return next
      }),
    [],
  )
  const { sections, fullCents } = statement
  const folds = statement.folds && !whole
  // one key for everything the page folds: the groups where those are what is
  // folded, and otherwise the questions
  const keys = sections.flatMap((section) =>
    section.rows.flatMap((row) =>
      folds
        ? row.kind === 'group' && row.depth === 0
          ? [row.id]
          : []
        : row.kind === 'item' && row.claims.length > 0
          ? [row.id]
          : [],
    ),
  )
  const anyShut = keys.some((key) => !open.has(key))
  return (
    <div data-testid="statement">
      <div {...stylex.props(styles.head)}>
        {whole ? (
          <span {...stylex.props(styles.name)}>{m.score_statement()}</span>
        ) : keys.length === 0 ? (
          <span />
        ) : (
          <button
            type="button"
            data-testid="statement-turn"
            onClick={() => setOpen(new Set(anyShut ? keys : []))}
            {...stylex.props(styles.all)}
          >
            {anyShut ? (
              <ChevronsUpDownIcon aria-hidden {...stylex.props(styles.allGlyph)} />
            ) : (
              <ChevronsDownUpIcon aria-hidden {...stylex.props(styles.allGlyph)} />
            )}
            {(anyShut ? m.score_openAll : m.score_foldAll)()}
          </button>
        )}
        <span {...stylex.props(styles.end)}>{m.score_colClaim()}</span>
        <span {...stylex.props(styles.end)}>{m.score_colItem()}</span>
        <span {...stylex.props(styles.end)}>{m.score_colGroup()}</span>
      </div>
      {sections.map((section) => {
        const shut = folds && section.id !== null && !open.has(section.id)
        return (
          <section
            key={section.id ?? 'loose'}
            {...(section.id === null ? {} : { id: placeOf(section.id) })}
            {...stylex.props(styles.section, folds && styles.folded)}
          >
            {section.rows.map((row, index) => {
              if (row.kind === 'group')
                return shut && index > 0 ? null : (
                  <GroupLine
                    key={`group:${row.id}`}
                    row={row}
                    open={!shut}
                    onTurn={folds && row.depth === 0 ? () => turn(row.id) : undefined}
                  />
                )
              if (shut) return null
              return row.kind === 'cut' ? (
                <CutLine key={`cut:${row.id}`} row={row} />
              ) : (
                <ItemLine
                  key={`item:${row.id}`}
                  row={row}
                  open={whole || open.has(row.id)}
                  closed={closed}
                  lit={row.claims.find((claim) => lit.has(claim.id))?.id ?? null}
                  onTurn={whole ? undefined : turn}
                  onOpen={onOpen}
                  onNear={onNear}
                />
              )
            })}
          </section>
        )
      })}
      {statement.limit !== null && <CutLine row={statement.limit} whole />}
      <div data-testid="statement-total" {...stylex.props(styles.total)}>
        <span>{m.result_grandTotal()}</span>
        <span>
          {points(statement.totalCents / 100)}
          {fullCents !== null && (
            <span {...stylex.props(styles.of)}>
              {m.mine_outOf({ cap: points(fullCents / 100) })}
            </span>
          )}
        </span>
      </div>
    </div>
  )
}
