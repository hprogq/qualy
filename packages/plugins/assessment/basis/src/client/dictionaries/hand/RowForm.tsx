import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { useLocale } from '@qualy/web-i18n'
import type { Cells } from '../../../dictionaries/columns.ts'
import type { DictionaryColumn } from '../../api.ts'
import * as m from '#messages'

const styles = stylex.create({
  form: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 },
})

/** a choice that empties the cell: a list has no use for one without a name */
const NONE = '\u0000'
const WHOLE_DAY = /^\d{4}-\d{2}-\d{2}$/u

/** what stands in a cell, in the way its column is for */
function CellField({
  id,
  column: { name, kind, role, options = [] },
  cell,
  locale,
  onWrite,
}: {
  readonly id: string
  readonly column: DictionaryColumn
  readonly cell: string
  readonly locale: string
  readonly onWrite: (cell: string) => void
}): ReactNode {
  const picks =
    kind === 'flag'
      ? ([
          ['true', m.rows_yes()],
          ['false', m.rows_no()],
        ] as const)
      : kind === 'choice'
        ? options.map((one) => [one, one] as const)
        : null
  if (picks !== null) {
    return (
      <Select
        value={picks.some(([value]) => value === cell) ? cell : undefined}
        onValueChange={(next) => onWrite(next === NONE ? '' : next)}
      >
        <SelectTrigger id={id} aria-label={name}>
          <SelectValue placeholder={cell || m.rows_pickPlaceholder({ name })} />
        </SelectTrigger>
        <SelectContent>
          {picks.map(([value, word]) => (
            <SelectItem key={value} value={value}>
              {word}
            </SelectItem>
          ))}
          {cell !== '' && <SelectItem value={NONE}>{m.rows_empty()}</SelectItem>}
        </SelectContent>
      </Select>
    )
  }
  // a month, or words that are no day, are written on as they are
  if (kind === 'date' && (cell === '' || WHOLE_DAY.test(cell))) {
    return (
      <DatePicker
        id={id}
        value={cell === '' ? null : cell}
        onChange={(day) => onWrite(day ?? '')}
        localeTag={locale}
        placeholder={m.charter_effectivePlaceholder()}
        clearLabel={m.charter_effectiveClear()}
      />
    )
  }
  return (
    <Input
      id={id}
      value={cell}
      maxLength={2_000}
      {...(kind === 'number' ? { inputMode: 'decimal' as const } : {})}
      placeholder={
        role === 'other-names' ? m.rows_otherNamesPlaceholder() : m.rows_cellPlaceholder({ name })
      }
      onChange={(event) => onWrite(event.target.value)}
    />
  )
}

/** a row of a dictionary written field by field, where there is no room for its table */
export function RowForm({
  columns,
  cells,
  onWrite,
}: {
  readonly columns: readonly DictionaryColumn[]
  readonly cells: Cells
  readonly onWrite: (cells: Cells) => void
}) {
  const locale = useLocale()
  return (
    <div {...stylex.props(styles.form)}>
      {columns.map((column) => (
        <Field key={column.key} label={column.name} required={column.role === 'name'}>
          {(id) => (
            <CellField
              id={id}
              column={column}
              cell={cells[column.key] ?? ''}
              locale={locale}
              onWrite={(cell) => onWrite({ ...cells, [column.key]: cell })}
            />
          )}
        </Field>
      ))}
    </div>
  )
}
