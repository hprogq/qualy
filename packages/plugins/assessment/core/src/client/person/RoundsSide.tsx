'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { GraduationCapIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineTable } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure, usePageHref, usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { assessmentApi } from '../api.ts'
import { StatusBadge } from '../batch/StatusBadge.tsx'
import { membershipWords } from './membership-words.ts'
import { personRecordsRead, RECORDS } from './reads.ts'
import * as m from '#messages'

// The rounds somebody takes part in, as a side of them: of those the reader
// may look into, the latest first.

const styles = stylex.create({
  name: { fontWeight: 600 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  soft: { color: tokens.surfaceMutedForeground },
  bad: { color: tokens.warningForeground },
})

export default function RoundsSide({ context: { userId } }: { context: PersonContext }) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const navigate = usePageNavigate()
  const reachable = usePageHref('assessment/batch', { params: { batchId: '0' } }) !== undefined
  const [page, setPage] = useState(1)
  const read = useQuery({
    ...query.assessment.listUserBatches.queryOptions(personRecordsRead(userId, page)),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const open = (batchId: string) =>
    reachable ? () => navigate('assessment/batch', { params: { batchId } }) : undefined
  const columns = [
    { key: 'round', name: m.person_batchColumn() },
    { key: 'unit', name: m.person_anchorColumn(), width: 190 },
    { key: 'state', name: m.person_membershipColumn(), width: 92 },
    { key: 'at', name: m.person_includedColumn(), width: 138 },
  ]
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
          skeleton={<OutlineTable exact columns={columns} />}
        >
          {total === 0 ? (
            <Nothing icon={GraduationCapIcon} title={m.person_batchesEmpty()} />
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.person_batchesTab()}
                  width={640}
                  rows={rows}
                  rowKey={({ batch }) => batch.id}
                  stale={read.isPlaceholderData}
                  onOpen={reachable ? ({ batch }) => open(batch.id)?.() : undefined}
                  columns={columns}
                  cell={({ batch, membership }, column) => {
                    switch (column) {
                      case 'round':
                        return (
                          <>
                            <span title={batch.name} {...stylex.props(styles.cut, styles.name)}>
                              {batch.name}
                            </span>
                            <StatusBadge
                              status={batch.status}
                              currentPhaseId={batch.currentPhaseId}
                            />
                          </>
                        )
                      case 'unit':
                        return (
                          <span {...stylex.props(styles.cut, styles.soft)}>
                            {membership.anchorNodeName ?? m.person_anchorGone()}
                          </span>
                        )
                      case 'state':
                        return (
                          <span
                            {...stylex.props(
                              membership.status === 'excluded' ? styles.bad : styles.soft,
                            )}
                          >
                            {membershipWords(membership.status)}
                          </span>
                        )
                      default:
                        return (
                          <span {...stylex.props(styles.soft)}>
                            {when.day(Date.parse(membership.includedAt))}
                          </span>
                        )
                    }
                  }}
                />
              </AtWidth>
              <AtWidth below={768}>
                {rows.map(({ batch, membership }) => (
                  <HandLine
                    key={batch.id}
                    name={batch.name}
                    under={membership.anchorNodeName ?? m.person_anchorGone()}
                    end={membershipWords(membership.status)}
                    onOpen={open(batch.id)}
                  />
                ))}
              </AtWidth>
            </>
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
