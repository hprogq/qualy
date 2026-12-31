'use client'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { blockOf, type Block } from '@qualy/ui/clipboard-table'
import { toast } from '@qualy/ui/toast'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import {
  LOOKUP_REF,
  TABLE_AXES_MOST,
  TABLE_COLUMNS_MOST,
  TABLE_ROWS_MOST,
  tableOf,
  type ScoreTable,
} from '../../scoring/score-table.ts'
import type { CalculatorEditorContext } from '../../surfaces.ts'
import { ConditionActs, OptionActs } from './table/Acts.tsx'
import { TableHand } from './table/TableHand.tsx'
import {
  filled,
  isBlank,
  labelled,
  priced,
  replacedBy,
  sameTable,
  tidy,
  titled,
  withCondition,
  withOptionMoved,
  withOptions,
  withoutCondition,
  withoutOption,
} from './table/edits.ts'
import { changedTo, openedWith, redone, undone, type Desk } from './table/history.ts'
import { amountIn, amountOrWords, readTable } from './table/paste.ts'
import { TITLE_CELLS, cellAt, isKey, nameCell, optionKey, placeOf } from './table/places.ts'
import { marksOn, type Mark } from './table/scoring.ts'
import * as m from '#messages'

// The table a question is scored by, filled in the way a sheet is.
//
// It is the table of the rules themselves: options down the side and, where
// the amount depends on a second thing, across the top, with an amount in
// every cell. Its headings are the names, typed in place, so there is no
// dialog to set a condition up in and nothing to keep in step with it.
//
// Whoever fills one in has it in a document already or types it by the row,
// so both are first-class: a table copied out of Word or Excel is read whole
// wherever it is dropped, and Enter, the arrows and undo do what they do in
// a sheet. The rows still to be written stand there from the start; what
// nobody wrote in is paper, and never part of the table.

/** how wide an amount stands in a row of them, and the least the names give way to */
const AMOUNT_WIDTH = 104
const NAME_WIDTH = 148
/** what stands at the end of a row, and at the end of the only one there is of a condition */
const END_WIDTH = 46
const END_WIDTH_ALONE = 128

const styles = stylex.create({
  sheet: {
    marginBlockStart: 14,
    borderRadius: 16,
    overflow: 'hidden',
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  scroll: {
    overflowX: 'auto',
    overscrollBehaviorX: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  table: {
    width: '100%',
    tableLayout: 'fixed',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: 14,
  },
  least: (width: number) => ({ minWidth: width }),
  wide: (width: number) => ({ width }),
  // with one condition alone the names take as much of the room as the amounts
  half: { width: '44%' },
  cell: {
    position: 'relative',
    height: 46,
    padding: 0,
    fontWeight: 500,
    textAlign: 'start',
    verticalAlign: 'middle',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    // the ring is the cell's and not its box's: a cell beside a name of two
    // lines, or a heading over two rows, is taller than the line in it
    boxShadow: {
      default: 'none',
      ':has(:is(input,textarea):focus)': `inset 0 0 0 2px ${tokens.foreground}`,
    },
  },
  wrong: {
    color: tokens.danger,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.danger}`,
      ':has(:is(input,textarea):focus)': `inset 0 0 0 2px ${tokens.danger}`,
    },
  },
  last: { borderInlineEndWidth: 0 },
  keys: { textAlign: 'center' },
  head: { height: 36, backgroundColor: tokens.surfaceInset },
  // the names stay where they are while the amounts go by under a finger
  names: { position: 'sticky', insetInlineStart: 0, zIndex: 1 },
  namesGround: { backgroundColor: tokens.surfaceInset },
  still: {
    paddingInline: 8,
    fontSize: 13,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
  box: {
    display: 'block',
    width: '100%',
    boxSizing: 'border-box',
    margin: 0,
    paddingInline: 14,
    paddingBlock: 8,
    minHeight: 36,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 'inherit',
    lineHeight: '20px',
    color: 'inherit',
    backgroundColor: 'transparent',
    borderWidth: 0,
    outlineStyle: 'none',
  },
  // a name runs as long as the rules make it, and is read whole
  words: { fieldSizing: 'content', resize: 'none', overflowWrap: 'anywhere' },
  row: { minHeight: 45, paddingBlock: 12, paddingInlineEnd: 28 },
  title: { fontSize: 13, color: tokens.mutedForeground },
  option: { fontSize: 13.5 },
  centred: { paddingInline: 24, textAlign: 'center' },
  figure: {
    height: 45,
    paddingInline: 6,
    fontSize: 16,
    fontWeight: 600,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: { default: 'transparent', ':hover:not(:read-only)': tokens.hoverSurface },
  },
  // ---- one more of them --------------------------------------------------
  adds: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    alignItems: 'center',
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    color: { default: tokens.surfaceMutedForeground, ':hover:not(:disabled)': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    opacity: { default: null, ':disabled': 0.45 },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  // the button is as tall as the heading, whichever that is
  addsColumn: { position: 'absolute', inset: 0, justifyContent: 'center', gap: 6, fontSize: 13 },
  addsRow: { height: 45, gap: 8, paddingInline: 14, textAlign: 'start' },
  // a sheet wider than the page is still added to from where the names are
  icon: { width: 15, height: 15, flexShrink: 0 },
})

export default function TableCalculatorEditor({ context }: { context: CalculatorEditorContext }) {
  const table = context.calculator.ref === LOOKUP_REF ? tableOf(context.calculator.config) : null
  const hand = useIsMobile()
  if (table === null) return null
  return hand ? (
    <TableHand table={table} context={context} />
  ) : (
    <Sheet table={table} context={context} />
  )
}

type Box = HTMLInputElement | HTMLTextAreaElement

const isBox = (element: Element): element is Box =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement

/** whether an arrow pressed in a box has nowhere left to go inside it */
const atItsEnd = (box: Box, key: 'ArrowLeft' | 'ArrowRight'): boolean => {
  const { selectionStart: from, selectionEnd: until, value } = box
  if (from === 0 && until === value.length) return true
  return from === until && from === (key === 'ArrowLeft' ? 0 : value.length)
}

function Sheet({ table, context }: { table: ScoreTable; context: CalculatorEditorContext }) {
  const { disabled, standing, part } = context
  const unit = m.items_fixedValueUnit()
  const grid = useRef<HTMLTableElement>(null)

  // The table lies here with its paper; what is kept is the table without
  // it. One that says something else than what was written here came from
  // outside - a version put back, changes let go - and is laid out afresh.
  const [kept, setKept] = useState(() => openedWith(table))
  const desk = sameTable(tidy(kept.now), tidy(table)) ? kept : openedWith(table)
  if (desk !== kept) setKept(desk)
  const paper = desk.now
  const [rows, columns] = paper.axes
  const across = columns?.options ?? null

  /** the cell the hand goes to once the table has changed under it */
  const wanted = useRef<string | null>(null)
  const put = (next: Desk, lands: string | null) => {
    if (next === desk) return
    wanted.current = lands
    setKept(next)
    const said = tidy(next.now)
    if (!sameTable(said, tidy(table))) context.onChange({ ref: LOOKUP_REF, config: said })
  }
  /** what is typed into a cell leaves the hand where it is */
  const typed = (next: ScoreTable, cell: string) => put(changedTo(desk, next, cell), null)
  const change = (next: ScoreTable, lands: string) => put(changedTo(desk, next), lands)

  // ---- where the hand is ---------------------------------------------------
  const cellOf = (cell: string): HTMLElement | null =>
    grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`) ?? null
  const land = (cell: string) => {
    const { row, column } = placeOf(cell)
    const last = { row: rows!.options.length - 1, column: (across?.length ?? 1) - 1 }
    const box =
      cellOf(cell) ??
      // a row or a column that is gone leaves the hand on what stands there now
      cellOf(cellAt(Math.min(row, last.row), Math.min(column, last.column))) ??
      cellOf(TITLE_CELLS[0])
    if (box === null) return
    box.focus()
    if (isBox(box)) box.select()
  }
  useLayoutEffect(() => {
    const cell = wanted.current
    if (cell === null) return
    wanted.current = null
    land(cell)
  })

  /** the cell above or below, or the name at the head of that row where it has none there */
  const beside = (from: string, by: 1 | -1): string | undefined => {
    if (from === TITLE_CELLS[1]) return by === 1 ? cellAt(-1, 0) : undefined
    const { row, column } = placeOf(from)
    if (row === -1 && by === -1) return across === null || column < 0 ? undefined : TITLE_CELLS[1]
    const there = isKey(from) ? optionKey(0, row + by) : cellAt(row + by, column)
    return [there, cellAt(row + by, column), cellAt(row + by, -1)].find(
      (one) => cellOf(one) !== null,
    )
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const target = event.target as HTMLElement
    const cell = target.dataset['cell']
    // a menu's own presses come by here on their way up as well
    if (cell === undefined || event.nativeEvent.isComposing || event.altKey) return
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    if (event.metaKey || event.ctrlKey) {
      if (disabled || (key !== 'z' && key !== 'y')) return
      event.preventDefault()
      put(key === 'z' && !event.shiftKey ? undone(desk) : redone(desk), cell)
      return
    }
    const go = (to: string | undefined) => {
      event.preventDefault()
      if (to !== undefined) land(to)
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      go(beside(cell, key === 'ArrowUp' ? -1 : 1))
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (isBox(target) && !atItsEnd(target, key)) return
      const line = [...(target.closest('tr')?.querySelectorAll<HTMLElement>('[data-cell]') ?? [])]
      const next = line[line.indexOf(target) + (key === 'ArrowLeft' ? -1 : 1)]
      // the rows' condition stands before both lines of the heading, in the first
      const before = cell === cellAt(-1, 0) && key === 'ArrowLeft' ? TITLE_CELLS[0] : undefined
      go(next?.dataset['cell'] ?? before)
    } else if (key === 'Enter' && isBox(target)) {
      const { row } = placeOf(cell)
      if (event.shiftKey) go(beside(cell, -1))
      else if (cell === TITLE_CELLS[1]) go(beside(cell, 1))
      else if (row + 1 < rows!.options.length) {
        // a row with no name yet is begun at its name
        const unnamed = rows!.options[row + 1]!.label.trim() === ''
        go(unnamed ? cellAt(row + 1, -1) : beside(cell, 1))
      } else {
        event.preventDefault()
        if (!disabled && rows!.options.length < TABLE_ROWS_MOST) acting.insert(0, row + 1)
      }
    }
  }

  // ---- rows and columns ------------------------------------------------------
  const acting = {
    insert: (axis: number, at: number) => change(withOptions(paper, axis, at), nameCell(axis, at)),
    move: (axis: number, from: number, to: number) =>
      change(withOptionMoved(paper, axis, from, to), nameCell(axis, to)),
    remove: (axis: number, at: number) =>
      change(withoutOption(paper, axis, at), nameCell(axis, at)),
  }

  // ---- a table from somewhere else ---------------------------------------------
  const readAmount = (cell: string) => amountOrWords(cell, unit)
  const take = (next: ScoreTable, cell: string) => {
    const [down, along] = next.axes
    if (
      down!.options.length > TABLE_ROWS_MOST ||
      (along?.options.length ?? 0) > TABLE_COLUMNS_MOST
    ) {
      toast.error(
        m.items_tablePasteTooLarge({ rows: TABLE_ROWS_MOST, columns: TABLE_COLUMNS_MOST }),
      )
      return false
    }
    change(next, cell)
    return true
  }
  const paste = (block: Block, cell: string) => {
    const at = placeOf(cell)
    const line = block.length === 1 || block.every((row) => row.length === 1)
    const figures = block.every((row) =>
      row.every((one) => one.trim() === '' || amountIn(one, unit) !== null),
    )
    if (line || figures) {
      take(filled(paper, at, block, readAmount), cell)
      return
    }
    const reading = readTable(block, unit)
    if (reading === null) {
      toast.error(m.items_tablePasteUnread())
      return
    }
    const whole = reading.headed || isBlank(paper)
    const next = whole
      ? replacedBy(paper, reading)
      : filled(paper, { row: Math.max(at.row, 0), column: -1 }, block, readAmount)
    if (take(next, whole ? TITLE_CELLS[0] : cell) && whole && reading.leftOut.length > 0) {
      const names = reading.leftOut.filter((one) => one !== '').join(m.items_listSeparator())
      if (names !== '') toast(m.items_tablePasteLeftOut({ names }))
    }
  }
  const onPaste = (event: ClipboardEvent<HTMLTableElement>) => {
    const cell = (event.target as HTMLElement).dataset['cell']
    if (cell === undefined || disabled) return
    const block = blockOf(event.clipboardData)
    // words for one cell are the box's own to take
    if (block.length === 1 && block[0]!.length === 1) return
    event.preventDefault()
    paste(block, cell)
  }
  // Somebody with the table copied chooses this way of scoring and pastes,
  // before any cell is pressed. With nothing written yet there is no question
  // where it goes, so a table is taken from wherever in this part it lands.
  const blank = !disabled && isBlank(paper)
  useEffect(() => {
    if (!blank) return
    const onLoosePaste = (event: globalThis.ClipboardEvent) => {
      const { target, clipboardData } = event
      if (event.defaultPrevented || clipboardData === null || !(target instanceof Element)) return
      const page = grid.current?.closest('[data-slot="setup-room"], [data-area]')
      if (target !== document.body && page?.contains(target) !== true) return
      if (target.matches('input:not([type=radio]), textarea')) return
      const block = blockOf(clipboardData)
      if (readTable(block, unit) === null) return
      event.preventDefault()
      paste(block, TITLE_CELLS[0])
    }
    document.addEventListener('paste', onLoosePaste)
    return () => document.removeEventListener('paste', onLoosePaste)
  })

  /** a press beside the words of a cell is a press on the cell */
  const onMouseDown = (event: MouseEvent<HTMLTableElement>) => {
    const { target } = event
    if (!(target instanceof HTMLTableCellElement)) return
    const box = target.querySelector<HTMLElement>('input, textarea')
    if (box === null) return
    event.preventDefault()
    box.focus()
  }

  // ---- drawing -----------------------------------------------------------------
  const marks = useMemo(() => marksOn(paper), [paper])
  const rowName = (at: number) => {
    const label = rows!.options[at]!.label.trim()
    return label === '' ? m.items_tableRow({ n: at + 1 }) : label
  }
  const columnName = (at: number) => {
    const label = across![at]!.label.trim()
    return label === '' ? m.items_tableColumn({ n: at + 1 }) : label
  }
  const nameBox = (
    cell: string,
    label: string,
    value: string,
    placeholder: string,
    write: (words: string) => ScoreTable,
    look?: stylex.StyleXStyles,
  ) => (
    <Words
      cell={cell}
      label={label}
      value={value}
      placeholder={placeholder}
      mark={marks.get(cell)}
      disabled={disabled}
      xstyle={look}
      onChange={(words) => typed(write(words), cell)}
    />
  )
  const conditionActs = (axis: 0 | 1) =>
    across !== null &&
    !disabled && (
      <ConditionActs
        axis={axis}
        name={paper.axes[axis]!.title.trim() || m.items_conditionUnnamed()}
        held={(standing?.[paper.axes[axis]!.key]?.length ?? 0) > 0}
        onRemove={() => change(withoutCondition(paper, axis), TITLE_CELLS[0])}
      />
    )
  const optionActs = (axis: 0 | 1, at: number) =>
    !disabled && (
      <OptionActs
        axis={axis}
        at={at}
        count={paper.axes[axis]!.options.length}
        name={axis === 0 ? rowName(at) : columnName(at)}
        held={
          standing?.[paper.axes[axis]!.key]?.includes(paper.axes[axis]!.options[at]!.value) === true
        }
        acting={acting}
      />
    )
  const wrong = (cell: string) => marks.get(cell)?.tone === 'error' && styles.wrong

  const alone = across === null
  const end = alone ? END_WIDTH_ALONE : END_WIDTH
  const least = NAME_WIDTH + (across?.length ?? 1) * AMOUNT_WIDTH + end
  const named = rows!.title.trim()
  const sheet = (
    <div {...stylex.props(styles.sheet)} data-block="table" data-testid="score-table">
      <div {...stylex.props(styles.scroll)}>
        <table
          ref={grid}
          aria-label={m.items_calculatorTable()}
          {...stylex.props(styles.table, styles.least(least))}
          onKeyDown={onKeyDown}
          onMouseDown={onMouseDown}
          onPaste={onPaste}
        >
          <colgroup>
            <col {...stylex.props(alone ? styles.half : styles.wide(NAME_WIDTH))} />
            {(across ?? [null]).map((one) => (
              <col key={one?.value ?? 'amount'} />
            ))}
            <col {...stylex.props(styles.wide(end))} />
          </colgroup>
          <thead>
            <tr>
              <th
                scope="col"
                rowSpan={alone ? 1 : 2}
                {...stylex.props(
                  styles.cell,
                  styles.head,
                  styles.names,
                  wrong(TITLE_CELLS[0]),
                  stylex.defaultMarker(),
                )}
              >
                {nameBox(
                  TITLE_CELLS[0],
                  conditionName(0),
                  rows!.title,
                  m.items_tableConditionPlaceholder(),
                  (words) => titled(paper, 0, words),
                  alone ? styles.title : [styles.title, styles.centred],
                )}
                {conditionActs(0)}
              </th>
              {alone ? (
                <th scope="col" {...stylex.props(styles.cell, styles.head, styles.still)}>
                  {m.items_tableAmount()}
                </th>
              ) : (
                <th
                  scope="colgroup"
                  colSpan={across.length}
                  {...stylex.props(
                    styles.cell,
                    styles.head,
                    wrong(TITLE_CELLS[1]),
                    stylex.defaultMarker(),
                  )}
                >
                  {nameBox(
                    TITLE_CELLS[1],
                    conditionName(1),
                    columns!.title,
                    m.items_tableConditionPlaceholder(),
                    (words) => titled(paper, 1, words),
                    [styles.title, styles.centred],
                  )}
                  {conditionActs(1)}
                </th>
              )}
              <td rowSpan={alone ? 1 : 2} {...stylex.props(styles.cell, styles.head, styles.last)}>
                {!disabled &&
                  (across === null ? (
                    paper.axes.length < TABLE_AXES_MOST && (
                      <button
                        type="button"
                        data-testid="score-table-add-condition"
                        onClick={() => change(withCondition(paper), TITLE_CELLS[1])}
                        {...stylex.props(styles.adds, styles.addsColumn)}
                      >
                        <PlusIcon aria-hidden {...stylex.props(styles.icon)} />
                        {m.setup_addCondition()}
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      aria-label={m.items_tableAddColumn()}
                      title={m.items_tableAddColumn()}
                      data-testid="score-table-add-column"
                      disabled={across.length >= TABLE_COLUMNS_MOST}
                      onClick={() => acting.insert(1, across.length)}
                      {...stylex.props(styles.adds, styles.addsColumn)}
                    >
                      <PlusIcon aria-hidden {...stylex.props(styles.icon)} />
                    </button>
                  ))}
              </td>
            </tr>
            {across !== null && (
              <tr>
                {across.map((option, column) => (
                  <th
                    key={option.value}
                    scope="col"
                    {...stylex.props(
                      styles.cell,
                      styles.head,
                      wrong(nameCell(1, column)),
                      stylex.defaultMarker(),
                    )}
                  >
                    {nameBox(
                      nameCell(1, column),
                      m.items_tableOptionOf({ place: m.items_tableColumn({ n: column + 1 }) }),
                      option.label,
                      m.items_tableOptionPlaceholder(),
                      (words) => labelled(paper, 1, column, words),
                      [styles.option, styles.centred],
                    )}
                    {optionActs(1, column)}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {rows!.options.map((option, row) => (
              <tr
                key={option.value}
                data-testid="score-table-row"
                {...stylex.props(stylex.defaultMarker())}
              >
                <th
                  scope="row"
                  {...stylex.props(
                    styles.cell,
                    styles.names,
                    styles.namesGround,
                    wrong(nameCell(0, row)),
                  )}
                >
                  {nameBox(
                    nameCell(0, row),
                    m.items_tableOptionOf({ place: m.items_tableRow({ n: row + 1 }) }),
                    option.label,
                    m.items_tableOptionPlaceholder(),
                    (words) => labelled(paper, 0, row, words),
                    styles.row,
                  )}
                </th>
                {paper.amounts[row]!.map((amount, column) => {
                  const cell = cellAt(row, column)
                  const mark = marks.get(cell)
                  const names =
                    across === null
                      ? rowName(row)
                      : [rowName(row), columnName(column)].join(m.items_listSeparator())
                  return (
                    <td
                      key={across?.[column]?.value ?? 'amount'}
                      {...stylex.props(styles.cell, wrong(cell))}
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        {...noAutofill}
                        data-cell={cell}
                        data-wanting={mark?.code}
                        aria-label={m.items_tableAmountOf({ names })}
                        aria-invalid={mark?.tone === 'error' || undefined}
                        readOnly={disabled}
                        value={amount}
                        {...stylex.props(styles.box, styles.figure)}
                        onChange={(event) =>
                          typed(priced(paper, row, column, event.target.value), cell)
                        }
                        onBlur={() => {
                          // "＋8 分" is eight, and is kept as eight
                          const plain = amountIn(amount, unit)
                          if (plain !== null && plain !== amount) {
                            typed(priced(paper, row, column, plain), cell)
                          }
                        }}
                      />
                    </td>
                  )
                })}
                <td {...stylex.props(styles.cell, styles.last, styles.keys)}>
                  {optionActs(0, row)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && (
        <button
          type="button"
          data-testid="score-table-add-row"
          disabled={rows!.options.length >= TABLE_ROWS_MOST}
          onClick={() => acting.insert(0, rows!.options.length)}
          {...stylex.props(styles.adds, styles.addsRow)}
        >
          <PlusIcon aria-hidden {...stylex.props(styles.icon)} />
          {named === '' ? m.items_tableAddRow() : m.setup_addOf({ name: named })}
        </button>
      )}
    </div>
  )
  return part({
    name: m.items_calculatorTable(),
    owes: context.owes,
    aside: disabled ? undefined : m.setup_pasteHint(),
    children: sheet,
  })
}

const conditionName = (axis: number): string =>
  m.items_tableCondition({ at: axis === 0 ? 'rows' : 'columns' })

/** a name in its cell: as many lines as it takes, and never a line of its own making */
function Words({
  cell,
  label,
  value,
  placeholder,
  mark,
  disabled,
  xstyle,
  onChange,
}: {
  cell: string
  label: string
  value: string
  placeholder: string
  mark: Mark | undefined
  disabled: boolean
  xstyle?: stylex.StyleXStyles | undefined
  onChange: (words: string) => void
}) {
  return (
    <textarea
      rows={1}
      {...noAutofill}
      spellCheck={false}
      data-cell={cell}
      data-wanting={mark?.code}
      aria-label={label}
      aria-invalid={mark?.tone === 'error' || undefined}
      readOnly={disabled}
      placeholder={placeholder}
      value={value}
      {...stylex.props(styles.box, styles.words, xstyle)}
      onChange={(event) => onChange(event.target.value.replaceAll(/\s*\n\s*/g, ' '))}
      onBlur={() => {
        // a cell copied out of a sheet brings its line break along
        if (value.trim() !== value) onChange(value.trim())
      }}
    />
  )
}
