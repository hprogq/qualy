'use client'
import { GraduationCapIcon } from 'lucide-react'
import { pageNumber } from '@qualy/api-kit/schema'
import { AsyncSection } from '@qualy/ui/admin'
import { FolioBody, FolioHead, FolioPage, FolioSheet } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  ScreenFill,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ListFoot } from '@qualy/web-table/list-foot'
import { assessmentApi } from '../api.ts'
import { OWN_PAGE, ownRoundsRead, RECORDS } from './reads.ts'
import { RoundsOutline, RoundsTable } from './RoundsTable.tsx'
import * as m from '#messages'

// The rounds the reader takes part in, under their own account: the same list
// whoever administers them reads, asked about themselves.

export default function MyBatchesPage() {
  usePageTitle(m.person_batchesTab())
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const [at, setAt] = usePageQueryState(OWN_PAGE)
  const page = pageNumber(at === '' ? undefined : at)
  const read = useQuery({
    ...query.assessment.listMyBatches.queryOptions(ownRoundsRead(page)),
    placeholderData: (before) => before,
  })
  const total = read.data?.total ?? 0
  return (
    <>
      <ScreenFill from="tablet" />
      <FolioPage title={m.person_batchesTab()} opened="">
        <FolioSheet>
          <FolioHead ruled page={m.person_batchesTab()} title={m.person_batchesTab()} />
          <FolioBody data-testid="own-rounds">
            <AsyncSection
              pending={read.isPending}
              error={read.isError && read.data === undefined ? failures.of(read.error) : null}
              retrying={read.isFetching}
              headingLevel={3}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void read.refetch()}
              skeleton={<RoundsOutline phases />}
            >
              {total === 0 ? (
                <Nothing
                  icon={GraduationCapIcon}
                  title={m.person_batchesEmpty()}
                  says={m.person_ownRoundsNone()}
                />
              ) : (
                <RoundsTable phases rows={read.data?.items ?? []} stale={read.isPlaceholderData} />
              )}
            </AsyncSection>
          </FolioBody>
          <ListFoot
            page={read.data?.page ?? page}
            size={RECORDS}
            total={total}
            moves={{ go: ({ page: next }) => setAt(next === 1 ? '' : String(next ?? 1)) }}
            label={m.person_batchesTab()}
            shown={m.person_roundsShown}
            picked={null}
            onDrop={() => {}}
          />
        </FolioSheet>
      </FolioPage>
    </>
  )
}
