import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { authTerms } from '@qualy/auth-contract/terms'
import { ResultLedger } from '@qualy/plugin-assessment/client/round'
import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, useLoadFailure, usePageNavigate, usePageQueryState } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DetailSheet, MetaLine, SearchField } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Skeleton } from '@qualy/ui/skeleton'
import { useLingering } from '@qualy/ui/use-lingering'
import { useSettled } from '@qualy/ui/use-settled'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { PagerFoot } from '../PagerFoot.tsx'
import { mainGroups } from '../../paper.ts'
import { PEOPLE_PAGE } from '../reads.ts'
import { ResultsTable } from '../ResultsTable.tsx'
import { unitTypeName } from '../words.ts'

// Everybody in the publication, with their numbers and what each part of the
// round came to for them; a row opens their account, line by line.

const phone = '@media (max-width: 639.98px)'

const styles = stylex.create({
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 12 },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  search: { width: { default: 280, [phone]: '100%' } },
  unit: { width: { default: 240, [phone]: '100%' } },
  sort: { width: { default: 130, [phone]: '100%' } },
  none: {
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
    paddingBlock: 56,
    textAlign: 'center',
    fontSize: 13.5,
    color: tokens.mutedForeground,
  },
})

const ALL = 'all'

export function People({
  batchId,
  publication,
  onPreview,
}: {
  batchId: string
  publication: PublicationDetail
  /** reads the publication as this person has it before them */
  onPreview: (participantId: string) => void
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const businessNo = useTerm(authTerms.businessNumber)
  const [search, setSearch] = useState('')
  const [unit, setUnit] = useState(ALL)
  const [sort, setSort] = useState<'rank' | 'name'>('rank')
  const [page, setPage] = useState(1)
  const [person, setPerson] = usePageQueryState('person', '', { history: 'push' })
  const q = useSettled(search.trim())
  const params = { publicationId: publication.id }
  const people = useQuery({
    ...query.assessmentPublication.listPublicationAccounts.queryOptions({
      params,
      query: {
        page: String(page),
        limit: String(PEOPLE_PAGE),
        sort,
        ...(q === '' ? {} : { q }),
        ...(unit === ALL ? {} : { unitId: unit }),
      },
    }),
    placeholderData: (previous) => previous,
    // the copy does not change under the reader
    staleTime: 300_000,
  })
  const found = people.data
  const { audience, round } = publication
  const groups = mainGroups(round.groups)
  // the kinds from the widest to the narrowest, as the tree of units reads
  const units = [...(found?.units ?? [])].sort((a, b) => b.people - a.people)
  const lingering = useLingering(person === '' ? null : person)

  return (
    <div {...stylex.props(styles.column)}>
      <div {...stylex.props(styles.toolbar)}>
        <SearchField
          name="publication-search"
          value={search}
          onChange={(next) => {
            setSearch(next)
            setPage(1)
          }}
          label={m.people_searchAll({ businessNo })}
          xstyle={styles.search}
        />
        <Select
          value={unit}
          onValueChange={(next) => {
            setUnit(next)
            setPage(1)
          }}
        >
          <SelectTrigger aria-label={m.people_unit()} xstyle={styles.unit}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{m.people_unitAll()}</SelectItem>
            {units.map((one) => (
              <SelectItem key={one.id} value={one.id}>
                {one.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={sort}
          onValueChange={(next) => {
            setSort(next as 'rank' | 'name')
            setPage(1)
          }}
        >
          <SelectTrigger aria-label={m.people_sort()} xstyle={styles.sort}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="rank">{m.people_sortRank()}</SelectItem>
            <SelectItem value="name">{m.people_sortName()}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <AsyncSection
        pending={people.isPending}
        error={people.isError && found === undefined ? failures.of(people.error) : null}
        framed
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void people.refetch()}
        retrying={people.isFetching}
        skeleton={<Skeleton height={420} radius={10} />}
      >
        {found !== undefined &&
          (found.items.length === 0 ? (
            <p {...stylex.props(styles.none)}>{m.people_none()}</p>
          ) : (
            <ResultsTable
              label={m.tab_people()}
              busy={people.isFetching}
              ranked
              rankedWithin={unitTypeName(round, audience.rankWithin)}
              numberLabel={businessNo}
              columns={groups}
              onOpen={setPerson}
              rows={found.items.map((one) => ({
                id: one.participantId,
                name: one.displayName,
                number: one.businessNo,
                unit: one.units[0]?.name ?? '',
                place: one.rank?.place ?? null,
                total: one.total,
                values: one.groups.map(({ value }) => value),
              }))}
              foot={
                <PagerFoot
                  page={found}
                  busy={people.isFetching}
                  onPage={setPage}
                  summary={m.people_total({ total: found.total })}
                />
              }
            />
          ))}
      </AsyncSection>
      {lingering !== null && (
        <Account
          key={lingering}
          open={person !== ''}
          batchId={batchId}
          publicationId={publication.id}
          participantId={lingering}
          rankUnit={unitTypeName(round, audience.rankWithin)}
          onClose={() => setPerson('')}
          onPreview={() => onPreview(lingering)}
        />
      )}
    </div>
  )
}

function Account({
  open,
  batchId,
  publicationId,
  participantId,
  rankUnit,
  onClose,
  onPreview,
}: {
  open: boolean
  batchId: string
  publicationId: string
  participantId: string
  /** the kind of unit places are counted within */
  rankUnit: string | null
  onClose: () => void
  onPreview: () => void
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const navigate = usePageNavigate()
  const account = useQuery({
    ...query.assessmentPublication.getPublicationAccount.queryOptions({
      params: { publicationId, participantId },
    }),
    staleTime: 300_000,
  })
  const found = account.data
  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      width="wide"
      restfulFocus
      testId="publication-account"
      closeLabel={commonMessages.action_close()}
      title={found?.displayName ?? ''}
      meta={
        found === undefined ? undefined : (
          <MetaLine
            items={[
              found.businessNo,
              found.units[0]?.name,
              found.rank === null
                ? null
                : `${m.rank_place({ place: found.rank.place })} ${m.rank_of({
                    of: found.rank.of,
                    unit: rankUnit ?? 'none',
                  })}`,
            ]}
          />
        )
      }
      actions={
        <Button size="sm" variant="outline" onClick={onPreview}>
          {m.act_previewAs()}
        </Button>
      }
    >
      <AsyncSection
        pending={account.isPending}
        error={account.isError ? failures.of(account.error) : null}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void account.refetch()}
        retrying={account.isFetching}
        skeleton={<Skeleton height={420} radius={10} />}
      >
        {found !== undefined && (
          <ResultLedger
            result={{ mode: 'published', ...found.account }}
            items={found.items}
            entries={found.claims}
            reader="staff"
            closed="published"
            fold="claims"
            align="start"
            // back to the claim itself, with everything that happened to it
            onEntryOpen={(entry) =>
              navigate('assessment/batch-results', {
                params: { batchId },
                search: { participant: participantId, view: 'entries', entry },
              })
            }
          />
        )}
      </AsyncSection>
    </DetailSheet>
  )
}
