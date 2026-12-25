import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Skeleton } from '@qualy/ui/skeleton'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { resultsRead, unitsRead } from '../reads.ts'
import { AccountsList, AccountsTools } from './AccountsList.tsx'
import type { ManageAt } from './place.ts'
import { ResultsBand } from './ResultsBand.tsx'
import { useAccounts } from './use-accounts.ts'
import * as m from '#messages'

// How a publication came out: the round or one unit of it at a glance, and
// under it everybody it is made of.

const styles = stylex.create({
  bones: { display: 'flex', flexDirection: 'column', gap: 14, paddingBlock: 20, paddingInline: 36 },
})

const FRESH = 30_000

export function ResultsTab({
  publication,
  at,
  onExport,
  compact,
}: {
  publication: PublicationDetail
  at: ManageAt
  onExport: () => void
  compact: boolean
}) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const failures = useLoadFailure()
  const units = useQuery({
    ...query.listPublicationUnits.queryOptions(unitsRead(publication.id)),
    staleTime: FRESH,
  })
  const results = useQuery({
    ...query.getPublicationResults.queryOptions(resultsRead(publication.id, at.unit)),
    staleTime: FRESH,
    placeholderData: (previous) => previous,
  })
  const accounts = useAccounts(publication, at)
  const section = (
    asked: { isPending: boolean; isError: boolean; error: unknown; isFetching: boolean },
    known: boolean,
    again: () => void,
    height: number,
    children: ReactNode,
  ) => (
    <AsyncSection
      pending={asked.isPending}
      error={asked.isError && !known ? failures.of(asked.error) : null}
      retrying={asked.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={again}
      skeleton={
        <div {...stylex.props(styles.bones)}>
          <Skeleton height={height} radius={10} />
        </div>
      }
    >
      {children}
    </AsyncSection>
  )
  return (
    <div data-testid="results-tab" aria-label={m.tab_results()} role="tabpanel">
      {section(
        results.isPending ? results : units,
        results.data !== undefined && units.data !== undefined,
        () => {
          void results.refetch()
          void units.refetch()
        },
        188,
        results.data !== undefined && units.data !== undefined && (
          <ResultsBand
            publication={publication}
            units={units.data.units}
            allUnits={units.data.all}
            ring={units.data.ring}
            results={results.data}
            chosen={at.unit}
            stale={results.isPlaceholderData}
            onChoose={(unit) => at.go({ unit })}
            compact={compact}
          />
        ),
      )}
      <AccountsTools
        publication={publication}
        accounts={accounts.data}
        at={at}
        onExport={onExport}
        compact={compact}
      />
      {section(
        accounts,
        accounts.data !== undefined,
        () => void accounts.refetch(),
        360,
        accounts.data !== undefined && (
          <AccountsList
            publication={publication}
            accounts={accounts.data}
            stale={accounts.isPlaceholderData}
            at={at}
            compact={compact}
          />
        ),
      )}
    </div>
  )
}
