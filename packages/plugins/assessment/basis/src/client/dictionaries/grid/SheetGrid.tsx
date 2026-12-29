import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { columnProperty } from '@qualy/ui/use-column-widths'
import { type Cells, mainColumn } from '../../../dictionaries/columns.ts'
import type { Sheet } from '../sheet/state.ts'
import type { GridActs } from './acts.ts'
import { type Choice, nextLine, type Spot } from './choice.ts'
import { GridHead } from './GridHead.tsx'
import { GridRow } from './GridRow.tsx'
import { HangingWindow } from './HangingWindow.tsx'
import { NUMBERS, SPARE } from './measures.ts'
import { sheetStyles as g } from './styles.ts'
import { useCursor } from './use-cursor.ts'
import { useHand } from './use-hand.ts'
import { useVisible } from './use-visible.ts'
import { heightsOf, isWhole, type Line, type View } from './view.ts'
import { widthsOf } from './widths.ts'
import { Writer } from './Writer.tsx'
import * as m from '#messages'

// A list as a sheet: every cell of it may be chosen, written in, filled,
// copied and pasted over, by hand and by the keys everybody knows from other
// sheets. Only the rows in sight are drawn, however long the list is.

/** how wide the columns are: what each is by itself, or as somebody made it */
const useWidths = (sheet: Sheet, main: string, table: string) => {
  const { columns, rows } = sheet
  // told by the rows there were as the columns came: nothing moves while somebody writes
  const many = rows.length
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const natural = useMemo(() => widthsOf(columns, rows, main), [columns, main, many])
  return useMemo(() => {
    const all = columns.map(
      ({ key }) =>
        [key, `var(${columnProperty(table, key)}, ${String(natural.get(key) ?? 0)}px)`] as const,
    )
    return {
      // the one the rows are known by takes whatever is left
      each: new Map(all.filter(([key]) => key !== main)),
      least: `calc(${[`${String(NUMBERS + SPARE)}px`, ...all.map(([, width]) => width)].join(' + ')})`,
    }
  }, [columns, natural, table, main])
}

export function SheetGrid({
  name,
  table,
  sheet,
  lines,
  wanting,
  view,
  choice,
  onChoice,
  reveal = null,
  acts,
  ghosts,
  hint,
  foot,
}: {
  readonly name: string
  /** under which the widths of its columns are kept */
  readonly table: string
  readonly sheet: Sheet
  /** what is in sight of it, in its order */
  readonly lines: readonly Line[]
  /** the columns whose empty cells are pointed out */
  readonly wanting: ReadonlySet<string>
  readonly view: View
  readonly choice: Choice | null
  readonly onChoice: (choice: Choice | null) => void
  /** a cell to be brought into sight, with the hand put to it; again with every turn */
  readonly reveal?: { readonly spot: Spot; readonly turn: number } | null
  readonly acts?: GridActs | undefined
  /** what some cells would say, by the keys of their rows, while that is only looked at */
  readonly ghosts?: ReadonlyMap<string, Cells> | undefined
  /** what is said in the first cell of a list with nothing in it */
  readonly hint?: ReactNode
  /** what stands under it, told which of its lines are the first and the last in sight */
  readonly foot?: ((first: number, last: number) => ReactNode) | undefined
}) {
  const { columns, rows } = sheet
  const seat = useRef<HTMLDivElement>(null)
  const own = useRef<HTMLTableElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const heights = useMemo(() => heightsOf(lines), [lines])
  const footed = acts !== undefined && isWhole(view)
  const { from, to, first, last } = useVisible(seat, lines.length, heights, {
    exact: foot !== undefined,
    footed,
  })
  const main = useMemo(
    () =>
      mainColumn(
        columns,
        rows.slice(0, 50).map(({ cells }) => cells),
      )?.key ?? '',
    [columns, rows],
  )
  const widths = useWidths(sheet, main, table)
  const cursor = useCursor(
    { seat, own, box },
    { sheet, lines, heights, main, footed, choice, onChoice, acts },
  )
  const { drawn, ...hand } = useHand(cursor, main)
  const { block, hanging, places, setHanging } = cursor

  // the same for as long as the grid is there: no head is drawn anew for a cell that changed
  const latest = useRef(cursor)
  latest.current = cursor
  const onMenu = useCallback((column: string) => {
    const head = own.current?.querySelector(`[data-column="${CSS.escape(column)}"]`)
    const place = head ? latest.current.seatOf(head) : null
    if (place !== null) latest.current.setHanging({ about: 'column', column, seat: place })
  }, [])

  const revealed = useRef(0)
  useEffect(() => {
    if (reveal === null || revealed.current === reveal.turn) return
    const line = places.get(reveal.spot.row)
    if (line === undefined) return
    revealed.current = reveal.turn
    const { show, focus } = latest.current
    show(
      line,
      columns.findIndex(({ key }) => key === reveal.spot.column),
    )
    focus()
  }, [reveal, places, columns])
  // a list that is only begun has the hand at its first cell
  useEffect(() => {
    if (latest.current.choice !== null && latest.current.acts !== undefined) latest.current.focus()
  }, [])

  const chosen = block ?? { top: -1, bottom: -1, left: -1, right: -1 }
  const several = chosen.top !== chosen.bottom || chosen.left !== chosen.right
  const wholeColumns = choice?.whole === 'columns'
  const over = heights.topOf(from)
  const under = heights.whole - heights.topOf(to)
  const wide = columns.length + 2
  const corner = drawn === null ? null : cursor.cellAt(drawn.line, chosen.right)
  const told = corner === null ? null : cursor.seatOf(corner)
  return (
    <>
      <div
        ref={seat}
        data-testid="dictionary-grid"
        tabIndex={choice === null ? 0 : -1}
        onFocus={(event) => {
          if (event.target !== event.currentTarget || block !== null) return
          // reached by the keys, it begins at its first cell
          const line = nextLine(lines, -1, 1)
          if (line === null || !event.currentTarget.matches(':focus-visible')) return
          cursor.goTo(line, 0)
          cursor.focus()
        }}
        onPointerDown={hand.onPointerDown}
        onClick={hand.onClick}
        onDoubleClick={hand.onDoubleClick}
        onContextMenu={hand.onContextMenu}
        {...stylex.props(g.scroll)}
      >
        <table
          ref={own}
          role="grid"
          aria-label={name}
          aria-rowcount={lines.length + 1}
          aria-colcount={columns.length + 1}
          aria-multiselectable
          aria-readonly={acts === undefined || undefined}
          {...stylex.props(g.table, g.wide(widths.least))}
        >
          <GridHead
            table={table}
            own={own}
            columns={columns}
            main={main}
            widths={widths.each}
            sort={view.sort}
            from={wholeColumns ? chosen.left : -1}
            to={wholeColumns ? chosen.right : -1}
            writable={acts !== undefined}
            removes={acts?.onRemove !== undefined}
            onMenu={acts === undefined ? undefined : onMenu}
            onAdd={acts?.onAddColumn}
          />
          <tbody>
            {over > 0 && (
              <tr aria-hidden style={{ height: over }}>
                <td colSpan={wide} />
              </tr>
            )}
            {lines.slice(from, to).map((line, n) => {
              const at = from + n
              if (!('row' in line)) {
                return (
                  <tr key={line.key} role="row" data-testid="dictionary-group">
                    <td role="gridcell" {...stylex.props(g.band, g.number)} />
                    <th
                      colSpan={wide - 1}
                      scope="colgroup"
                      role="rowheader"
                      {...stylex.props(g.band)}
                    >
                      {line.band || m.rows_unnamed()}
                      <span {...stylex.props(g.bandNote)}>
                        {line.same
                          ? m.rows_twins({ count: line.many })
                          : m.rows_many({ count: line.many })}
                      </span>
                    </th>
                  </tr>
                )
              }
              const { row, number } = line
              const inside = at >= chosen.top && at <= chosen.bottom
              return (
                <GridRow
                  key={row.key}
                  row={row}
                  number={number}
                  at={at}
                  columns={columns}
                  main={main}
                  wanting={wanting}
                  from={inside ? chosen.left : -1}
                  to={inside ? chosen.right : -1}
                  top={at === chosen.top}
                  bottom={at === chosen.bottom}
                  whole={inside && choice?.whole === 'rows'}
                  several={several}
                  handle={
                    acts !== undefined &&
                    cursor.writing === null &&
                    choice?.whole === undefined &&
                    at === chosen.bottom
                  }
                  writable={acts !== undefined}
                  ghost={drawn?.cells.get(row.key) ?? ghosts?.get(row.key)}
                  compared={view.filter === 'changed'}
                  onRemove={acts?.onRemove}
                />
              )
            })}
            {under > 0 && (
              <tr aria-hidden style={{ height: under }}>
                <td colSpan={wide} />
              </tr>
            )}
          </tbody>
          {footed && (
            <tfoot>
              <tr role="row">
                <td role="gridcell" {...stylex.props(g.foot, g.number, g.footNumber)}>
                  <PlusIcon aria-hidden {...stylex.props(g.plus)} />
                </td>
                <td role="gridcell" colSpan={wide - 1} {...stylex.props(g.foot)}>
                  <button
                    type="button"
                    data-testid="dictionary-row-add"
                    onClick={acts.onAdd}
                    {...stylex.props(g.add)}
                  >
                    {m.rows_add()}
                  </button>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        {hint}
        <Writer cursor={cursor} name={name} main={main} whole={isWhole(view)} />
        {hanging !== null && acts !== undefined && (
          <HangingWindow
            hanging={hanging}
            acts={acts}
            onClose={() => {
              setHanging(null)
              cursor.focus()
            }}
          />
        )}
        {drawn !== null && told !== null && (
          <span
            role="status"
            style={{ top: told.top + told.height + 8, left: told.left + told.width - 4 }}
            {...stylex.props(g.told)}
          >
            {m.rows_drawing({ count: drawn.many })}
          </span>
        )}
      </div>
      {foot?.(first, last)}
    </>
  )
}
