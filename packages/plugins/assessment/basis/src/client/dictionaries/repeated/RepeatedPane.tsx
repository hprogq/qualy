import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { CopyIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace, HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import {
  LoadFailure,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type DictionaryColumn, type RepeatedName } from '../../api.ts'
import { Bar, Work } from '../../charter/Bar.tsx'
import { cellWords, type DictionaryRefusal, dictionaryWords } from '../../words/dictionary-words.ts'
import { REPEATED, repeatedRead } from '../reads.ts'
import { MergeDialog } from './MergeDialog.tsx'
import { RenameRowsDialog } from './RenameRowsDialog.tsx'
import { differsIn, disputedIn, togetherOf } from './together.ts'
import * as m from '#messages'

// The names that stand on more than one row, each with its rows under one
// another and what they do not agree in marked.

const styles = stylex.create({
  says: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  groups: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: 18,
    paddingBlock: '18px 28px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
  },
  group: {
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 12,
    outline: {
      default: 'none',
      ':has([role=group]:focus-visible)': `2px solid ${tokens.focusRing}`,
    },
    backgroundColor: tokens.surface,
  },
  head: {
    display: 'flex',
    minHeight: 48,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingBlock: 6,
    paddingInline: '16px 10px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    backgroundColor: tokens.surfaceInset,
  },
  name: { margin: 0, fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' },
  same: { fontSize: 13, color: tokens.mutedForeground },
  spring: { flexGrow: 1 },
  // the ring is round the card: the column that stays would lie over one in here
  scroll: { overflowX: 'auto', overscrollBehaviorX: 'contain', outline: 'none' },
  table: {
    minWidth: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: 14,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
  },
  th: {
    height: 32,
    paddingInline: 12,
    fontSize: 13,
    fontWeight: 400,
    textAlign: 'start',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  td: {
    height: 38,
    maxWidth: 260,
    paddingInline: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // which row it is stays while the columns go by
  at: {
    position: 'sticky',
    insetInlineStart: 0,
    zIndex: 1,
    width: 92,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surface,
  },
  odd: {
    fontWeight: 500,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 13%, transparent)`,
  },
  empty: { fontWeight: 400, color: tokens.mutedForeground },
})

type Ask = { readonly how: 'merge' | 'rename'; readonly group: RepeatedName }

function Group({
  group,
  columns,
  busy,
  onMerge,
  onRename,
  onDrop,
}: {
  readonly group: RepeatedName
  readonly columns: readonly DictionaryColumn[]
  readonly busy: boolean
  /** missing, with the others, where nothing may be changed */
  readonly onMerge?: (() => void) | undefined
  readonly onRename?: (() => void) | undefined
  readonly onDrop?: (() => void) | undefined
}) {
  const others = columns.filter(({ role }) => role !== 'name')
  const { rows, same, name } = group
  return (
    <section aria-label={name} data-testid="repeated-name" {...stylex.props(styles.group)}>
      <div {...stylex.props(styles.head)}>
        <h3 {...stylex.props(styles.name)}>{name}</h3>
        {same && <span {...stylex.props(styles.same)}>{m.dictionary_sameRows()}</span>}
        <span {...stylex.props(styles.spring)} />
        {onRename !== undefined && !same && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={onRename}>
            {m.dictionary_renameRows()}
          </Button>
        )}
        {same
          ? onDrop !== undefined && (
              <Button size="sm" variant="outline" disabled={busy} onClick={onDrop}>
                {m.dictionary_dropTwins({ count: rows.length - 1 })}
              </Button>
            )
          : onMerge !== undefined && (
              <Button size="sm" variant="outline" disabled={busy} onClick={onMerge}>
                {m.dictionary_mergeRows()}
              </Button>
            )}
      </div>
      <div tabIndex={0} role="group" aria-label={m.rows_title()} {...stylex.props(styles.scroll)}>
        <table {...stylex.props(styles.table)}>
          <thead>
            <tr>
              <th scope="col" {...stylex.props(styles.th, styles.at)}>
                {m.rows_where()}
              </th>
              {others.map(({ key, name: head }) => (
                <th key={key} scope="col" {...stylex.props(styles.th)}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td {...stylex.props(styles.td, styles.at)}>{m.rows_at({ number: row.number })}</td>
                {others.map((column) => {
                  const words = cellWords(column, row.cells[column.key] ?? '')
                  return (
                    <td
                      key={column.key}
                      title={words}
                      {...stylex.props(styles.td, differsIn(rows, column.key) && styles.odd)}
                    >
                      {words === '' ? (
                        <span {...stylex.props(styles.empty)}>{m.rows_empty()}</span>
                      ) : (
                        words
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function RepeatedPane({
  dictionaryId,
  page,
  writable,
  bare = false,
  onPage,
}: {
  readonly dictionaryId: string
  readonly page: number
  readonly writable: boolean
  /** something over it says already what it is */
  readonly bare?: boolean
  readonly onPage: (page: number) => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.listRepeatedNames.queryOptions(repeatedRead(dictionaryId, page)),
    placeholderData: (before) => before,
  })
  const [ask, setAsk] = useState<Ask | null>(null)
  const params = { dictionaryId }
  /** one act after the other, which says what it came to */
  const work = useApiMutation<string, DictionaryRefusal, () => Promise<string>>({
    mutationFn: (act) => act(),
    onSuccess: (words) => {
      setAsk(null)
      toast.success(words)
    },
    onError: (refusal) => toast.error(dictionaryWords(refusal)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  const merge = (group: RepeatedName, cells: Readonly<Record<string, string>>) =>
    work.mutate(async () => {
      await run(
        assessmentBasis.mergeDictionaryRows({
          params,
          payload: { keys: group.rows.map(({ key }) => key), cells },
        }),
      )
      return m.dictionary_merged()
    })

  const columns = data?.columns ?? []
  const nameKey = columns.find(({ role }) => role === 'name')?.key ?? ''
  const groups = data?.items ?? []
  return (
    <Work
      label={m.dictionary_repeated()}
      bar={
        !bare && (
          <Bar
            title={m.dictionary_repeated()}
            {...(data === undefined
              ? {}
              : { note: m.dictionary_repeatedMany({ count: data.total }) })}
          >
            {groups.length > 0 && (
              <span {...stylex.props(styles.says)}>{m.dictionary_repeatedHint()}</span>
            )}
          </Bar>
        )
      }
      foot={
        data !== undefined &&
        data.total > REPEATED && (
          <FolioFoot label={m.dictionary_repeated()}>
            <FootSpace />
            <Pager
              label={m.dictionary_repeated()}
              page={data.page}
              pageSize={REPEATED}
              total={data.total}
              onPage={onPage}
            />
          </FolioFoot>
        )
      }
    >
      {isError && data === undefined ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : data === undefined ? (
        <HandWaits end={false} />
      ) : groups.length === 0 ? (
        <Nothing fills icon={CopyIcon} title={m.dictionary_repeatedNone()} />
      ) : (
        <div {...stylex.props(styles.groups)}>
          {groups.map((group) => (
            <Group
              key={group.rows[0]!.key}
              group={group}
              columns={columns}
              busy={work.isPending}
              {...(writable
                ? {
                    onRename: () => setAsk({ how: 'rename', group }),
                    // where they only add to each other there is nothing to ask
                    onMerge: () =>
                      disputedIn(columns, group.rows).length === 0
                        ? merge(group, togetherOf(columns, group.rows))
                        : setAsk({ how: 'merge', group }),
                    onDrop: () =>
                      work.mutate(async () => {
                        const keys = group.rows.slice(1).map(({ key }) => key)
                        await run(
                          assessmentBasis.removeDictionaryRows({ params, payload: { keys } }),
                        )
                        return m.dictionary_dropped({ count: keys.length })
                      }),
                  }
                : {})}
            />
          ))}
        </div>
      )}
      {ask?.how === 'merge' && (
        <MergeDialog
          group={ask.group}
          columns={columns}
          busy={work.isPending}
          onMerge={(cells) => merge(ask.group, cells)}
          onClose={() => setAsk(null)}
        />
      )}
      {ask?.how === 'rename' && (
        <RenameRowsDialog
          group={ask.group}
          nameKey={nameKey}
          busy={work.isPending}
          onClose={() => setAsk(null)}
          onRename={(names) =>
            work.mutate(async () => {
              for (const { row, name } of names) {
                await run(
                  assessmentBasis.changeDictionaryRow({
                    params: { ...params, key: row.key },
                    payload: { revision: row.revision, cells: { [nameKey]: name } },
                  }),
                )
              }
              return m.dictionary_renamedRows()
            })
          }
        />
      )}
    </Work>
  )
}
