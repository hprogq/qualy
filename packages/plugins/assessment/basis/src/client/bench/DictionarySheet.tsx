import { Fragment, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { ReviewPieceContext } from '@qualy/plugin-assessment/surfaces'
import { Button } from '@qualy/ui/button'
import { OutlineRows } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { LoadFailure, useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { mainColumn } from '../../dictionaries/columns.ts'
import { basisApi } from '../api.ts'
import { useClaimLookup } from '../reading/use-looking-up.ts'
import { cellWords } from '../words/dictionary-words.ts'
import * as m from '#messages'

// A list beside the claim whose name is looked up in it: the rows that come
// near to what the claim says first, with what they share with it marked, and
// all of them after that, because it matters as much that something is not in
// it.

const styles = stylex.create({
  find: { width: { default: 220, [breakpoints.phone]: '100%' } },
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '21px',
  },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    height: 40,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 600,
    textAlign: 'start',
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surface,
  },
  cell: {
    minWidth: { default: 96, [breakpoints.phone]: 72 },
    height: 37,
    paddingBlock: 7,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    borderInlineStartWidth: { default: 1, ':first-child': 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    overflowWrap: 'anywhere',
  },
  first: {
    minWidth: { default: 200, [breakpoints.phone]: 150 },
    paddingInlineStart: { default: 20, [breakpoints.phone]: layout.pageGutter },
    fontWeight: 500,
  },
  band: {
    height: 36,
    paddingInlineStart: 20,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 13,
    fontWeight: 600,
    textAlign: 'start',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 2%, ${tokens.surface})`,
  },
  shared: {
    borderRadius: 3,
    color: 'inherit',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
  },
  quiet: { margin: 0, padding: 20, fontSize: 14, color: tokens.mutedForeground },
  more: { display: 'flex', justifyContent: 'center', paddingBlock: 12 },
})

/** the stretches of a name that the words sought have as well, two letters and longer */
const sharedIn = (name: string, sought: string): readonly (readonly [string, boolean])[] => {
  const pieces: [string, boolean][] = []
  const add = (text: string, same: boolean) => {
    const last = pieces.at(-1)
    if (last !== undefined && last[1] === same) last[0] += text
    else pieces.push([text, same])
  }
  for (let at = 0; at < name.length;) {
    let long = 0
    while (at + long < name.length && sought.includes(name.slice(at, at + long + 1))) long += 1
    if (long >= 2) add(name.slice(at, at + long), true)
    else add(name[at]!, false)
    at += long >= 2 ? long : 1
  }
  return pieces
}

function Name({ name, sought }: { name: string; sought: string }) {
  return sought === ''
    ? name
    : sharedIn(name, sought).map(([text, same], at) =>
        same ? (
          <mark key={at} {...stylex.props(styles.shared)}>
            {text}
          </mark>
        ) : (
          <Fragment key={at}>{text}</Fragment>
        ),
      )
}

export function DictionarySheet({
  instanceId,
  dictionary: { id, name, rows: many },
  called,
  frame,
}: {
  readonly instanceId: string
  readonly dictionary: { readonly id: string; readonly name: string; readonly rows: number }
  /** what the claim is called, which the nearest rows are looked for by; empty for nothing */
  readonly called: string
  readonly frame: ReviewPieceContext['frame']
}) {
  const [search, setSearch] = useState('')
  const hand = useIsBelow(768)
  const api = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const runApi = useRunApi()
  const failure = useLoadFailure()
  const near = useClaimLookup(instanceId, id, called).data
  const asked = {
    params: { instanceId, dictionaryId: id },
    query: { limit: '50', ...(search.trim() === '' ? {} : { search: search.trim() }) },
  }
  const list = useInfiniteQuery({
    queryKey: [...query.listRowsForClaim.key(asked), 'pages'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      runApi(
        api.assessmentBasis.listRowsForClaim({
          ...asked,
          query: { ...asked.query, page: String(pageParam) },
        }),
      ),
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
    placeholderData: (before) => before,
    staleTime: 60_000,
  })
  const pages = list.data?.pages
  const columns = pages?.[0]?.columns ?? []
  const rows = pages?.flatMap(({ items }) => items) ?? []
  const main = mainColumn(
    columns,
    rows.map(({ cells }) => cells),
  )
  const close = search.trim() === '' ? (near?.rows ?? []) : []
  const line = (key: string, cells: Readonly<Record<string, string>>, sought: string) => (
    <tr key={key} data-testid="dictionary-row">
      {columns.map((column, at) => (
        <td key={column.key} {...stylex.props(styles.cell, at === 0 && styles.first)}>
          {column.key === main?.key ? (
            <Name name={cells[column.key] ?? ''} sought={sought} />
          ) : (
            cellWords(column, cells[column.key] ?? '')
          )}
        </td>
      ))}
    </tr>
  )
  const band = (says: string) => (
    <tr>
      <th colSpan={Math.max(1, columns.length)} scope="colgroup" {...stylex.props(styles.band)}>
        {says}
      </th>
    </tr>
  )
  return frame({
    name,
    note: hand ? undefined : m.rows_many({ count: many }),
    tools: (
      <div {...stylex.props(styles.find)}>
        <Seek whole label={m.look_find()} sought={search} onSeek={setSearch} />
      </div>
    ),
    children:
      list.data === undefined ? (
        list.isError ? (
          <LoadFailure
            size="section"
            failure={failure.of(list.error)}
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : (
          <OutlineRows rows={8} />
        )
      ) : (
        <>
          <table aria-label={name} data-testid="dictionary-sheet" {...stylex.props(styles.table)}>
            <thead>
              <tr>
                {columns.map(({ key, name: called }, at) => (
                  <th
                    key={key}
                    scope="col"
                    {...stylex.props(styles.head, at === 0 && styles.first)}
                  >
                    {called}
                  </th>
                ))}
              </tr>
            </thead>
            {close.length > 0 && (
              <tbody>
                {band(m.look_near())}
                {close.map((row) => line(row.key, row.cells, called))}
              </tbody>
            )}
            <tbody>
              {close.length > 0 && band(m.look_all())}
              {rows.map((row) => line(row.key, row.cells, search.trim()))}
            </tbody>
          </table>
          {rows.length === 0 && <p {...stylex.props(styles.quiet)}>{m.look_none()}</p>}
          {list.hasNextPage && (
            <div {...stylex.props(styles.more)}>
              <Button
                variant="ghost"
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {m.look_more()}
              </Button>
            </div>
          )}
        </>
      ),
  })
}
