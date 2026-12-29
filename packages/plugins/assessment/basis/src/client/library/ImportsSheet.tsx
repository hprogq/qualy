import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { FileCheckIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioLine, FolioTabs, HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Tabs } from '@qualy/ui/tabs'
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
import { ListFoot } from '@qualy/web-table/list-foot'
import { basisApi, type Overview } from '../api.ts'
import { PublishDialog } from '../charter/PublishDialog.tsx'
import { refusalWords } from '../words/refusal-words.ts'
import { ImportRow, UploadRow } from './ImportRow.tsx'
import { importsRead, type LibraryPlace, NEEDS, type Need } from './reads.ts'
import type { Uploads } from './use-uploads.ts'
import * as m from '#messages'

const styles = stylex.create({
  note: { color: tokens.mutedForeground },
  list: { margin: 0, padding: 0, listStyle: 'none', fontSize: 14, lineHeight: '22px' },
  whole: { display: 'contents' },
})

/** while something is being read, the list is asked for again so often */
const AGAIN = 2_500

const TAB: Readonly<Record<Need, () => string>> = {
  attention: m.need_attention,
  reading: m.need_reading,
  proofreading: m.need_proofreading,
  ready: m.need_ready,
}

/** publishes everything there is nothing left to look at in, one after another */
function PublishAll({ many }: { readonly many: number }) {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const all = useApiMutation<
    number,
    | Effect.Error<ReturnType<typeof assessmentBasis.listCharterImports>>
    | Effect.Error<ReturnType<typeof assessmentBasis.publishCharter>>
  >({
    mutationFn: async () => {
      const { items } = await run(
        assessmentBasis.listCharterImports({ query: { need: 'ready', limit: '200', page: '1' } }),
      )
      for (const { charterId, editionId, revision, number } of items) {
        await run(
          assessmentBasis.publishCharter({
            params: { charterId },
            payload: { editionId, revision, label: m.version_name({ number }) },
          }),
        )
      }
      return items.length
    },
    onSuccess: (count) => toast.success(m.publish_allDone({ count })),
    onError: (error) => toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() }),
  })
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={all.isPending}
      onClick={() => all.mutate()}
      data-testid="publish-ready"
    >
      {m.publish_all({ count: many })}
    </Button>
  )
}

/** the files that are not in the library yet, and what each of them waits for */
export function ImportsSheet({
  place,
  overview,
  uploads,
  importKey,
  onNeed,
  onPage,
}: {
  readonly place: LibraryPlace
  readonly overview: Overview | undefined
  readonly uploads: Uploads
  readonly importKey: React.ReactNode
  readonly onNeed: (need: Need | null) => void
  readonly onPage: (page: number) => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const [publishing, setPublishing] = useState<string | null>(null)
  const listed = useQuery({
    ...query.listCharterImports.queryOptions(importsRead(place)),
    refetchInterval: ({ state }) =>
      state.data?.items.some(({ need }) => need === 'reading') ? AGAIN : false,
  })
  const counts = overview?.inHand
  const { data } = listed
  const files = place.need === null && place.page === 1 ? uploads.files : []
  const none = data !== undefined && data.items.length + files.length === 0
  return (
    <Tabs
      value={place.need ?? 'all'}
      onValueChange={(value) => onNeed(NEEDS.find((one) => one === value) ?? null)}
      className={stylex.props(styles.whole).className}
    >
      <FolioHead
        page={m.library_title()}
        title={m.imports_title()}
        contentsLabel={m.library_title()}
        note={<span {...stylex.props(styles.note)}>{m.imports_note()}</span>}
        keys={importKey}
      />
      <FolioLine
        tail={counts !== undefined && counts.ready > 0 && <PublishAll many={counts.ready} />}
      >
        <FolioTabs
          label={m.imports_state()}
          chosen={place.need ?? 'all'}
          tabs={[
            { value: 'all', name: m.need_all(), count: counts?.all },
            ...NEEDS.map((need) => ({
              value: need,
              name: TAB[need](),
              count: counts?.[need],
              due: need === 'attention',
            })),
          ]}
        />
      </FolioLine>
      <FolioBody>
        {listed.isError && data === undefined ? (
          <LoadFailure
            size="section"
            failure={failure.of(listed.error)}
            onRetry={() => void listed.refetch()}
            retrying={listed.isFetching}
          />
        ) : data === undefined ? (
          <HandWaits end={false} />
        ) : none ? (
          <Nothing
            fills
            icon={FileCheckIcon}
            title={m.imports_none()}
            says={m.imports_noneHint()}
          />
        ) : (
          <ul {...stylex.props(styles.list)}>
            {files.map((file) => (
              <UploadRow key={file.id} file={file} onDrop={() => uploads.drop(file.id)} />
            ))}
            {data.items.map((one) => (
              <ImportRow
                key={one.editionId}
                one={one}
                onPublish={() => setPublishing(one.charterId)}
              />
            ))}
          </ul>
        )}
      </FolioBody>
      {data !== undefined && data.total > data.pageSize && (
        <ListFoot
          page={data.page}
          size={data.pageSize}
          total={data.total}
          moves={{ go: ({ page = 1 }) => onPage(page) }}
          label={m.imports_title()}
          shown={m.list_shown}
          picked={null}
          onDrop={() => {}}
        />
      )}
      <PublishDialog charterId={publishing} onClose={() => setPublishing(null)} />
    </Tabs>
  )
}
