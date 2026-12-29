import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { mainColumn } from '../../../dictionaries/columns.ts'
import type { DictionaryColumn, DictionaryComparison } from '../../api.ts'
import { ChangeLine, Differs } from '../../kit/ChangeLine.tsx'
import { cellWords } from '../../words/dictionary-words.ts'
import { columnChanges } from './column-changes.ts'
import * as m from '#messages'

// What is otherwise in a dictionary than it was: its columns first, and then
// row by row the cells that say something else.

const styles = stylex.create({
  cells: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(140px) minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 1,
  },
  what: { fontSize: 13, color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  gone: { color: tokens.mutedForeground },
  list: { margin: 0, padding: 0, listStyle: 'none' },
})

type Row = DictionaryComparison['items'][number]

const nameOf = (columns: readonly DictionaryColumn[], cells: Row['now']): string =>
  cells?.[mainColumn(columns, cells === null ? [] : [cells])?.key ?? ''] ?? ''

function RowChange({
  row: { was, now },
  from,
  to,
}: {
  readonly row: Row
  readonly from: readonly DictionaryColumn[]
  readonly to: readonly DictionaryColumn[]
}) {
  const how = was === null ? 'added' : now === null ? 'removed' : 'changed'
  const before = new Map(from.map((column) => [column.key, column]))
  const name = nameOf(to, now) || nameOf(from, was)
  const columns = how === 'removed' ? from : to
  const said = (column: DictionaryColumn | undefined, cells: Row['now']) =>
    column === undefined ? '' : cellWords(column, cells?.[column.key] ?? '')
  const lines = columns.flatMap((column) => {
    const [old, is] = [said(before.get(column.key), was), said(column, now)]
    if (how === 'changed') return old === is ? [] : [{ column, old, is }]
    // the name of a row that came or went stands before it already
    const only = how === 'added' ? is : old
    return only === '' || only === name ? [] : [{ column, old: only, is: only }]
  })
  return (
    <ChangeLine
      roomy
      testId="row-change"
      how={how}
      name={name || m.rows_unnamed()}
      under={
        how === 'added' ? m.change_added() : how === 'removed' ? m.change_removed() : undefined
      }
    >
      <span {...stylex.props(styles.cells, how === 'removed' && styles.gone)}>
        {lines.map(({ column, old, is }) => (
          <span key={column.key} style={{ display: 'contents' }}>
            <span {...stylex.props(styles.what)}>{column.name}</span>
            <Differs was={old} now={is} />
          </span>
        ))}
      </span>
    </ChangeLine>
  )
}

export function Changes({ comparison }: { readonly comparison: DictionaryComparison }) {
  const { from, to, items, page } = comparison
  const columns = page === 1 ? columnChanges(from, to) : []
  return (
    <>
      {columns.length > 0 && (
        <ChangeLine roomy testId="column-changes" how="changed" name={m.fields_title()}>
          <ul {...stylex.props(styles.list)}>
            {columns.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </ChangeLine>
      )}
      {items.map((row) => (
        <RowChange key={row.key} row={row} from={from} to={to} />
      ))}
    </>
  )
}
