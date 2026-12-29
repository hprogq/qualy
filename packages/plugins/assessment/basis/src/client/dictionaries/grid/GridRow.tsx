import { memo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { type Cells, type Column, fit } from '../../../dictionaries/columns.ts'
import { cellWords, KIND } from '../../words/dictionary-words.ts'
import { changeOf, oddIn } from '../sheet/findings.ts'
import type { Row } from '../sheet/state.ts'
import { sheetStyles as g } from './styles.ts'
import * as m from '#messages'

/** longer than this a word may be cut, and is said in full to whoever points at it */
const LONG = 12

/** what stands in a cell as its column reads it */
const read = (column: Column, cell: string): string =>
  cellWords(column, column.kind === 'text' ? cell : fit(column.kind, cell, column.options).value)

export interface RowProps {
  readonly row: Row
  readonly number: number
  /** which line of the view it is */
  readonly at: number
  readonly columns: readonly Column[]
  /** the column the rows are known by */
  readonly main: string
  /** the columns whose empty cells are pointed out */
  readonly wanting: ReadonlySet<string>
  /** which of its cells are chosen, by their places; below nothing for none */
  readonly from: number
  readonly to: number
  /** the block begins or ends with this row */
  readonly top: boolean
  readonly bottom: boolean
  /** the whole row is chosen by its number */
  readonly whole: boolean
  /** there is more than one cell in the block, and its ground says which they are */
  readonly several: boolean
  /** the block may be drawn on from its last cell */
  readonly handle: boolean
  readonly writable: boolean
  /** what some of its cells would say, while that is only looked at */
  readonly ghost?: Cells | undefined
  /** what it said in the edition in force is said beside what it says now */
  readonly compared: boolean
  /** takes the row away, where that is done from the row itself */
  readonly onRemove?: ((key: string) => void) | undefined
}

/** one row of a list, a cell to each of its columns */
export const GridRow = memo(function GridRow({
  row,
  number,
  at,
  columns,
  main,
  wanting,
  from,
  to,
  top,
  bottom,
  whole,
  several,
  handle,
  writable,
  ghost,
  compared,
  onRemove,
}: RowProps) {
  const { key, cells, offered, was } = row
  const odd = oddIn(columns, row)
  const change = compared ? changeOf(columns, row) : null
  const added = change === 'added'
  const says = columns.some((column) => (cells[column.key] ?? '') !== '')
  return (
    <tr
      role="row"
      aria-rowindex={at + 2}
      data-line={at}
      data-row={key}
      data-testid="dictionary-row"
      data-change={change ?? undefined}
    >
      <th
        scope="row"
        role="rowheader"
        data-number=""
        {...stylex.props(g.cell, g.number, added && g.freshNumber, whole && g.chosen)}
      >
        {m.rail_many({ count: number })}
      </th>
      {columns.map((column, place) => {
        const cell = cells[column.key] ?? ''
        const words = read(column, cell)
        const chosen = place >= from && place <= to
        const ahead = ghost?.[column.key]
        const drawn = ahead !== undefined && ahead !== cell
        const other = offered?.[column.key]
        const before = change === 'changed' ? (was?.[column.key] ?? '') : cell
        const strange = odd.has(column.key)
        return (
          <td
            key={column.key}
            role="gridcell"
            aria-selected={chosen}
            aria-colindex={place + 2}
            data-cell={place}
            data-of={column.key}
            data-odd={strange || undefined}
            data-blank={(cell === '' && says) || undefined}
            data-clash={other !== undefined || undefined}
            title={
              strange
                ? m.rows_odd({ words, kind: KIND[column.kind][0]() })
                : words.length > LONG
                  ? words
                  : undefined
            }
            {...stylex.props(
              g.cell,
              !writable && g.read,
              column.key === main && g.main,
              column.kind === 'number' && g.end,
              column.kind === 'flag' && words === m.rows_no() && g.quiet,
              added && g.fresh,
              cell === '' && says && wanting.has(column.key) && g.wanting,
              (strange || before !== cell) && g.odd,
              other !== undefined && g.clash,
              chosen && several && g.chosen,
              chosen && top && g.top,
              chosen && bottom && g.bottom,
              chosen && place === from && g.start,
              chosen && place === to && g.finish,
              // what it would say is said in it already, faintly
              ahead !== undefined && !wanting.has(column.key) && g.chosen,
              drawn && g.quiet,
            )}
          >
            {drawn ? (
              read(column, ahead)
            ) : other !== undefined ? (
              <span {...stylex.props(g.two)}>
                <span {...stylex.props(g.word, g.quiet)}>{words}</span>
                <ArrowRightIcon
                  role="img"
                  aria-label={m.rows_offered()}
                  {...stylex.props(g.arrow)}
                />
                <span {...stylex.props(g.word, g.strong)}>{read(column, other)}</span>
              </span>
            ) : before !== cell ? (
              <>
                {before !== '' && <del {...stylex.props(g.was)}>{read(column, before)}</del>}
                {words}
              </>
            ) : (
              words
            )}
            {handle && place === to && (
              <span data-handle="" title={m.rows_drawHint()} {...stylex.props(g.handle)} />
            )}
          </td>
        )
      })}
      <td {...stylex.props(g.cell, g.spare, added && g.fresh, onRemove !== undefined && g.act)}>
        {onRemove !== undefined && (
          <Button variant="ghost" size="xs" onClick={() => onRemove(key)}>
            {m.rows_remove()}
          </Button>
        )}
      </td>
    </tr>
  )
})
