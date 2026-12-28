import * as stylex from '@stylexjs/stylex'
import { useMemo, useState, type ReactNode } from 'react'
import { ColumnEdge } from '@qualy/ui/column-edge'
import { NoteAt } from '@qualy/ui/note-at'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  PROFILE_LIMITS,
  displayDescription,
  displayTitle,
  inputOrder,
  kindOf,
  type AtomicKind,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import { CopyIcon, GripVerticalIcon, PlusIcon } from 'lucide-react'
import type { FormulaPlace } from '../../language/index.ts'
import { sizeOf } from '@qualy/web-table/grid-columns'
import { RemoveKey } from '../examples/RowActs.tsx'
import { BoxEditor, PickEditor, type Move } from '@qualy/web-table/cell-editor'
import { GridSeat } from '@qualy/web-table/grid-seat'
import { gridStyles as g } from '../grid/grid-styles.ts'
import { useGridCursor } from '@qualy/web-table/grid-cursor'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import { parameterReasonWords } from '../words/parameter-words.ts'
import type { Bench } from '../workbench/bench.ts'
import { IconKey } from '@qualy/ui/icon-key'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { KINDS } from './ParameterFields.tsx'
import { COLUMNS, hasRules, wordProblems, type ParameterColumn } from './parameter-columns.ts'
import { asKind, formOf, plainForm, settle, type ParameterForm } from './parameter-form.ts'
import { RulesCell } from './RulesCell.tsx'
import { useReorder } from '@qualy/ui/use-reorder'
import * as m from '#messages'

// The parameters as a table that is written in: what people call each, what
// the source does, its kind, what may be filled in, and what is meant by it. A
// name counts once its cell is left, with the code and the examples behind it;
// everything else as it is typed.

/** the widths of these columns are the same for every formula */
const TABLE = 'formula-parameters'

const styles = stylex.create({
  cell: { height: 42 },
  title: { paddingInlineStart: 44, fontWeight: 500 },
  titleRoom: { minWidth: 168 },
  headTitle: { paddingInlineStart: 44 },
  handle: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: 14,
    display: 'grid',
    width: 24,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: 'transparent',
    color: {
      default: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
      ':hover': tokens.foreground,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'grab', ':active': 'grabbing' },
    touchAction: 'none',
  },
  name: { fontSize: 13 },
  rules: { maxWidth: 320 },
  // what is meant by it takes what room there is
  hint: { width: '100%', minWidth: 160, maxWidth: 0 },
  places: { color: tokens.surfaceMutedForeground },
  place: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    backgroundColor: 'transparent',
    font: 'inherit',
    color: { default: 'inherit', ':hover': tokens.foreground },
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  unused: { fontWeight: 500, color: tokens.warningForeground },
  acts: { width: 86, minWidth: 86, paddingInline: '10px 8px', borderInlineEndWidth: 0 },
  keys: { display: 'flex' },
  lifted: { opacity: 0.55 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  key: { color: { default: 'inherit', ':hover:not(:disabled)': tokens.foreground } },
  add: { paddingInlineStart: 18, gap: 11 },
})

const HEADS: Readonly<Record<ParameterColumn, () => string>> = {
  title: m.parameter_title,
  name: m.parameter_name,
  kind: m.parameters_kind,
  rules: m.parameters_accepts,
  hint: m.field_description,
}

/** the lines something is read on, each once */
const linesOf = (places: readonly FormulaPlace[]): readonly FormulaPlace[] =>
  places.filter(({ line }, at) => places.findIndex((one) => one.line === line) === at)

/** as many as are named before the rest are only hinted at */
const NAMED = 3

export function ParameterGrid({ bench }: { readonly bench: Bench }) {
  const locale = useLocale()
  const list = useList()
  const { archived, draft, uses, unused, lit, onLit, compilation } = bench
  const { parameters } = draft.content
  const names = inputOrder(parameters)
  const wordless = useMemo(() => wordProblems(parameters), [parameters])
  const schemaOf = (name: string) => parameters.properties[name]!
  const rulesOf = (name: string): string => {
    const schema = schemaOf(name)
    const rules = constraintRules(schema, locale)
    return kindOf(schema) === 'choice' ? list(rules) : rules.join(m.words_and())
  }
  const textOf = (name: string, column: string): string => {
    if (!Object.hasOwn(parameters.properties, name)) return ''
    const schema = schemaOf(name)
    switch (column as ParameterColumn) {
      case 'title':
        return schema.title ?? ''
      case 'name':
        return name
      case 'kind':
        return kindOf(schema) ?? ''
      case 'hint':
        return schema.description ?? ''
      case 'rules':
        return ''
    }
  }

  /** puts another form of one in its place, where that can be kept at all */
  const write = (
    was: string | null,
    form: ParameterForm,
    now: NormalizedInputSchema = parameters,
  ): string | null => {
    const settled = settle(form, now, was, true)
    if ('problems' in settled) return null
    bench.parameters.onDone({
      was,
      name: settled.name,
      options: form.options,
      parameters: settled.parameters,
    })
    return settled.name
  }
  const full = names.length >= PROFILE_LIMITS.inputParameters
  const add = (): string | undefined =>
    archived || full ? undefined : (write(null, plainForm(parameters)) ?? undefined)

  // A name is written into a cell and only counts once that is left: until
  // then the source reads the parameter by the one it had.
  const [naming, setNaming] = useState<{ readonly of: string; readonly text: string } | null>(null)
  const cursor = useGridCursor({
    rows: archived ? [] : names,
    columns: COLUMNS,
    textOf,
    onAdd: add,
    stays: ['title'],
  })
  const { at, own } = cursor
  const order = useReorder(names.length, bench.parameters.onMove)
  const named = naming !== null && naming.of === at?.row ? naming.text.trim() : null
  const namingProblem = ((): string | undefined => {
    if (named === null || at === null || named === at.row) return undefined
    const settled = settle(
      { ...formOf(at.row, schemaOf(at.row)), name: named },
      parameters,
      at.row,
      true,
    )
    const reason = 'problems' in settled ? settled.problems.get('name') : undefined
    return reason === undefined ? undefined : parameterReasonWords(reason)
  })()
  /** gives the row the name that was written; what it goes by then, or null while that cannot be */
  const settleName = (of: string): string | null => {
    if (named === null || named === of) return of
    if (namingProblem !== undefined) return null
    setNaming(null)
    return write(of, { ...formOf(of, schemaOf(of)), name: named })
  }

  const editorOf = (name: string, column: ParameterColumn): ReactNode => {
    const schema = schemaOf(name)
    const said = displayTitle(schema, name, locale)
    const label = m.examples_cell({ example: said, column: HEADS[column]() })
    const typed = `${name}/${column}`
    const patch = (change: Partial<ParameterForm>) => {
      const settled = settle({ ...formOf(name, schema), ...change }, parameters, name, true)
      if ('problems' in settled) return
      draft.edit(() => ({ parameters: settled.parameters }), typed)
    }
    const shared = {
      value: textOf(name, column),
      label,
      wrong: wordless.get(name)?.has(column) === true,
      onMove: (way: Move) => cursor.move(way),
      onLeave: () => cursor.leave(name, column),
    }
    switch (column) {
      case 'title':
      case 'hint':
        return (
          <BoxEditor
            key={typed}
            {...shared}
            after={column === 'title' ? 'handle' : undefined}
            onWrite={(text) => patch(column === 'title' ? { title: text } : { hint: text })}
            onGiveUp={() => {
              const was = cursor.began()
              if (was !== null) patch(column === 'title' ? { title: was } : { hint: was })
              cursor.giveUp()
            }}
          />
        )
      case 'name':
        return (
          <BoxEditor
            key={typed}
            {...shared}
            value={naming?.of === name ? naming.text : name}
            wrong={namingProblem !== undefined}
            xstyle={[w.code, g.boxMono]}
            onWrite={(text) => setNaming({ of: name, text })}
            onMove={(way) => {
              const settled = settleName(name)
              // it stays until it is one the source can take
              return settled === null || cursor.move(way, settled)
            }}
            onGiveUp={() => {
              setNaming(null)
              cursor.giveUp()
            }}
            onLeave={() => {
              settleName(name)
              setNaming(null)
              cursor.leave(name, column)
            }}
          />
        )
      case 'kind':
        return (
          <PickEditor
            key={typed}
            {...shared}
            picks={KINDS.map((kind) => ({ value: kind, label: kindWords(kind) }))}
            pressed={at?.pressed === true}
            onWrite={(kind) => {
              if (kind === '' || kind === kindOf(schema)) return
              write(name, asKind(formOf(name, schema), kind as AtomicKind))
              // its options are what there is to say of it next
              if (kind === 'choice') cursor.goTo({ row: name, column: 'rules', pressed: true })
            }}
            onGiveUp={cursor.giveUp}
          />
        )
      case 'rules':
        return hasRules(parameters, name) ? (
          <RulesCell
            key={typed}
            parameters={parameters}
            name={name}
            label={label}
            words={rulesOf(name)}
            pressed={at?.pressed === true}
            onDone={bench.parameters.onDone}
            onMove={cursor.move}
            onGiveUp={cursor.giveUp}
            onLeave={() => cursor.leave(name, column)}
          />
        ) : null
    }
  }

  const known = compilation.state === 'done' && compilation.compiled.uses !== undefined
  const placesOf = (name: string): ReactNode => {
    const places = linesOf(uses[name] ?? [])
    if (places.length === 0) {
      return known || unused.has(name) ? (
        <span {...stylex.props(styles.unused)}>{m.parameter_unused()}</span>
      ) : null
    }
    const told = places.slice(0, NAMED).map(({ line }) => String(line))
    return (
      <button
        type="button"
        data-testid="formula-parameter-place"
        data-hint={m.editor_jumpToLine()}
        onClick={() => bench.onPlace(places[0]!)}
        {...stylex.props(styles.place)}
      >
        {(places.length > NAMED ? m.parameter_linesMore : m.parameter_lines)({
          lines: told.join('、'),
        })}
      </button>
    )
  }

  const head = (column: ParameterColumn, more?: stylex.StyleXStyles) => (
    <th
      key={column}
      scope="col"
      data-column={column}
      {...stylex.props(
        g.head,
        column === 'hint' ? styles.hint : sizeOf(TABLE, column),
        at?.column === column && g.headHere,
        more,
      )}
    >
      {HEADS[column]()}
      {column !== 'hint' && (
        <ColumnEdge
          table={TABLE}
          own={own}
          column={column}
          side="end"
          alone
          label={m.examples_widthOf({ name: HEADS[column]() })}
          hint={m.examples_widthHint()}
        />
      )}
    </th>
  )

  return (
    <GridSeat
      cursor={cursor}
      testId="formula-parameters"
      reachable={!archived && names.length > 0}
      {...(archived ? {} : { onUndo: draft.undo, onRedo: draft.redo })}
    >
      {(over) => (
        <>
          <table
            ref={own}
            aria-label={m.parameters_label()}
            onMouseDown={cursor.onMouseDown}
            onPointerLeave={() => onLit(null)}
            {...stylex.props(g.table)}
          >
            <thead>
              <tr>
                {head('title', [styles.headTitle, styles.titleRoom])}
                {head('name')}
                {head('kind')}
                {head('rules')}
                {head('hint')}
                <th scope="col" {...stylex.props(g.head)}>
                  {m.parameters_places()}
                </th>
                {!archived && (
                  <th scope="col" {...stylex.props(g.head, styles.acts)}>
                    {m.examples_actsColumn()}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {names.map((name, index) => {
                const schema = schemaOf(name)
                const title = displayTitle(schema, name, locale)
                const here = at?.row === name ? (at.column as ParameterColumn) : null
                const problems = wordless.get(name)
                const cell = (
                  column: ParameterColumn,
                  words: ReactNode,
                  more?: stylex.StyleXStyles,
                ) => {
                  const wrong = problems?.get(column)
                  return (
                    <td
                      data-cell={column}
                      data-hint={wrong}
                      data-wrong={wrong === undefined ? undefined : ''}
                      {...stylex.props(
                        g.cell,
                        styles.cell,
                        column === 'hint' ? styles.hint : sizeOf(TABLE, column),
                        !archived &&
                          (column === 'kind' || column === 'rules' ? g.picked : g.written),
                        more,
                        wrong !== undefined && g.wrong,
                        here === column && g.here,
                      )}
                    >
                      {words}
                      {here === column && editorOf(name, column)}
                    </td>
                  )
                }
                return (
                  <tr
                    key={name}
                    data-row={name}
                    data-testid="formula-parameter"
                    data-name={name}
                    data-lit={lit === name || undefined}
                    onPointerEnter={() => onLit(name)}
                    {...(archived ? {} : order.row(index))}
                    {...stylex.props(
                      g.row,
                      order.lifted(index) && styles.lifted,
                      order.edge(index) === 'before' && styles.before,
                      order.edge(index) === 'after' && styles.after,
                    )}
                  >
                    {cell(
                      'title',
                      <>
                        {!archived && (
                          <button
                            type="button"
                            aria-label={m.parameter_reorder({ name: title })}
                            {...order.handle(index)}
                            {...stylex.props(styles.handle)}
                          >
                            <GripVerticalIcon size={14} aria-hidden />
                          </button>
                        )}
                        {schema.title === undefined ? (
                          <span {...stylex.props(g.unnamed)}>{m.editor_fieldUnnamed()}</span>
                        ) : (
                          title
                        )}
                      </>,
                      styles.title,
                    )}
                    {cell('name', name, [w.code, styles.name])}
                    {cell('kind', kindWords(kindOf(schema)))}
                    {cell('rules', rulesOf(name), styles.rules)}
                    {cell('hint', displayDescription(schema, locale) ?? '')}
                    <td {...stylex.props(g.cell, styles.cell, styles.places)}>{placesOf(name)}</td>
                    {!archived && (
                      <td {...stylex.props(g.cell, styles.cell, styles.acts, g.keys)}>
                        <span {...stylex.props(styles.keys)}>
                          <IconKey
                            label={m.editor_copyTest()}
                            data-testid="formula-parameter-copy"
                            disabled={full}
                            onClick={() => {
                              const copy = bench.parameters.onCopy(name)
                              cursor.goTo({ row: copy, column: 'title', pressed: false })
                            }}
                            xstyle={styles.key}
                          >
                            <CopyIcon size={15} aria-hidden />
                          </IconKey>
                          <RemoveKey
                            label={m.parameter_remove()}
                            testId="formula-parameter-remove"
                            onRemove={() => bench.parameters.onRemove(name)}
                          />
                        </span>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
            {archived || full ? null : (
              <tfoot>
                <tr>
                  <td {...stylex.props(g.cell, styles.cell, g.add, over && g.addOver)}>
                    <button
                      type="button"
                      data-testid="formula-parameter-add"
                      onClick={() => {
                        const added = add()
                        if (added !== undefined) {
                          cursor.goTo({ row: added, column: 'title', pressed: false })
                        }
                      }}
                      {...stylex.props(g.addKey, styles.add)}
                    >
                      <PlusIcon size={16} aria-hidden />
                      {m.parameter_add()}
                    </button>
                  </td>
                  {[1, 2, 3, 4, 5, 6].map((index) => (
                    <td
                      key={index}
                      {...stylex.props(g.cell, styles.cell, g.add, over && g.addOver)}
                    />
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
          {namingProblem !== undefined && (
            <NoteAt at={cursor.cell}>
              <span {...stylex.props(g.note)}>
                <span {...stylex.props(g.noteWords, g.noteWrong)}>{namingProblem}</span>
              </span>
            </NoteAt>
          )}
        </>
      )}
    </GridSeat>
  )
}
