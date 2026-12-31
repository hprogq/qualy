import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { keepPreviousData } from '@tanstack/react-query'
import { OutlineRows } from '@qualy/ui/outline'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { ApiResult } from '@qualy/web-runtime/api'
import { basisApi, type DictionaryColumn } from '../../api.ts'
import { columnChanges } from '../../dictionaries/editions/column-changes.ts'
import { Cut, Now } from '../../kit/ChangeLine.tsx'
import { rowsTable } from '../../kit/rows-table.ts'
import { cellWords } from '../../words/dictionary-words.ts'
import { useDescribed } from '../use-described.ts'
import type { BoundDictionary } from '../use-dictionaries.ts'
import { Editions } from './Editions.tsx'
import { windowStyles } from './window-styles.ts'
import * as m from '#messages'

// A later edition of a dictionary a question is looked up in: the rows that
// are otherwise in it, came or went. Whoever does not take it now is told of
// it as before.

const ROWS = 50

type Row = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'listRoundDictionaryChanges'
>['items'][number]
type How = 'changed' | 'added' | 'removed'

const HOW: Readonly<Record<How, () => string>> = {
  changed: m.later_howChanged,
  added: m.change_added,
  removed: m.later_howRemoved,
}

const styles = stylex.create({
  bar: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 16,
    rowGap: 8,
    paddingBlock: '14px 13px',
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  title: { margin: 0, fontSize: 15, lineHeight: '24px', fontWeight: 600 },
  columns: {
    flexShrink: 0,
    margin: 0,
    paddingBlock: '0 13px',
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    listStyle: 'none',
    fontSize: 13.5,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
  },
  room: {
    minHeight: { default: 220, [breakpoints.phone]: 0 },
    flexGrow: 1,
    overflow: 'auto',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    scrollbarWidth: 'thin',
  },
  how: { width: 76, minWidth: 76, paddingInlineStart: 26, fontWeight: 500, whiteSpace: 'nowrap' },
  added: { color: tokens.successForeground },
  removed: { color: tokens.danger },
  gone: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  first: { minWidth: 180, fontWeight: 500 },
  list: { margin: 0, paddingBlock: 0, paddingInline: layout.pageGutter, listStyle: 'none' },
  one: {
    paddingBlock: 13,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 16,
    lineHeight: '24px',
  },
  oneHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  oneName: { minWidth: 0, fontWeight: 600, overflowWrap: 'anywhere' },
  oneHow: { flexShrink: 0, fontSize: 14, fontWeight: 500, color: tokens.surfaceMutedForeground },
  oneSays: { marginBlockStart: 4, fontSize: 15, color: tokens.surfaceMutedForeground },
  what: { marginInlineEnd: 10, color: tokens.mutedForeground },
  between: { marginInlineEnd: 8 },
  foot: {
    flexShrink: 0,
    paddingBlock: 8,
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
})

const howOf = ({ was, now }: Row): How =>
  was === null ? 'added' : now === null ? 'removed' : 'changed'

/** a cell of a row that is still there: what it says, or what it said and says */
function Cell({ row, column }: { row: Row; column: DictionaryColumn }) {
  const said = (cells: Row['now']) => cellWords(column, cells?.[column.key] ?? '')
  const [was, now] = [said(row.was), said(row.now)]
  const how = howOf(row)
  if (how === 'removed') return was
  if (how === 'added' || was === now) return now
  return (
    <>
      {was !== '' && (
        <span {...stylex.props(now !== '' && styles.between)}>
          <Cut>{was}</Cut>
        </span>
      )}
      {now !== '' && <Now>{now}</Now>}
    </>
  )
}

export function LaterDictionary({
  open,
  batchId,
  dictionary,
  held,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  batchId: string
  dictionary: BoundDictionary & { readonly later: NonNullable<BoundDictionary['later']> }
  /** everything the question is looked up in */
  held: readonly BoundDictionary[]
  onTake: (dictionaries: readonly BoundDictionary[]) => void
  onClose: () => void
}) {
  const { id, name, later } = dictionary
  const hand = useIsMobile()
  const failure = useLoadFailure()
  const described = useDescribed(batchId)
  const query = useApiQuery(basisApi).assessmentBasis
  const [only, setOnly] = useState<How | 'all'>('all')
  const [turned, setTurned] = useState(1)
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.listRoundDictionaryChanges.queryOptions({
      params: { batchId, dictionaryId: id },
      query: {
        from: dictionary.editionId,
        page: String(turned),
        limit: String(ROWS),
        ...(only === 'all' ? {} : { how: only }),
      },
    }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
  const kinds = (['changed', 'added', 'removed'] as const).filter((how) => later[how] > 0)
  const rows = later.added + later.changed + later.removed
  /** the columns there are, and those there were and are no more */
  const columns =
    data === undefined
      ? []
      : [
          ...data.to,
          ...data.from.filter(({ key }) => !data.to.some((column) => column.key === key)),
        ]
  const take = () =>
    described.dictionaries(
      held.map((one) => ({
        id: one.id,
        editionId: one.id === id ? later.editionId : one.editionId,
      })),
      (next) => {
        onTake(next)
        onClose()
      },
    )
  return (
    <WorkWindow
      open={open}
      fits={!hand}
      testId="later-dictionary"
      width="57.5rem"
      title={m.later_dictionary()}
      about={<span {...stylex.props(windowStyles.about)}>{name}</span>}
      onClose={onClose}
    >
      <Editions was={dictionary} now={later} />
      <div {...stylex.props(styles.bar)}>
        <h3 {...stylex.props(styles.title)}>
          {rows > 0 ? m.later_rows({ count: rows }) : m.later_columns({ count: later.columns })}
        </h3>
        {kinds.length > 1 && (
          <ToggleGroup
            aria-label={m.later_how()}
            size="line"
            shape="field"
            value={only}
            onValueChange={(next) => {
              if (next === '') return
              setOnly(next as How | 'all')
              setTurned(1)
            }}
          >
            <ToggleGroupItem value="all">{m.later_all()}</ToggleGroupItem>
            {kinds.map((how) => (
              <ToggleGroupItem key={how} value={how}>
                {m.later_kind({ kind: HOW[how](), count: later[how] })}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </div>
      {data !== undefined && later.columns > 0 && (
        <ul {...stylex.props(styles.columns)}>
          {columnChanges(data.from, data.to).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <WorkBody
        first={null}
        second={{
          name: m.later_rows({ count: rows }),
          body: (
            <>
              {rows > 0 && (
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
                      <OutlineRows rows={6} />
                    )
                  ) : hand ? (
                    <ul {...stylex.props(styles.list)}>
                      {data.items.map((row) => (
                        <ChangedRow key={row.key} row={row} columns={columns} />
                      ))}
                    </ul>
                  ) : (
                    <table aria-label={name} {...stylex.props(rowsTable.table)}>
                      <thead>
                        <tr>
                          <th scope="col" {...stylex.props(rowsTable.head, styles.how)}>
                            {m.later_how()}
                          </th>
                          {columns.map(({ key, name: called }) => (
                            <th key={key} scope="col" {...stylex.props(rowsTable.head)}>
                              {called}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((row) => {
                          const how = howOf(row)
                          return (
                            <tr key={row.key} data-how={how}>
                              <td
                                {...stylex.props(
                                  rowsTable.cell,
                                  styles.how,
                                  how === 'added' && styles.added,
                                  how === 'removed' && styles.removed,
                                )}
                              >
                                {HOW[how]()}
                              </td>
                              {columns.map((column, at) => (
                                <td
                                  key={column.key}
                                  {...stylex.props(
                                    rowsTable.cell,
                                    at === 0 && styles.first,
                                    how === 'removed' && styles.gone,
                                  )}
                                >
                                  <Cell row={row} column={column} />
                                </td>
                              ))}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
              {data !== undefined && data.total > data.pageSize && (
                <div {...stylex.props(styles.foot)}>
                  <Pager
                    page={data.page}
                    pageSize={data.pageSize}
                    total={data.total}
                    label={name}
                    compact={hand}
                    touch={hand}
                    onPage={setTurned}
                    summary={m.basis_rowsAt({
                      from: (data.page - 1) * data.pageSize + 1,
                      to: Math.min(data.page * data.pageSize, data.total),
                      total: data.total,
                    })}
                  />
                </div>
              )}
            </>
          ),
        }}
        foot={{
          says: m.later_read(),
          ready: false,
          leave: m.later_keep(),
          key: m.later_take(),
          disabled: described.asking,
          onAct: take,
        }}
        onClose={onClose}
      />
    </WorkWindow>
  )
}

/** the same row in the hand: what it is called, and what is otherwise about it */
function ChangedRow({ row, columns }: { row: Row; columns: readonly DictionaryColumn[] }) {
  const how = howOf(row)
  const [first, ...rest] = columns
  const said = (column: DictionaryColumn, cells: Row['now']) =>
    cellWords(column, cells?.[column.key] ?? '')
  const told = rest.filter((column) =>
    how === 'changed'
      ? said(column, row.was) !== said(column, row.now)
      : said(column, row.was ?? row.now) !== '',
  )
  return (
    <li data-how={how} {...stylex.props(styles.one)}>
      <div {...stylex.props(styles.oneHead)}>
        <span {...stylex.props(styles.oneName, how === 'removed' && styles.gone)}>
          {first !== undefined && <Cell row={row} column={first} />}
        </span>
        <span
          {...stylex.props(
            styles.oneHow,
            how === 'added' && styles.added,
            how === 'removed' && styles.removed,
          )}
        >
          {HOW[how]()}
        </span>
      </div>
      {told.map((column) => (
        <div key={column.key} {...stylex.props(styles.oneSays)}>
          <span {...stylex.props(styles.what)}>{column.name}</span>
          <Cell row={row} column={column} />
        </div>
      ))}
    </li>
  )
}
