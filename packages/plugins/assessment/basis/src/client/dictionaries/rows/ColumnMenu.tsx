import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowDownIcon,
  ArrowLeftToLineIcon,
  ArrowRightToLineIcon,
  ArrowUpIcon,
  KeyIcon,
  PaintBucketIcon,
  TagsIcon,
  Trash2Icon,
} from 'lucide-react'
import { Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import {
  type Cells,
  type Column,
  type ColumnKind,
  COLUMNS_MOST,
  KINDS,
  OPTIONS_MOST,
  valuesOf,
} from '../../../dictionaries/columns.ts'
import { KIND } from '../../words/dictionary-words.ts'
import type { View } from '../grid/view.ts'
import {
  changeColumn,
  choosable,
  insertColumns,
  removeColumns,
  setKind,
  type Sheet,
  write,
} from '../sheet/state.ts'
import { FillForm } from './FillForm.tsx'
import { freshColumns } from './fresh-columns.ts'
import { CountedLine, MenuLine, MenuRule } from './MenuLine.tsx'
import { TagBox } from './TagBox.tsx'
import * as m from '#messages'

const styles = stylex.create({
  name: { padding: 2, paddingBlockEnd: 6 },
  form: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, padding: 8 },
  keys: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
})

/** a few of the options, and how many there are */
const optionsWords = (options: readonly string[]): string => {
  if (options.length <= 2) return options.join(m.words_and())
  return m.fields_optionsOf({
    some: options.slice(0, 2).join(m.words_and()),
    count: options.length,
  })
}

function KindForm({
  sheet,
  column,
  onDone,
  onClose,
}: {
  readonly sheet: Sheet
  readonly column: Column
  readonly onDone: (kind: ColumnKind, options: readonly string[]) => void
  readonly onClose: () => void
}) {
  const [kind, setKind_] = useState(column.kind)
  const cells = sheet.rows.map((row) => row.cells)
  const [options, setOptions] = useState<readonly string[]>(() =>
    column.kind === 'choice' ? (column.options ?? []) : valuesOf(cells, column.key),
  )
  const chooses = column.kind === 'choice' || choosable(sheet, column.key)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onDone(kind, options)
      }}
      {...stylex.props(styles.form)}
    >
      <Field label={m.columns_kind()}>
        {(id) => (
          <Select value={kind} onValueChange={(next) => setKind_(next as ColumnKind)}>
            <SelectTrigger id={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KINDS.map((one) => (
                <SelectItem key={one} value={one} disabled={one === 'choice' && !chooses}>
                  {one === 'choice' && !chooses
                    ? m.fields_tooMany({ count: OPTIONS_MOST })
                    : KIND[one][0]()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      {kind === 'choice' && (
        <Field label={m.columns_options()}>
          {() => (
            <TagBox
              framed
              focused
              label={m.columns_options()}
              options={options.slice(0, OPTIONS_MOST)}
              onChange={setOptions}
            />
          )}
        </Field>
      )}
      <div {...stylex.props(styles.keys)}>
        <Button type="button" variant="outline" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button type="submit" data-testid="column-kind-done">
          {m.common_confirm()}
        </Button>
      </div>
    </form>
  )
}

/** what may be done to a column, from its own head */
export function ColumnMenu({
  sheet,
  column,
  blanks,
  view,
  act,
  onView,
  onTry,
  onClose,
}: {
  readonly sheet: Sheet
  readonly column: Column
  /** how many rows have nothing in it */
  readonly blanks: number
  readonly view: View
  readonly act: (to: (sheet: Sheet) => Sheet) => void
  readonly onView: (view: View) => void
  /** shows what some cells would say; null for nothing any more */
  readonly onTry: (cells: ReadonlyMap<string, Cells> | null) => void
  readonly onClose: () => void
}) {
  const { key, name, kind, prime, options = [] } = column
  const [page, setPage] = useState<'menu' | 'kind' | 'fill'>('menu')
  const [text, setText] = useState(name)
  const at = sheet.columns.findIndex((one) => one.key === key)
  const rename = () => {
    const next = text.trim()
    if (next !== '' && next !== name) act((before) => changeColumn(before, key, { name: next }))
  }
  const doing = (does: () => void) => () => {
    rename()
    does()
    onClose()
  }
  const sorted = view.sort?.column === key ? view.sort : null
  const sort = (down: boolean) =>
    doing(() => onView({ ...view, sort: sorted?.down === down ? null : { column: key, down } }))
  const insert = (place: number) => (many: number) =>
    doing(() => act((before) => insertColumns(before, place, freshColumns(before, many))))()
  const [Glyph, word] = [KIND[kind][1], KIND[kind][0]]
  /** the rows with something in them and nothing in this column */
  const empty = sheet.rows.filter(
    ({ cells }) =>
      (cells[key] ?? '') === '' && sheet.columns.some((one) => (cells[one.key] ?? '') !== ''),
  )
  const filling = (said: string) => new Map(empty.map((row) => [row.key, { [key]: said }]))

  if (page === 'kind') {
    return (
      <KindForm
        sheet={sheet}
        column={column}
        onClose={() => setPage('menu')}
        onDone={(next, chosen) => {
          act((before) => {
            const after = setKind(before, new Set([key]), next)
            return next === 'choice' ? changeColumn(after, key, { options: chosen }) : after
          })
          onClose()
        }}
      />
    )
  }
  if (page === 'fill') {
    return (
      <FillForm
        title={m.rows_fillBlanks({ count: blanks })}
        column={column}
        onTry={(said) => onTry(said === null ? null : filling(said))}
        onFill={(said) => {
          act((before) => write(before, filling(said)))
          onClose()
        }}
        onClose={onClose}
      />
    )
  }
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          doing(() => {})()
        }}
        {...stylex.props(styles.name)}
      >
        <Input
          aria-label={m.columns_nameOf({ name })}
          placeholder={m.columns_namePlaceholder()}
          maxLength={63}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={rename}
        />
      </form>
      <MenuLine icon={Glyph} end={word()} more onAct={() => setPage('kind')} testId="column-kind">
        {m.columns_kind()}
      </MenuLine>
      {kind === 'choice' && (
        <MenuLine icon={TagsIcon} end={optionsWords(options)} more onAct={() => setPage('kind')}>
          {m.columns_options()}
        </MenuLine>
      )}
      <MenuLine
        icon={KeyIcon}
        checked={prime}
        // something has to tell the rows apart
        disabled={prime && sheet.columns.filter((one) => one.prime).length === 1}
        onAct={() => act((before) => changeColumn(before, key, { prime: !prime }))}
        testId="column-prime"
      >
        {m.fields_setKey()}
      </MenuLine>
      <MenuRule />
      <MenuLine icon={ArrowUpIcon} checked={sorted?.down === false} onAct={sort(false)}>
        {m.rows_sortUp()}
      </MenuLine>
      <MenuLine icon={ArrowDownIcon} checked={sorted?.down === true} onAct={sort(true)}>
        {m.rows_sortDown()}
      </MenuLine>
      <MenuRule />
      {sheet.columns.length < COLUMNS_MOST && (
        <>
          <CountedLine
            icon={ArrowLeftToLineIcon}
            before={m.fields_insertBefore()}
            after={m.fields_unit()}
            label={m.fields_howMany()}
            most={COLUMNS_MOST - sheet.columns.length}
            testId="column-before"
            onAct={insert(at)}
          />
          <CountedLine
            icon={ArrowRightToLineIcon}
            before={m.fields_insertAfter()}
            after={m.fields_unit()}
            label={m.fields_howMany()}
            most={COLUMNS_MOST - sheet.columns.length}
            testId="column-after"
            onAct={insert(at + 1)}
          />
        </>
      )}
      <MenuLine
        icon={PaintBucketIcon}
        disabled={blanks === 0}
        end={blanks === 0 ? undefined : m.rows_cells({ count: blanks })}
        onAct={() => setPage('fill')}
        testId="column-fill"
      >
        {m.rows_fillBlank()}
      </MenuLine>
      <MenuRule />
      <MenuLine
        icon={Trash2Icon}
        danger
        disabled={sheet.columns.length === 1}
        onAct={doing(() => act((before) => removeColumns(before, new Set([key]))))}
        testId="column-remove"
      >
        {m.fields_remove()}
      </MenuLine>
    </>
  )
}
