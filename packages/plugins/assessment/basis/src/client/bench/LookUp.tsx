import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { ReviewBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Words } from '@qualy/ui/outline'
import { Seek } from '@qualy/web-table/seek'
import type { ApiResult } from '@qualy/web-runtime/api'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { cellWords } from '../words/dictionary-words.ts'
import { benchStyles as styles } from './bench-styles.ts'
import * as m from '#messages'

// The rows of a list that come near to what somebody wrote. It begins with
// what the claim is called, and is a hint: which row is meant, and whether
// any is, the reader says.

type Lookup = ApiResult<typeof basisApi, 'assessmentBasis', 'lookUpForClaim'>
type Found = Lookup['rows'][number]

const HOW: Readonly<Record<Found['why']['how'], () => string>> = {
  same: m.look_same,
  inside: m.look_inside,
  part: m.look_part,
  short: m.look_short,
  letters: m.look_letters,
}

function Row({ row, columns }: { row: Found; columns: Lookup['dictionaries'][number]['columns'] }) {
  const name = columns.find(({ role }) => role === 'name')
  const said = columns.filter(({ key, role }) => role !== 'name' && (row.cells[key] ?? '') !== '')
  return (
    <li data-testid="found-row" {...stylex.props(styles.found)}>
      <div {...stylex.props(styles.foundHead)}>
        <span {...stylex.props(styles.foundName)}>
          {name === undefined ? row.why.name : row.cells[name.key]}
        </span>
        <span {...stylex.props(styles.foundHow, row.why.how === 'same' && styles.exact)}>
          {HOW[row.why.how]()}
        </span>
      </div>
      {said.length > 0 && (
        <dl {...stylex.props(styles.says)}>
          {said.map((column) => (
            <Pair
              key={column.key}
              name={column.name}
              value={cellWords(column, row.cells[column.key]!)}
            />
          ))}
        </dl>
      )}
    </li>
  )
}

const Pair = ({ name, value }: { name: string; value: string }) => (
  <>
    <dt {...stylex.props(styles.key)}>{name}</dt>
    <dd {...stylex.props(styles.value)}>{value}</dd>
  </>
)

export function LookUp({
  context,
  dictionary,
  onBack,
}: {
  readonly context: ReviewBasisContext
  readonly dictionary: { readonly id: string; readonly name: string; readonly rows: number }
  readonly onBack: () => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const [words, setWords] = useState(context.called ?? '')
  const asked = words.trim()
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.lookUpForClaim.queryOptions({
      params: { instanceId: context.instanceId },
      query: { q: asked, dictionary: dictionary.id },
    }),
    enabled: asked !== '',
    // the rows before stay until the next ones are there
    placeholderData: (before: Lookup | undefined) => before,
    staleTime: 60_000,
  })
  const columns = data?.dictionaries[0]?.columns ?? []
  return context.page({
    name: dictionary.name,
    note: m.rows_many({ count: dictionary.rows }),
    onBack,
    head: <Seek whole label={m.look_find()} sought={words} onSeek={setWords} />,
    children:
      asked === '' ? (
        <p {...stylex.props(styles.quiet)}>{m.look_first()}</p>
      ) : data === undefined ? (
        isError ? (
          <LoadFailure
            size="section"
            failure={failure.of(error)}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : (
          <Words w={200} />
        )
      ) : data.rows.length === 0 ? (
        <p {...stylex.props(styles.quiet)}>{m.look_none()}</p>
      ) : (
        <ul aria-label={dictionary.name} {...stylex.props(styles.list)}>
          {data.rows.map((row) => (
            <Row key={row.key} row={row} columns={columns} />
          ))}
        </ul>
      ),
  })
}
