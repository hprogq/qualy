import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { keepPreviousData } from '@tanstack/react-query'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineRows } from '@qualy/ui/outline'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { basisApi } from '../../api.ts'
import { labelled } from '../../kit/edition-name.ts'
import { rowsTable } from '../../kit/rows-table.ts'
import { RowSaid } from '../../reading/LookedUp.tsx'
import { cellWords } from '../../words/dictionary-words.ts'
import * as m from '#messages'

// All of a dictionary: as a table from edge to edge, a page at a time, and in
// the hand a row under another. In a window of its own, and beside the
// dictionaries one is chosen from.

const ROWS = 50

const styles = stylex.create({
  head: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 20,
    rowGap: 10,
    paddingBlock: { default: 14, [breakpoints.phone]: 12 },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  titled: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  title: {
    margin: 0,
    fontSize: 17,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    overflowWrap: 'anywhere',
  },
  under: {
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  find: { width: { default: 240, [breakpoints.phone]: '100%' } },
  room: { minHeight: 0, flexGrow: 1, overflow: 'auto', scrollbarWidth: 'thin' },
  // under the name of it
  first: { paddingInlineStart: 26 },
  list: { margin: 0, paddingBlock: 0, paddingInline: layout.pageGutter, listStyle: 'none' },
  foot: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    minHeight: 56,
    boxSizing: 'border-box',
    paddingBlock: 8,
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
})

export interface ReadDictionary {
  readonly id: string
  readonly editionId?: string | undefined
  readonly name: string
  readonly unit: string
  readonly number?: number | undefined
  readonly label?: string | null | undefined
  readonly rows: number
}

export function RowsPane({
  batchId,
  dictionary: { id, editionId, name, unit, number, label = null, rows: many },
  keys,
}: {
  readonly batchId: string
  readonly dictionary: ReadDictionary
  /** what may be done with it, at the end of its foot */
  readonly keys?: ReactNode
}) {
  const hand = useIsMobile()
  const failure = useLoadFailure()
  const query = useApiQuery(basisApi).assessmentBasis
  const [find, setFind] = useState('')
  const [turned, setTurned] = useState(1)
  const search = find.trim()
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.listRoundDictionaryRows.queryOptions({
      params: { batchId, dictionaryId: id },
      query: {
        page: String(turned),
        limit: String(ROWS),
        ...(editionId === undefined ? {} : { edition: editionId }),
        ...(search === '' ? {} : { search }),
      },
    }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
  const from = data === undefined ? 0 : (data.page - 1) * data.pageSize
  const pages = data === undefined ? 1 : Math.ceil(data.total / data.pageSize)
  return (
    <>
      <header {...stylex.props(styles.head)}>
        <div {...stylex.props(styles.titled)}>
          <h3 {...stylex.props(styles.title)}>{name}</h3>
          <span {...stylex.props(styles.under)}>
            {number === undefined
              ? unit
              : m.basis_from({ unit, edition: labelled({ number, label }) })}
          </span>
        </div>
        <div {...stylex.props(styles.find)}>
          <Seek
            whole
            label={m.basis_readFind()}
            sought={find}
            onSeek={(next) => {
              setFind(next)
              setTurned(1)
            }}
          />
        </div>
      </header>
      <div tabIndex={0} {...stylex.props(styles.room)}>
        {data === undefined ? (
          isError ? (
            <LoadFailure
              size="section"
              failure={failure.of(error)}
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : (
            <OutlineRows rows={10} />
          )
        ) : data.items.length === 0 ? (
          <Nothing small state="narrowed" title={m.basis_noRow()} />
        ) : hand ? (
          <ul aria-label={name} {...stylex.props(styles.list)}>
            {data.items.map(({ key, cells }) => (
              <RowSaid key={key} cells={cells} columns={data.columns} />
            ))}
          </ul>
        ) : (
          <table aria-label={name} {...stylex.props(rowsTable.table)}>
            <thead>
              <tr>
                {data.columns.map(({ key, name: called }, at) => (
                  <th
                    key={key}
                    scope="col"
                    {...stylex.props(
                      rowsTable.head,
                      at === 0 && rowsTable.first,
                      at === 0 && styles.first,
                    )}
                  >
                    {called}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map(({ key, cells }) => (
                <tr key={key}>
                  {data.columns.map((column, at) => (
                    <td
                      key={column.key}
                      {...stylex.props(
                        rowsTable.cell,
                        at === 0 && rowsTable.first,
                        at === 0 && styles.first,
                      )}
                    >
                      {cellWords(column, cells[column.key] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <footer {...stylex.props(styles.foot)}>
        <Pager
          page={data?.page ?? 1}
          pageSize={ROWS}
          total={data?.total ?? many}
          label={name}
          compact={hand}
          touch={hand}
          onPage={setTurned}
          summary={
            pages > 1
              ? m.basis_rowsAt({
                  from: from + 1,
                  to: Math.min(from + ROWS, data?.total ?? 0),
                  total: data?.total ?? 0,
                })
              : m.rows_many({ count: data?.total ?? many })
          }
        />
        {keys}
      </footer>
    </>
  )
}
