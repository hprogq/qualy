import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { mainColumn } from '../../dictionaries/columns.ts'
import { cellWords } from '../words/dictionary-words.ts'
import type { FoundRow, Looked, Lookup } from './use-looking-up.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  quiet: { margin: 0, paddingBlock: 4, fontSize: 13, color: tokens.mutedForeground },
  found: {
    paddingBlock: 11,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  head: { display: 'flex', alignItems: 'baseline', gap: 10 },
  name: { minWidth: 0, fontWeight: 600, overflowWrap: 'anywhere' },
  how: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  exact: { color: tokens.successForeground },
  says: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(38%) minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 3,
    margin: 0,
    marginBlockStart: 5,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
  },
  key: { color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  value: { margin: 0, overflowWrap: 'anywhere' },
})

const HOW: Readonly<Record<FoundRow['why']['how'], () => string>> = {
  same: m.look_same,
  inside: m.look_inside,
  part: m.look_part,
  short: m.look_short,
  letters: m.look_letters,
}

/** a row by its name, with whatever else it says under that */
export function RowSaid({
  cells,
  columns,
  name: called = '',
  children,
}: {
  readonly cells: Readonly<Record<string, string>>
  readonly columns: Lookup['dictionaries'][number]['columns']
  /** what it goes by where no column of it is a name */
  readonly name?: string
  /** at the end of the line of its name */
  readonly children?: ReactNode
}) {
  const name = mainColumn(columns, [cells])
  const said = columns.filter(({ key }) => key !== name?.key && (cells[key] ?? '') !== '')
  return (
    <li data-testid="found-row" {...stylex.props(styles.found)}>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.name)}>{name === undefined ? called : cells[name.key]}</span>
        {children}
      </div>
      {said.length > 0 && (
        <dl {...stylex.props(styles.says)}>
          {said.map((column) => (
            <Pair
              key={column.key}
              name={column.name}
              value={cellWords(column, cells[column.key]!)}
            />
          ))}
        </dl>
      )}
    </li>
  )
}

const Row = ({
  row,
  columns,
}: {
  row: FoundRow
  columns: Lookup['dictionaries'][number]['columns']
}) => (
  <RowSaid cells={row.cells} columns={columns} name={row.why.name}>
    <span {...stylex.props(styles.how, row.why.how === 'same' && styles.exact)}>
      {HOW[row.why.how]()}
    </span>
  </RowSaid>
)

const Pair = ({ name, value }: { name: string; value: string }) => (
  <>
    <dt {...stylex.props(styles.key)}>{name}</dt>
    <dd {...stylex.props(styles.value)}>{value}</dd>
  </>
)

/** the rows of a list that come near to what somebody wrote: which is meant, if any, they say */
export function LookedUp({ name, looked }: { readonly name: string; readonly looked: Looked }) {
  const { asked, data, isError, error, refetch, isFetching } = looked
  const failure = useLoadFailure()
  if (asked === '') return <p {...stylex.props(styles.quiet)}>{m.look_first()}</p>
  if (data === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <Words w={200} />
    )
  }
  if (data.rows.length === 0) return <p {...stylex.props(styles.quiet)}>{m.look_none()}</p>
  const columns = data.dictionaries[0]?.columns ?? []
  return (
    <ul aria-label={name} {...stylex.props(styles.list)}>
      {data.rows.map((row) => (
        <Row key={row.key} row={row} columns={columns} />
      ))}
    </ul>
  )
}
