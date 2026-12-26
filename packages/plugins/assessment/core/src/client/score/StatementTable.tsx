import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { points } from '../claims/words.ts'
import type { StatementFolds } from './folds.ts'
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
  // brought to from the band over the statement, it stands at the top of what scrolls
  section: { scrollMarginBlockStart: 0, paddingBlockEnd: { default: 22, [breakpoints.phone]: 14 } },
  folded: { paddingBlockEnd: 0 },
  between: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  total: {
    display: 'grid',
    minHeight: 60,
    alignItems: 'center',
    gridTemplateColumns: { default: at.columns, [breakpoints.phone]: at.phone },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontSize: 16,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  sum: { gridColumnStart: { default: '3', [breakpoints.phone]: '2' }, textAlign: 'end' },
  of: { paddingInlineStart: 5, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
})

const NONE: ReadonlySet<string> = new Set()

export function StatementTable({
  statement,
  closed,
  folding,
  lit = NONE,
  onOpen,
  onNear,
}: {
  statement: Statement
  closed: boolean
  /**
   * What stands open, on a page that keeps it. Without, every question stands
   * open to its claims, nothing folds, and the total is written under it.
   */
  folding?: StatementFolds
  /** the claims whose change is pointed at beside the statement */
  lit?: ReadonlySet<string>
  onOpen: (claim: string) => void
  onNear?: ((claim: string | null) => void) | undefined
}) {
  const { sections, fullCents } = statement
  const whole = folding === undefined
  const away = folding?.shut ?? NONE
  const turn = folding?.turn
  const folds = statement.folds && !whole
  return (
    <div data-testid="statement">
      {sections.map((section, index) => {
        const shut = folds && section.id !== null && away.has(section.id)
        return (
          <section
            key={section.id ?? 'loose'}
            {...(section.id === null ? {} : { id: placeOf(section.id) })}
            {...stylex.props(styles.section, folds && styles.folded, index > 0 && styles.between)}
          >
            {section.rows.map((row, line) => {
              if (row.kind === 'group')
                return shut && line > 0 ? null : (
                  <GroupLine
                    key={`group:${row.id}`}
                    row={row}
                    open={!shut}
                    held={!whole}
                    onTurn={folds && row.depth === 0 ? () => turn?.(row.id) : undefined}
                  />
                )
              if (shut) return null
              return row.kind === 'cut' ? (
                <CutLine key={`cut:${row.id}`} row={row} />
              ) : (
                <ItemLine
                  key={`item:${row.id}`}
                  row={row}
                  open={!away.has(row.id)}
                  closed={closed}
                  lit={row.claims.find((claim) => lit.has(claim.id))?.id ?? null}
                  onTurn={turn}
                  onOpen={onOpen}
                  onNear={onNear}
                />
              )
            })}
          </section>
        )
      })}
      {statement.limit !== null && <CutLine row={statement.limit} whole />}
      {whole && (
        <div data-testid="statement-total" {...stylex.props(styles.total)}>
          <span>{m.result_grandTotal()}</span>
          <span {...stylex.props(styles.sum)}>{points(statement.totalCents / 100)}</span>
          {fullCents !== null && (
            <span {...stylex.props(styles.of)}>
              {m.mine_outOf({ cap: points(fullCents / 100) }).trim()}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
