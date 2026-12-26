import * as stylex from '@stylexjs/stylex'
import { PopoverContent } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { TableOrder } from '../../claims-table/columns.ts'
import type { Column, Facts } from './column.ts'
import { ColumnChoices } from './ColumnChoices.tsx'
import type { ColumnWords } from './use-column-words.ts'
import type { TableMoves } from './use-place.ts'
import * as m from '#messages'

// Everything one column can be asked: only some of what it holds, the claims
// in its order, and to be left out.

const styles = stylex.create({
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  foot: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 4,
    padding: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  act: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    height: 34,
    borderRadius: 8,
    fontSize: 13,
    textAlign: 'center',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  whole: { flexBasis: '100%' },
  actOn: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
})

export function ColumnWindow({
  column,
  facts,
  moved,
  order,
  moves,
  words,
  onHide,
  onReset,
  onDone,
}: {
  column: Column
  facts: Facts
  /** how many of the claims were determined as something else than was filed; none where that cannot be */
  moved?: number | undefined
  order: TableOrder
  moves: TableMoves
  words: ColumnWords
  onHide?: (() => void) | undefined
  onReset?: (() => void) | undefined
  onDone: () => void
}) {
  const put = (down: boolean) => {
    moves.go({ sort: { column: column.key, down } })
    onDone()
  }
  const here = (down: boolean) => order.column === column.key && order.down === down
  return (
    <PopoverContent
      aria-label={column.name}
      align="start"
      width={332}
      fitViewport
      xstyle={styles.window}
    >
      <ColumnChoices column={column} facts={facts} moved={moved} moves={moves} words={words} />
      <div {...stylex.props(styles.foot)}>
        {[false, true].map((down) => (
          <button
            key={String(down)}
            type="button"
            aria-pressed={here(down)}
            onClick={() => put(down)}
            {...stylex.props(styles.act, here(down) && styles.actOn)}
          >
            {column.orders?.[down ? 1 : 0] ?? (down ? m.table_descending : m.table_ascending)()}
          </button>
        ))}
        {onHide !== undefined && (
          <button
            type="button"
            onClick={() => {
              onHide()
              onDone()
            }}
            {...stylex.props(styles.act)}
          >
            {m.table_hide()}
          </button>
        )}
        {onReset !== undefined && (
          <button
            type="button"
            onClick={() => {
              onReset()
              onDone()
            }}
            {...stylex.props(styles.act, styles.whole)}
          >
            {m.table_widthReset()}
          </button>
        )}
      </div>
    </PopoverContent>
  )
}
