import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Table2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioBody, HandLine, HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Pager } from '@qualy/ui/pager'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { basisApi, type DictionaryColumn, type DictionaryRow } from '../../api.ts'
import { Tag } from '../../kit/Tag.tsx'
import { cellWords } from '../../words/dictionary-words.ts'
import { PAGE, type RowsPlace, rowsRead } from '../reads.ts'
import { useRowWriting } from '../rows/use-row-writing.ts'
import { type OpenRow, RowRise } from './RowRise.tsx'
import * as m from '#messages'

// The rows of a dictionary in the hand: a line to each, with as much of it as
// tells it from the others, and the row itself from below.

const styles = stylex.create({
  seek: { padding: '14px 16px 12px' },
  pages: { paddingBlock: 12, paddingInline: layout.pageGutter },
  end: { display: 'inline-flex', alignItems: 'center', gap: 8 },
})

/** what else it is called, and the first words that are said of it */
const underOf = (columns: readonly DictionaryColumn[], { cells }: DictionaryRow): string =>
  [
    ...columns.filter(({ role }) => role === 'other-names'),
    ...columns.filter(({ role, kind }) => role === null && kind === 'text').slice(0, 1),
  ]
    .map(({ key }) => cells[key] ?? '')
    .filter((cell) => cell !== '')
    .join(m.dictionary_comma())

/** what it is among few, and what is so of it */
const endOf = (columns: readonly DictionaryColumn[], { cells }: DictionaryRow): ReactNode => {
  const so = columns.find(({ kind, key }) => kind === 'flag' && cells[key] === 'true')
  const among = columns.find(({ kind }) => kind === 'choice')
  const words = among === undefined ? '' : cellWords(among, cells[among.key] ?? '')
  if (so === undefined && words === '') return undefined
  return (
    <span {...stylex.props(styles.end)}>
      {so !== undefined && <Tag>{so.name}</Tag>}
      {words}
    </span>
  )
}

export function RowsHand({
  dictionaryId,
  place,
  writable,
  adding,
  onAdding,
  onPlace,
}: {
  readonly dictionaryId: string
  readonly place: RowsPlace
  readonly writable: boolean
  /** a new row is being written */
  readonly adding: boolean
  readonly onAdding: (on: boolean) => void
  readonly onPlace: (place: { readonly search?: string; readonly page?: number }) => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { search } = place
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.listDictionaryRows.queryOptions(rowsRead(dictionaryId, place)),
    meta: { search },
    placeholderData: (before, was) => (was?.meta?.['search'] === search ? before : undefined),
  })
  const writing = useRowWriting(dictionaryId, place)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const open: OpenRow | null = adding
    ? 'fresh'
    : (data?.items.find(({ key }) => key === openKey) ?? null)
  const columns = data?.columns ?? []
  const nameKey = columns.find(({ role }) => role === 'name')?.key ?? ''
  return (
    <>
      <FolioBody>
        <div {...stylex.props(styles.seek)}>
          <Seek
            whole
            label={m.rows_search()}
            sought={search}
            onSeek={(next) => onPlace({ search: next, page: 1 })}
          />
        </div>
        {isError && data === undefined ? (
          <LoadFailure
            size="section"
            failure={failure.of(error)}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : data === undefined ? (
          <HandWaits />
        ) : data.total === 0 ? (
          search === '' ? (
            <Nothing
              fills
              icon={Table2Icon}
              title={m.rows_none()}
              {...(writable ? { says: m.rows_noneHand() } : {})}
            >
              {writable && (
                <Button onClick={() => onAdding(true)}>
                  <PlusIcon aria-hidden />
                  {m.rows_add()}
                </Button>
              )}
            </Nothing>
          ) : (
            <Nothing
              fills
              state="narrowed"
              title={m.rows_noMatch()}
              says={m.library_noMatchHint()}
            />
          )
        ) : (
          data.items.map((row) => (
            <HandLine
              key={row.key}
              name={row.cells[nameKey] || m.rows_unnamed()}
              under={underOf(columns, row) || undefined}
              end={endOf(columns, row)}
              onOpen={() => setOpenKey(row.key)}
            />
          ))
        )}
        {data !== undefined && data.total > PAGE && (
          <div {...stylex.props(styles.pages)}>
            <Pager
              touch
              label={m.rows_title()}
              page={data.page}
              pageSize={PAGE}
              total={data.total}
              summary={m.rows_shown({
                from: (data.page - 1) * PAGE + 1,
                to: Math.min(data.total, data.page * PAGE),
                total: data.total,
              })}
              onPage={(page) => onPlace({ page })}
            />
          </div>
        )}
      </FolioBody>
      <RowRise
        open={open}
        columns={columns}
        writable={writable}
        onWrite={writing.write}
        onAdd={(cells) =>
          void writing.add([cells]).then((many) => {
            if (many !== null) onPlace({ search: '', page: Math.max(1, Math.ceil(many / PAGE)) })
          })
        }
        onRemove={(row) => void writing.remove([row.key])}
        onClose={() => {
          setOpenKey(null)
          onAdding(false)
        }}
      />
    </>
  )
}
