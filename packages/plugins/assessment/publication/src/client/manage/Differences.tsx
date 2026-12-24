import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Card, Cell, LeadWord, Table, TableHead, TableRow, TableSkeleton } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { authTerms } from '@qualy/auth-contract/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi, type PublicationDetail, type PublicationDifference } from '../api.ts'
import { PagerFoot } from '../PagerFoot.tsx'
import { listRead } from '../reads.ts'
import { useMoment } from '../words.ts'

// Whose result is not the same here as in the round now, or as in another
// publication of it, with the largest differences first.

const styles = stylex.create({
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 12 },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 8 },
  against: { width: 240 },
  label: { fontSize: 13, color: tokens.mutedForeground },
  none: {
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
    paddingBlock: 56,
    textAlign: 'center',
    fontSize: 13.5,
    color: tokens.mutedForeground,
  },
  up: { color: tokens.successForeground },
  down: { color: tokens.danger },
})

const NOW = 'now'
const COLUMNS = 'minmax(9rem, 1.2fr) minmax(7rem, 1fr) 7rem 7rem 7rem'

/** how far apart the two are, in hundredths, signed */
const changeOf = ({ from, to }: PublicationDifference): number | null =>
  from === null || to === null
    ? null
    : Math.round(Number(to) * 100) - Math.round(Number(from) * 100)

export function Differences({
  batchId,
  publication,
}: {
  batchId: string
  publication: PublicationDetail
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const exact = useMoment()
  const businessNo = useTerm(authTerms.businessNumber)
  const [against, setAgainst] = useState(NOW)
  const [page, setPage] = useState(1)
  const others = useQuery(
    query.assessmentPublication.listPublications.queryOptions(listRead(batchId, 1)),
  )
  const list = useQuery({
    ...query.assessmentPublication.listPublicationDifferences.queryOptions({
      params: { publicationId: publication.id },
      query: {
        page: String(page),
        limit: '50',
        ...(against === NOW ? {} : { against }),
      },
    }),
    placeholderData: (previous) => previous,
    staleTime: 60_000,
  })
  const found = list.data
  const headers = [
    m.results_name(),
    businessNo,
    m.differences_here(),
    against === NOW ? m.differences_now() : m.differences_there(),
    m.differences_change(),
  ]
  return (
    <div {...stylex.props(styles.column)}>
      <div {...stylex.props(styles.toolbar)}>
        <span {...stylex.props(styles.label)}>{m.differences_against()}</span>
        <Select
          value={against}
          onValueChange={(next) => {
            setAgainst(next)
            setPage(1)
          }}
        >
          <SelectTrigger aria-label={m.differences_against()} xstyle={styles.against}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOW}>{m.differences_now()}</SelectItem>
            {(others.data?.items ?? [])
              .filter(({ id }) => id !== publication.id)
              .map(({ id, name, asOf }) => (
                <SelectItem key={id} value={id} description={exact(asOf)}>
                  {name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {found !== undefined && (
          <span {...stylex.props(styles.label)}>{m.differences_at({ at: exact(found.at) })}</span>
        )}
      </div>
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
            <TableSkeleton rows={6} columns={COLUMNS} headers={headers} />
          </Card>
        }
      >
        {found !== undefined &&
          (found.items.length === 0 ? (
            <p data-testid="publication-no-differences" {...stylex.props(styles.none)}>
              {m.differences_none()}
            </p>
          ) : (
            <Card data-testid="publication-differences" aria-busy={list.isFetching}>
              <Table columns={COLUMNS}>
                <TableHead>
                  {headers.map((header, at) => (
                    <span key={at}>{header}</span>
                  ))}
                </TableHead>
                {found.items.map((one) => {
                  const change = changeOf(one)
                  return (
                    <TableRow key={one.participantId}>
                      <Cell lead>
                        <LeadWord>{one.displayName}</LeadWord>
                      </Cell>
                      <Cell numeric unlabelled>
                        {one.businessNo ?? ''}
                      </Cell>
                      <Cell numeric tone="plain">
                        {one.from ?? '—'}
                      </Cell>
                      <Cell numeric tone="plain">
                        {one.to ?? '—'}
                      </Cell>
                      <Cell numeric narrow="end">
                        {change === null ? (
                          m.differences_kind({ kind: one.kind })
                        ) : (
                          <span
                            {...stylex.props(change > 0 && styles.up, change < 0 && styles.down)}
                          >
                            {change === 0
                              ? m.differences_parts()
                              : `${change > 0 ? '+' : ''}${(change / 100).toFixed(2)}`}
                          </span>
                        )}
                      </Cell>
                    </TableRow>
                  )
                })}
              </Table>
              <PagerFoot
                page={found}
                busy={list.isFetching}
                onPage={setPage}
                summary={m.people_total({ total: found.total })}
              />
            </Card>
          ))}
      </AsyncSection>
    </div>
  )
}
