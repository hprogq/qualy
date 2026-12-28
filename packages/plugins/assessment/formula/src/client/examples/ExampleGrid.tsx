import * as stylex from '@stylexjs/stylex'
import { useEffect, useMemo, type ReactNode } from 'react'
import { blockOf, type Block } from '@qualy/ui/clipboard-table'
import { ColumnEdge } from '@qualy/ui/column-edge'
import { NoteAt } from '@qualy/ui/note-at'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { useLocale } from '@qualy/web-i18n'
import { PlusIcon } from 'lucide-react'
import { exampleName } from '../draft/content.ts'
import { BoxEditor, PickEditor } from '@qualy/web-table/cell-editor'
import { GridSeat } from '@qualy/web-table/grid-seat'
import { gridStyles as g } from '../grid/grid-styles.ts'
import { useGridCursor } from '@qualy/web-table/grid-cursor'
import { amountOf } from '../language/use-outcomes.ts'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { amountTyped, amountWords } from '../words/amount-words.ts'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import {
  EXPECTED,
  NAME,
  amountIn,
  cellDraft,
  cellValue,
  columnsOf,
  picksOf,
  type InputColumn,
} from './columns.ts'
import { cellProblems, expectedProblem } from './example-problems.ts'
import { ExampleRow, type GridRow } from './ExampleRow.tsx'
import { sizeOf } from '@qualy/web-table/grid-columns'
import * as m from '#messages'

// Examples as a table that is written in: a line to each, a column to every
// parameter, what it should come to and what it does. A cell is words until it
// is pressed or reached, and then a box laid over them; the arrows, Enter and
// Tab go from one to the next, a table copied elsewhere is laid over it from
// where the hand is, and what was done can be taken back a step at a time.
//
// A column is as wide as the widest of its name and what it holds. One that
// somebody drags keeps its width, and lets go of it at a double press.

const styles = stylex.create({
  added: { backgroundColor: marks.settled },
  changed: { backgroundColor: tokens.foreground },
})

export type { GridRow } from './ExampleRow.tsx'

/** what can be written in: a parameter, or one of the two columns every example has */
export type GridColumn = InputColumn | typeof NAME | typeof EXPECTED

export interface GridEditing {
  /** something typed into a cell, a letter at a time */
  readonly onWrite: (row: string, column: GridColumn, text: string) => void
  /** a table from somewhere else, laid over this one from a cell on */
  readonly onPaste?: (
    block: Block,
    from: { readonly row: string; readonly column: string },
    rows: readonly string[],
  ) => void
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  /** adds an example, and says which it is */
  readonly onAdd?: () => string
}

/** the widest amount, in the figures it takes, held between what looks right and what fits */
const figureWidth = (least: number, amounts: readonly string[]): string =>
  // whole pixels: what is beside it is put where it is told to be this wide
  `${String(Math.min(170, Math.max(least, ...amounts.map((one) => Math.ceil(24 + one.length * 8.4)))))}px`

/** the names at one side, and what an example comes to at the other */
const STAY = [NAME, EXPECTED] as const

export function ExampleGrid({
  table,
  parameters,
  marked,
  rows,
  lit,
  tall = false,
  notes = false,
  actsWidth = 126,
  editing,
  shown,
  onShown,
}: {
  /** which table it is, for its columns to be found as wide as they were left */
  readonly table: string
  readonly parameters: NormalizedInputSchema
  /** what a proposal does with a parameter, at the head of its column */
  readonly marked?: ReadonlyMap<string, ParameterMark> | undefined
  readonly rows: readonly GridRow[]
  /** the parameter that is pointed at somewhere on the page */
  readonly lit: string | null
  /** every column says what the source calls it as well */
  readonly tall?: boolean
  /** what a column is about is said under the cell that is written in */
  readonly notes?: boolean
  readonly actsWidth?: number
  readonly editing?: GridEditing | undefined
  /** an example to go to, as the page opens on one */
  readonly shown?: string | null
  readonly onShown?: () => void
}) {
  const locale = useLocale()
  const columns = useMemo(() => columnsOf(parameters, locale), [parameters, locale])
  const byKey = (key: string) => rows.find((row) => row.key === key)
  const textOf = (row: string, column: string): string => {
    const example = byKey(row)?.example
    if (example === undefined) return ''
    if (column === NAME) return example.name
    if (column === EXPECTED) return amountTyped(example.expected)
    const found = columns.find(({ key }) => key === column)
    return found === undefined ? '' : cellDraft(found.schema, example.input[column])
  }
  const written = rows.filter(({ writable }) => writable).map(({ key }) => key)
  const cursor = useGridCursor({
    rows: written,
    columns: useMemo(() => [NAME, ...columns.map(({ key }) => key), EXPECTED], [columns]),
    textOf,
    onAdd: editing?.onAdd,
    stays: STAY,
  })
  const { at, own } = cursor

  // an example asked for by its key: just copied, or opened from elsewhere
  useEffect(() => {
    if (shown === undefined || shown === null) return
    const row = byKey(shown)
    if (row === undefined) return
    if (row.writable) cursor.goTo({ row: shown, column: NAME, pressed: false })
    else cursor.cellAt(shown, NAME)?.scrollIntoView({ block: 'nearest' })
    onShown?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, rows])

  const add = () => {
    const key = editing?.onAdd?.()
    if (key !== undefined) cursor.goTo({ row: key, column: NAME, pressed: false })
  }

  const editorOf = (row: GridRow, key: string): ReactNode => {
    const found = columns.find((one) => one.key === key)
    const column: GridColumn = found ?? (key as typeof NAME | typeof EXPECTED)
    const picks = found === undefined ? null : picksOf(found.schema, locale)
    const shared = {
      value: textOf(row.key, key),
      label: m.examples_cell({
        example: exampleName(row.example, row.index),
        column: found?.title ?? (key === NAME ? m.editor_testName() : m.examples_expectedColumn()),
      }),
      wrong:
        key === EXPECTED
          ? expectedProblem(row.tried) !== undefined
          : cellProblems(row.tried).has(key),
      onWrite: (text: string) => editing?.onWrite(row.key, column, text),
      onMove: cursor.move,
      onGiveUp: () => {
        const was = cursor.began()
        if (was !== null) editing?.onWrite(row.key, column, was)
        cursor.giveUp()
      },
      onLeave: () => cursor.leave(row.key, key),
    }
    return picks === null ? (
      <BoxEditor
        key={`${row.key}/${key}`}
        {...shared}
        numeric={key === EXPECTED || found?.numeric === true}
        day={found !== undefined && kindOf(found.schema) === 'date'}
        after={key === NAME ? 'mark' : undefined}
        keeps={
          key === EXPECTED
            ? (text) => amountTyped(amountIn(text))
            : found === undefined
              ? undefined
              : (text) => cellDraft(found.schema, cellValue(found.schema, text, locale, true))
        }
      />
    ) : (
      <PickEditor
        key={`${row.key}/${key}`}
        {...shared}
        picks={picks}
        pressed={at?.pressed === true}
      />
    )
  }

  const amounts = rows.map(({ tried }) => amountWords(amountOf(tried?.outcome ?? null) ?? ''))
  const expected = rows.map(({ example, was }) =>
    was !== undefined && was !== null && was.expected !== example.expected
      ? `${amountWords(was.expected)} ${amountWords(example.expected)}`
      : amountWords(example.expected),
  )
  const head = (column: string, name: string, more: stylex.StyleXStyles, body?: ReactNode) => (
    <th
      key={column}
      scope="col"
      data-column={column}
      {...stylex.props(g.head, tall && g.headTall, sizeOf(table, column), more)}
    >
      {body ?? name}
      <ColumnEdge
        table={table}
        own={own}
        column={column}
        side="end"
        alone
        label={m.examples_widthOf({ name })}
        hint={m.examples_widthHint()}
      />
    </th>
  )
  const still = [g.head, tall && g.headTall]
  const noted = notes ? columns.find(({ key }) => key === at?.column) : undefined

  return (
    <GridSeat
      cursor={cursor}
      testId="formula-examples"
      reachable={written.length > 0}
      onUndo={editing?.onUndo}
      onRedo={editing?.onRedo}
      onPaste={(event) => {
        if (at === null || editing?.onPaste === undefined) return
        const block = blockOf(event.clipboardData)
        // words for one cell are the box's own to take
        if (block.length === 1 && block[0]!.length === 1) return
        event.preventDefault()
        editing.onPaste(block, at, written)
        cursor.keep()
      }}
    >
      {(over) => (
        <>
          <table
            ref={own}
            aria-label={m.editor_tests()}
            onMouseDown={cursor.onMouseDown}
            {...stylex.props(
              g.table,
              g.tail(figureWidth(72, expected), figureWidth(64, amounts), `${String(actsWidth)}px`),
            )}
          >
            <thead>
              <tr>
                {head(NAME, m.editor_testName(), [g.name, g.headName])}
                {columns.map(({ key, title, numeric }) =>
                  head(
                    key,
                    title,
                    [
                      numeric && g.numeric,
                      lit === key && g.headLit,
                      at?.column === key && g.headHere,
                    ],
                    <>
                      {title}
                      {marked?.has(key) === true && (
                        <span
                          aria-hidden
                          {...stylex.props(g.headPiece, styles[marked.get(key)!])}
                        />
                      )}
                      {tall && <span {...stylex.props(w.code, g.headKey)}>{key}</span>}
                    </>,
                  ),
                )}
                <th aria-hidden {...stylex.props(still, g.spare)} />
                <th scope="col" {...stylex.props(still, g.numeric, g.expected, g.headStuck)}>
                  {m.examples_expectedColumn()}
                </th>
                <th scope="col" {...stylex.props(still, g.numeric, g.actual, g.headStuck)}>
                  {m.report_actualColumn()}
                </th>
                <th scope="col" {...stylex.props(still, g.acts, g.headStuck)}>
                  {m.examples_actsColumn()}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const here = at?.row === row.key ? at.column : null
                return (
                  <ExampleRow
                    key={row.key}
                    table={table}
                    parameters={parameters}
                    columns={columns}
                    row={row}
                    lit={lit}
                    here={here}
                    editor={here === null ? null : editorOf(row, here)}
                    locale={locale}
                  />
                )
              })}
            </tbody>
            {editing?.onAdd === undefined ? null : (
              <tfoot>
                <tr>
                  <td {...stylex.props(g.cell, g.name, g.add, g.addStuck, over && g.addOver)}>
                    <span aria-hidden {...stylex.props(g.addRoom)}>
                      {m.editor_addTest()}
                    </span>
                    <button
                      type="button"
                      data-testid="formula-example-add"
                      onClick={add}
                      {...stylex.props(g.addKey)}
                    >
                      <PlusIcon size={16} aria-hidden />
                      {m.editor_addTest()}
                    </button>
                  </td>
                  {columns.map(({ key }) => (
                    <td key={key} {...stylex.props(g.cell, g.add, over && g.addOver)} />
                  ))}
                  <td {...stylex.props(g.cell, g.add, g.spare, over && g.addOver)} />
                  {[g.expected, g.actual, g.acts].map((stuck, index) => (
                    <td
                      key={index}
                      {...stylex.props(g.cell, stuck, g.add, g.addStuck, over && g.addOver)}
                    />
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
          {noted !== undefined && at !== null && (
            <NoteAt
              at={cursor.cell}
              side={picksOf(noted.schema, locale) === null ? 'bottom' : 'top'}
            >
              <ColumnNote
                column={noted}
                locale={locale}
                wrong={cellProblems(byKey(at.row)?.tried).get(noted.key)}
              />
            </NoteAt>
          )}
        </>
      )}
    </GridSeat>
  )
}

/** what a parameter is about, beside the cell that is written in */
function ColumnNote({
  column: { key, title, note, schema },
  locale,
  wrong,
}: {
  readonly column: InputColumn
  readonly locale: string
  /** what is wrong with what the cell holds */
  readonly wrong: string | undefined
}) {
  // what can be picked is all in its list
  const rules = picksOf(schema, locale) === null ? constraintRules(schema, locale, true) : []
  return (
    <span data-testid="formula-parameter-note" {...stylex.props(g.note)}>
      <span {...stylex.props(g.noteName)}>{title}</span>
      <span {...stylex.props(w.code, g.noteKey)}>{key}</span>
      <span {...stylex.props(g.noteRule)}>
        {[kindWords(kindOf(schema)), ...rules].join(m.words_and())}
      </span>
      {wrong !== undefined && <span {...stylex.props(g.noteWords, g.noteWrong)}>{wrong}</span>}
      {note !== undefined && <span {...stylex.props(g.noteWords)}>{note}</span>}
    </span>
  )
}
