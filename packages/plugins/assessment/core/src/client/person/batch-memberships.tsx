import { RecordPager } from './RecordPager.tsx'
import { useQuery } from '@qualy/web-runtime/query'
import { usePageQueryState, useLoadFailure, usePageHref, usePageNavigate } from '@qualy/web-runtime'
import { MEMBERSHIPS_PAGE, membershipPageKey, membershipPageOf } from './membership-reads.ts'

import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import {
  Card,
  CardEmpty,
  Cell,
  TableSkeleton,
  LeadWord,
  SectionHead,
  Status,
  Table,
  TableHead,
  TableRow,
} from '@qualy/ui/screen'
import { StatusBadge } from '../batch/StatusBadge.tsx'
import { useWhen } from '@qualy/web-runtime/when'
import { BatchLocalTime } from '../batch/BatchZone.tsx'
import { type ApiResult } from '@qualy/web-runtime/api'
import { type assessmentApi } from '../api.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// The rounds one person took part in: the person's record in the
// administration, and the reader's own account. Roster membership and
// nothing else: what they helped run is the grants screen's story, and what
// they filed is elsewhere. Which person, and asked how, is the caller's.

const styles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  // the offset goes under the time rather than off the end of the cell,
  // whose clip would take it first
  moment: {
    whiteSpace: 'normal',
  },
  momentPart: {
    whiteSpace: 'nowrap',
  },
})

/** one page of a person's rounds, as the api answers */
export type BatchMembershipPage = ApiResult<typeof assessmentApi, 'assessment', 'listUserBatches'>

/** A moment read on the clock of the batch named in this row. */
function RoundMoment({ at, zone }: { at: string; zone: string }) {
  const moment = useWhen(zone).moment(Date.parse(at))
  return (
    <span data-testid="round-moment" {...stylex.props(styles.moment)}>
      <BatchLocalTime at={at} zone={zone}>
        <span {...stylex.props(styles.momentPart)}>{moment}</span>
      </BatchLocalTime>
    </span>
  )
}

const MOMENT_COLUMN = '8.5rem'

export function BatchMemberships({
  queryKey,
  fetchPage,
}: {
  /** what the pages are cached under */
  queryKey: readonly unknown[]
  /** One numbered page. */
  fetchPage: (page: number) => Promise<BatchMembershipPage>
}) {
  const failures = useLoadFailure()
  const navigate = usePageNavigate()
  // a row is a way into the round only for a reader who may open rounds
  const batchReachable = usePageHref('assessment/batch', { params: { batchId: '0' } }) !== undefined

  const [page, setPage] = usePageQueryState(MEMBERSHIPS_PAGE)
  const identity = JSON.stringify(queryKey)
  const rows = useQuery({
    queryKey: membershipPageKey(queryKey, membershipPageOf(page)),
    queryFn: () => fetchPage(membershipPageOf(page)),
    meta: { personalPage: identity },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.meta?.['personalPage'] === identity ? previous : undefined,
  })
  const items = rows.data?.items ?? []

  return (
    <div {...stylex.props(styles.page)}>
      <SectionHead title={m.person_batchesTab()} count={rows.data?.total} />
      <AsyncSection
        pending={rows.isPending}
        error={rows.isError ? failures.of(rows.error) : null}
        retrying={rows.isFetching}
        framed
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void rows.refetch()}
        skeleton={
          <Card>
            <TableSkeleton
              rows={3}
              columns={`minmax(0, 1.4fr) minmax(0, 1fr) 6rem ${MOMENT_COLUMN}`}
              openable={batchReachable}
              headers={[
                m.person_batchColumn(),
                m.person_anchorColumn(),
                m.person_membershipColumn(),
                m.person_includedColumn(),
              ]}
            />
          </Card>
        }
      >
        <Card data-testid="person-batches" tabIndex={-1} aria-busy={rows.isFetching}>
          {items.length === 0 ? (
            <CardEmpty>{m.person_batchesEmpty()}</CardEmpty>
          ) : (
            <Table
              columns={`minmax(0, 1.4fr) minmax(0, 1fr) 6rem ${MOMENT_COLUMN}`}
              openable={batchReachable}
            >
              <TableHead>
                <span>{m.person_batchColumn()}</span>
                <span>{m.person_anchorColumn()}</span>
                <span>{m.person_membershipColumn()}</span>
                <span>{m.person_includedColumn()}</span>
              </TableHead>
              {items.map(({ batch, membership }) => (
                <TableRow
                  key={batch.id}
                  data-testid="person-batch"
                  data-batch-id={batch.id}
                  data-membership={membership.status}
                  {...(batchReachable
                    ? {
                        onOpen: () =>
                          navigate('assessment/batch', { params: { batchId: batch.id } }),
                      }
                    : {})}
                >
                  <Cell lead>
                    <LeadWord>{batch.name}</LeadWord>
                    <StatusBadge status={batch.status} currentPhaseId={batch.currentPhaseId} />
                  </Cell>
                  <Cell title={membership.anchorNodeName ?? undefined}>
                    {membership.anchorNodeName ?? m.person_anchorGone()}
                  </Cell>
                  {/* still in the round or taken off it: what this list is
                      scanned for, kept at the end of the stacked row */}
                  <Cell narrow="end" unlabelled>
                    <Status tone={membership.status === 'excluded' ? 'bad' : 'plain'}>
                      {(membership.status === 'excluded'
                        ? m.person_membershipExcluded
                        : m.person_membershipActive)()}
                    </Status>
                  </Cell>
                  <Cell numeric>
                    <RoundMoment at={membership.includedAt} zone={batch.timezone} />
                  </Cell>
                </TableRow>
              ))}
            </Table>
          )}
          {rows.data !== undefined && (
            <RecordPager
              separated
              result={rows.data}
              busy={rows.isFetching}
              target="person-batches"
              onPage={(next) => setPage(String(next))}
            />
          )}
        </Card>
      </AsyncSection>
    </div>
  )
}
