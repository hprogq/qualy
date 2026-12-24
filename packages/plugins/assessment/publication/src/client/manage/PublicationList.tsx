import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, useLoadFailure, usePageQueryState } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import {
  Blank,
  Card,
  Cell,
  LeadWord,
  Table,
  TableHead,
  TableRow,
  TableSkeleton,
} from '@qualy/ui/screen'
import { MegaphoneIcon } from 'lucide-react'
import { pageNumber } from '@qualy/api-kit/schema'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi } from '../api.ts'
import { PagerFoot } from '../PagerFoot.tsx'
import { listRead } from '../reads.ts'
import { StateMark } from '../StateMark.tsx'
import { useMoment, useWindowWords } from '../words.ts'

// Every publication of the round, the newest first.

const COLUMNS =
  'minmax(9rem, 1.4fr) minmax(11rem, 1fr) minmax(12rem, 1.3fr) minmax(7rem, 0.9fr) 4.5rem 6rem'

const HEADERS = () => [
  m.set_name(),
  m.fact_asOf(),
  m.fact_window(),
  m.fact_others(),
  m.fact_people(),
  m.list_state(),
]

export function PublicationList({
  batchId,
  onOpen,
}: {
  batchId: string
  onOpen: (id: string) => void
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const exact = useMoment()
  const when = useWindowWords()
  const [page, setPage] = usePageQueryState('page')
  const list = useQuery({
    ...query.assessmentPublication.listPublications.queryOptions(
      listRead(batchId, pageNumber(page)),
    ),
    placeholderData: (previous) => previous,
  })
  const found = list.data
  return (
    <AsyncSection
      pending={list.isPending}
      error={list.isError && found === undefined ? failures.of(list.error) : null}
      framed
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void list.refetch()}
      retrying={list.isFetching}
      skeleton={
        <Card>
          <TableSkeleton rows={3} columns={COLUMNS} headers={HEADERS()} openable />
        </Card>
      }
    >
      {found !== undefined &&
        (found.items.length === 0 ? (
          <Blank
            icon={<MegaphoneIcon />}
            title={m.list_none()}
            description={found.canMake ? m.list_noneHint() : m.list_noneClosed()}
          />
        ) : (
          <Card data-testid="publications">
            <Table columns={COLUMNS} openable>
              <TableHead>
                {HEADERS().map((header) => (
                  <span key={header}>{header}</span>
                ))}
              </TableHead>
              {found.items.map((one) => (
                <TableRow
                  key={one.id}
                  data-testid="publication-row"
                  data-state={one.state}
                  onOpen={() => onOpen(one.id)}
                >
                  <Cell lead>
                    <LeadWord>{one.name}</LeadWord>
                  </Cell>
                  <Cell numeric>{exact(one.asOf)}</Cell>
                  <Cell narrow="drop">{when(one)}</Cell>
                  <Cell narrow="drop">{m.others_shown({ shown: one.audience.others })}</Cell>
                  <Cell numeric narrow="drop">
                    {one.people}
                  </Cell>
                  <Cell narrow="end">
                    <StateMark state={one.state} />
                  </Cell>
                </TableRow>
              ))}
            </Table>
            <PagerFoot
              page={found}
              busy={list.isFetching}
              onPage={(next) => setPage(String(next))}
              summary={m.list_total({ total: found.total })}
            />
          </Card>
        ))}
    </AsyncSection>
  )
}
