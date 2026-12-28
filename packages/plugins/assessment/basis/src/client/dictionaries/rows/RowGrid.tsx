import { type MouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { blockOf } from '@qualy/ui/clipboard-table'
import { ColumnEdge } from '@qualy/ui/column-edge'
import { columnProperty } from '@qualy/ui/use-column-widths'
import { useStands, waveAt, Words } from '@qualy/ui/outline'
import { BoxEditor, type Move, PickEditor } from '@qualy/web-table/cell-editor'
import { useGridCursor } from '@qualy/web-table/grid-cursor'
import { GridSeat } from '@qualy/web-table/grid-seat'
import { gridStyles as g } from '@qualy/web-table/grid-styles'
import type { Cells } from '../../../dictionaries/columns.ts'
import type { DictionaryColumn, DictionaryRow } from '../../api.ts'
import { Tag } from '../../kit/Tag.tsx'
import { KIND, roleWords } from '../../words/dictionary-words.ts'
import { GridLine } from './GridLine.tsx'
import { NUMBERS, rowStyles as r } from './row-styles.ts'
import { sameWidths, widthsOf } from './widths.ts'
import * as m from '#messages'

// The rows of a dictionary as a table that is written in: a cell is words
// until it is pressed or reached, and then a box laid over them. What is
// written goes on its way as the hand leaves the cell; a new row is written
// from end to end first, and goes as one.

export interface RowEditing {
  readonly onWrite: (row: DictionaryRow, cells: Cells) => void
  /** adds rows at the end; whoever is asked says so once they are there */
  readonly onAdd: (rows: readonly Cells[]) => void
  readonly picked: ReadonlySet<string>
  readonly onPick: (keys: readonly string[], on: boolean) => void
}

/** a choice that empties the cell: a list has no use for a choice without a name */
const NONE = '\u0000'
/** the row that is being written and is nobody's yet */
const FRESH = 'fresh-'

const styles = stylex.create({
  // how wide the table is told by, for its columns to share out what is left
  room: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    containerType: 'inline-size',
  },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
  dim: { opacity: 0.55, transitionProperty: 'opacity', transitionDuration: '160ms' },
  // the way to choose the whole page waits until the head is pointed at
  pick: {
    display: 'grid',
    placeItems: 'center',
    opacity: { default: 0, ':hover': 1, ':focus-within': 1 },
  },
  picking: { opacity: 1 },
})

const picksOf = (
  column: DictionaryColumn,
): readonly { readonly value: string; readonly label: string }[] | null => {
  const none = { value: NONE, label: m.rows_empty() }
  if (column.kind === 'flag') {
    return [{ value: 'true', label: m.rows_yes() }, { value: 'false', label: m.rows_no() }, none]
  }
  return column.kind === 'choice'
    ? [...(column.options ?? []).map((value) => ({ value, label: value })), none]
    : null
}

export function RowGrid({
  dictionaryId,
  columns,
  rows,
  stale = false,
  long = false,
  adding,
  onAdding,
  editing,
}: {
  readonly dictionaryId: string
  /** missing for as long as they are on their way */
  readonly columns: readonly DictionaryColumn[] | undefined
  readonly rows: readonly DictionaryRow[] | undefined
  /** another page of them is on its way */
  readonly stale?: boolean
  /** the numbers of some of the rows have five figures */
  readonly long?: boolean
  /** a new row is being written under the others */
  readonly adding: boolean
  readonly onAdding: (on: boolean) => void
  /** missing where nothing may be changed */
  readonly editing?: RowEditing | undefined
}) {
  if (columns === undefined || rows === undefined) return <Waiting />
  return (
    <Grid
      key={columns.map(({ key }) => key).join(' ')}
      dictionaryId={dictionaryId}
      columns={columns}
      rows={rows}
      stale={stale}
      long={long}
      adding={adding}
      onAdding={onAdding}
      editing={editing}
    />
  )
}

function Grid({
  dictionaryId,
  columns,
  rows,
  stale,
  long,
  adding,
  onAdding,
  editing,
}: {
  readonly dictionaryId: string
  readonly columns: readonly DictionaryColumn[]
  readonly rows: readonly DictionaryRow[]
  readonly stale: boolean
  readonly long: boolean
  readonly adding: boolean
  readonly onAdding: (on: boolean) => void
  readonly editing: RowEditing | undefined
}) {
  const table = `dictionary-${dictionaryId}`
  const [kept, setKept] = useState<ReadonlyMap<string, number>>(() => new Map())
  const widths = useMemo(() => widthsOf(columns, rows, kept), [columns, rows, kept])
  if (!sameWidths(widths, kept)) setKept(widths)
  const whole = [...widths.values()].reduce((sum, width) => sum + width, 0)
  /** as wide as it was left, or as it is by itself with its share of the room there is */
  const widthOf = (key: string) => {
    const own = widths.get(key) ?? 0
    const share = `calc((100cqi - ${NUMBERS}) * ${(own / Math.max(1, whole)).toFixed(5)})`
    return `var(${columnProperty(table, key)}, max(${String(own)}px, ${share}))`
  }

  // ---- the row that is being written ----
  const [turn, setTurn] = useState(0)
  const [fresh, setFresh] = useState<Cells>({})
  const freshKey = `${FRESH}${String(turn)}`
  const nameKey = columns.find(({ role }) => role === 'name')?.key ?? columns[0]?.key ?? ''
  const freshRow: DictionaryRow = {
    key: freshKey,
    // it comes to stand after the last one there is
    number: (rows.at(-1)?.number ?? 0) + 1,
    revision: 0,
    cells: fresh,
    odd: [],
    change: null,
  }

  const keys = useMemo(() => rows.map(({ key }) => key), [rows])
  const columnKeys = useMemo(() => columns.map(({ key }) => key), [columns])
  const rowOf = (key: string) => (key === freshKey ? freshRow : rows.find((row) => row.key === key))
  const textOf = (row: string, column: string) => rowOf(row)?.cells[column] ?? ''
  const cursor = useGridCursor({
    rows: editing === undefined ? [] : adding ? [...keys, freshKey] : keys,
    columns: columnKeys,
    textOf,
    stays: useMemo(() => [nameKey], [nameKey]),
  })
  const { at, own } = cursor

  /** what is typed and has not left its cell */
  const typed = useRef<{ row: string; column: string; text: string } | null>(null)
  const write = (key: string, cells: Cells) => {
    if (key === freshKey) return setFresh((before) => ({ ...before, ...cells }))
    const row = rows.find((one) => one.key === key)
    if (row !== undefined) editing?.onWrite(row, cells)
  }
  /** what was typed is written; it answers with the new row as it stands with that */
  const settle = (): Cells => {
    const now = typed.current
    typed.current = null
    if (now === null) return fresh
    const text = now.text.trim()
    if (text !== textOf(now.row, now.column)) write(now.row, { [now.column]: text })
    return now.row === freshKey ? { ...fresh, [now.column]: text } : fresh
  }
  /** the new row goes, where anything is written in it */
  const send = (cells: Cells): boolean => {
    const said = Object.fromEntries(Object.entries(cells).filter(([, cell]) => cell !== ''))
    setFresh({})
    setTurn((before) => before + 1)
    if (Object.keys(said).length === 0) return false
    editing?.onAdd([said])
    return true
  }

  // a new row is begun with its name
  const began = useRef(false)
  useEffect(() => {
    if (!adding) {
      began.current = false
    } else if (!began.current) {
      began.current = true
      cursor.goTo({ row: freshKey, column: nameKey, pressed: false })
    }
    // only as it is asked for, and not as the cursor moves on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, freshKey])

  const onMove = (way: Move): boolean => {
    const cells = settle()
    if (at?.row !== freshKey) return cursor.move(way)
    // Enter ends the new row wherever the hand is in it, and begins the next one
    if (way === 'enter') {
      const sent = send(cells)
      if (!sent) onAdding(false)
      cursor.goTo(
        sent ? { row: `${FRESH}${String(turn + 1)}`, column: nameKey, pressed: false } : null,
      )
      return true
    }
    const moved = cursor.move(way)
    if (moved && (way === 'up' || way === 'enter-back')) {
      send(cells)
      onAdding(false)
    }
    return moved
  }
  const onLeave = (row: string, column: string) => {
    const cells = settle()
    cursor.leave(row, column)
    if (row !== freshKey) return
    send(cells)
    onAdding(false)
  }
  /** a press on another cell leaves the one that is written in, and maybe the new row */
  const onMouseDown = (event: MouseEvent) => {
    const cell =
      event.target instanceof Element ? event.target.closest<HTMLElement>('td[data-cell]') : null
    const row = cell?.parentElement?.dataset['row']
    if (at !== null && cell !== null && (row !== at.row || cell.dataset['cell'] !== at.column)) {
      const cells = settle()
      if (at.row === freshKey && row !== freshKey) {
        send(cells)
        onAdding(false)
      }
    }
    cursor.onMouseDown(event)
  }

  const editorOf = (row: DictionaryRow, column: DictionaryColumn): ReactNode => {
    const picks = picksOf(column)
    const shared = {
      value: textOf(row.key, column.key),
      label: m.rows_cell({
        row: row.cells[nameKey] || m.rows_new(),
        column: column.name,
      }),
      wrong: false,
      onMove,
      onGiveUp: () => {
        typed.current = null
        if (row.key === freshKey && Object.values(fresh).every((cell) => cell === '')) {
          onAdding(false)
        }
        cursor.giveUp()
      },
      onLeave: () => onLeave(row.key, column.key),
    }
    const id = `${row.key}/${column.key}`
    return picks === null ? (
      <BoxEditor
        key={id}
        {...shared}
        numeric={column.kind === 'number'}
        day={column.kind === 'date'}
        onWrite={(text) => {
          typed.current = { row: row.key, column: column.key, text }
        }}
      />
    ) : (
      <PickEditor
        key={id}
        {...shared}
        picks={picks}
        pressed={at?.pressed === true}
        onWrite={(value) => write(row.key, { [column.key]: value === NONE ? '' : value })}
      />
    )
  }

  const shown = adding && editing !== undefined ? [...rows, freshRow] : rows
  const picked = editing?.picked
  const picking = (picked?.size ?? 0) > 0
  const all = rows.length > 0 && rows.every(({ key }) => picked?.has(key) === true)
  const some = rows.some(({ key }) => picked?.has(key) === true)
  const pickRows = editing?.onPick
  const onPick = useMemo(
    () => (pickRows === undefined ? undefined : (key: string, on: boolean) => pickRows([key], on)),
    [pickRows],
  )
  return (
    <div {...stylex.props(styles.room)}>
      <GridSeat
        cursor={cursor}
        testId="dictionary-rows"
        reachable={editing !== undefined && rows.length > 0}
        onPaste={(event) => {
          if (at === null || editing === undefined) return
          const block = blockOf(event.clipboardData)
          // words for one cell are the box's own to take
          if (block.length === 1 && block[0]!.length === 1) return
          event.preventDefault()
          typed.current = null
          const across = columnKeys.indexOf(at.column)
          const cellsOf = (line: readonly string[]): Cells =>
            Object.fromEntries(
              line.flatMap((cell, n) => {
                const key = columnKeys[across + n]
                return key === undefined ? [] : [[key, cell.trim()] as const]
              }),
            )
          const down = at.row === freshKey ? rows.length : keys.indexOf(at.row)
          const beyond: Cells[] = []
          for (const [n, line] of block.entries()) {
            const row = rows[down + n]
            if (row === undefined) beyond.push(cellsOf(line))
            else editing.onWrite(row, cellsOf(line))
          }
          const said = beyond.filter((cells) => Object.values(cells).some((cell) => cell !== ''))
          if (said.length > 0) editing.onAdd(said)
          if (at.row === freshKey) {
            setFresh({})
            onAdding(false)
          }
          cursor.goTo(null)
        }}
      >
        {() => (
          <table
            ref={own}
            aria-label={m.rows_title()}
            aria-busy={stale || undefined}
            onMouseDown={onMouseDown}
            {...stylex.props(g.table, r.table, long && r.long, stale && styles.dim)}
          >
            <thead>
              <tr>
                <th scope="col" {...stylex.props(g.head, r.head, r.number, r.headNumber)}>
                  {editing !== undefined && rows.length > 0 && (
                    <span {...stylex.props(styles.pick, picking && styles.picking)}>
                      <Checkbox
                        aria-label={m.rows_pickPage()}
                        checked={all ? true : some ? 'indeterminate' : false}
                        onCheckedChange={(on) => editing.onPick(keys, on)}
                      />
                    </span>
                  )}
                </th>
                {columns.map((column) => {
                  const [word, Glyph] = KIND[column.kind]
                  const role = roleWords(column.role)
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      data-column={column.key}
                      {...stylex.props(
                        g.head,
                        r.head,
                        g.sized(widthOf(column.key), 'none'),
                        column.role === 'name' && [r.name, r.headName],
                      )}
                    >
                      <span
                        title={column.name}
                        {...stylex.props(r.headIn, column.kind === 'number' && r.headEnd)}
                      >
                        <Glyph role="img" aria-label={word()} {...stylex.props(r.headGlyph)} />
                        <span {...stylex.props(r.headWord)}>{column.name}</span>
                        {role !== '' && role !== column.name && <Tag tone="line">{role}</Tag>}
                      </span>
                      <ColumnEdge
                        table={table}
                        own={own}
                        column={column.key}
                        side="end"
                        alone
                        label={m.rows_widthOf({ name: column.name })}
                        hint={m.rows_widthHint()}
                      />
                    </th>
                  )
                })}
                <th aria-hidden {...stylex.props(g.head, r.head, r.spare)} />
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const here = at?.row === row.key ? at.column : null
                const column = here === null ? undefined : columns.find(({ key }) => key === here)
                return (
                  <GridLine
                    key={row.key}
                    row={row}
                    columns={columns}
                    here={here}
                    editor={column === undefined ? null : editorOf(row, column)}
                    writable={editing !== undefined}
                    picked={picked?.has(row.key) === true}
                    picking={picking}
                    onPick={row.key === freshKey ? undefined : onPick}
                  />
                )
              })}
            </tbody>
          </table>
        )}
      </GridSeat>
    </div>
  )
}

const LINES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const WAITS = [
  [62, 48, 54],
  [74, 60, 40],
  [50, 66, 46],
] as const

/** the table before anybody knows its columns */
function Waiting() {
  useStands()
  return (
    <div aria-hidden {...stylex.props(g.scroll)}>
      <table {...stylex.props(g.table, r.table, styles.waits)}>
        <thead>
          <tr>
            <th {...stylex.props(g.head, r.head)} style={{ width: NUMBERS }} />
            {[220, 180, 170, undefined].map((width, at) => (
              <th
                key={at}
                {...stylex.props(g.head, r.head)}
                style={width === undefined ? {} : { width }}
              >
                {at < 3 && <Words w={[58, 34, 52][at]!} />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LINES.map((line) => (
            <tr key={line} {...stylex.props(waveAt(line))}>
              <td {...stylex.props(g.cell, r.cell)} />
              {[0, 1, 2, 3].map((at) => (
                <td key={at} {...stylex.props(g.cell, r.cell)}>
                  {at < 3 && <Words w={`${String(WAITS[at]![line % 3]!)}%`} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
