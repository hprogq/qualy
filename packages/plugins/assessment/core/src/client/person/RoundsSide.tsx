'use client'
import { useState } from 'react'
import { GraduationCapIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { FolioBody } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import type { PersonContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ListFoot } from '@qualy/web-table/list-foot'
import { assessmentApi } from '../api.ts'
import { personRecordsRead, RECORDS } from './reads.ts'
import { RoundsOutline, RoundsTable } from './RoundsTable.tsx'
import * as m from '#messages'

// The rounds somebody takes part in, as a side of them: of those the reader
// may look into, the latest first.

export default function RoundsSide({ context: { userId } }: { context: PersonContext }) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const [page, setPage] = useState(1)
  const read = useQuery({
    ...query.assessment.listUserBatches.queryOptions(personRecordsRead(userId, page)),
    placeholderData: (before) => before,
  })
  const total = read.data?.total ?? 0
  return (
    <>
      <FolioBody data-testid="person-rounds">
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<RoundsOutline />}
        >
          {total === 0 ? (
            <Nothing icon={GraduationCapIcon} title={m.person_batchesEmpty()} />
          ) : (
            <RoundsTable rows={read.data?.items ?? []} stale={read.isPlaceholderData} />
          )}
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={read.data?.page ?? page}
        size={RECORDS}
        total={total}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.person_batchesTab()}
        shown={m.person_roundsShown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}
