'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileTextIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure, usePageHref, usePageNavigate } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot } from '@qualy/web-table/list-foot'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { assessmentApi } from '../api.ts'
import { entryStatusMessage } from '../entry/model.ts'
import { personRecordsRead, RECORDS } from './reads.ts'
import * as m from '#messages'

// What somebody filed, as a side of them, across the rounds the reader may look
// into. A line leads to the claim, which is handled in its own round.

type Claim = ApiResult<typeof assessmentApi, 'assessment', 'listUserEntries'>['items'][number]

const SOURCE: Record<Claim['source'], () => string> = {
  self: m.entry_sourceSelf,
  proxy: m.entry_sourceProxy,
  record: m.entry_sourceRecord,
  import: m.entry_sourceImport,
  system: m.entry_sourceSystem,
}

const styles = stylex.create({
  name: { fontWeight: 600 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  soft: { color: tokens.surfaceMutedForeground },
  quiet: { fontSize: 13, color: tokens.mutedForeground },
})

export default function ClaimsSide({ context: { userId } }: { context: PersonContext }) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const navigate = usePageNavigate()
  const reachable =
    usePageHref('assessment/batch-claims', { params: { batchId: '0' } }) !== undefined
  const [page, setPage] = useState(1)
  const read = useQuery({
    ...query.assessment.listUserEntries.queryOptions(personRecordsRead(userId, page)),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const open = ({ id, batchId }: Claim) =>
    navigate('assessment/batch-claims', { params: { batchId }, search: { claim: id } })
  const columns: readonly PlainColumn[] = [
    { key: 'item', name: m.person_columnItem(), waits: 'two' },
    { key: 'status', name: m.person_columnStatus(), width: 96 },
    { key: 'source', name: m.person_columnSource(), width: 104 },
    { key: 'at', name: m.person_columnWhen(), width: 184 },
  ]
  return (
    <>
      <FolioBody data-testid="person-claims">
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<WaitingPlain columns={columns} />}
        >
          {total === 0 ? (
            <Nothing icon={FileTextIcon} title={m.person_entriesEmpty()} />
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.person_entriesTab()}
                  width={640}
                  rows={rows}
                  rowKey={({ id }) => id}
                  stale={read.isPlaceholderData}
                  onOpen={reachable ? open : undefined}
                  columns={columns}
                  cell={(claim, column) => {
                    switch (column) {
                      case 'item':
                        return (
                          <>
                            <span
                              title={claim.itemTitle}
                              {...stylex.props(styles.cut, styles.name)}
                            >
                              {claim.itemTitle}
                            </span>
                            <span
                              title={claim.batchName}
                              {...stylex.props(styles.cut, styles.quiet)}
                            >
                              {claim.batchName}
                            </span>
                          </>
                        )
                      case 'status':
                        return entryStatusMessage[claim.status]()
                      case 'source':
                        return <span {...stylex.props(styles.soft)}>{SOURCE[claim.source]()}</span>
                      default:
                        return (
                          <span {...stylex.props(styles.soft)}>
                            {when.moment(Date.parse(claim.createdAt))}
                          </span>
                        )
                    }
                  }}
                />
              </AtWidth>
              <AtWidth below={768}>
                {rows.map((claim) => (
                  <HandLine
                    key={claim.id}
                    name={claim.itemTitle}
                    under={claim.batchName}
                    end={
                      <>
                        {entryStatusMessage[claim.status]()}
                        <br />
                        {when.day(Date.parse(claim.createdAt))}
                      </>
                    }
                    onOpen={reachable ? () => open(claim) : undefined}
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
        label={m.person_entriesTab()}
        shown={m.person_claimsShown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}
