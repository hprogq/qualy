import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { SearchField } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Skeleton } from '@qualy/ui/skeleton'
import { useSettled } from '@qualy/ui/use-settled'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { PagerFoot } from './PagerFoot.tsx'
import { PEOPLE_PAGE } from './reads.ts'
import { ResultsTable } from './ResultsTable.tsx'

// What the others came to, as far as it was decided to open it.

const styles = stylex.create({
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 12 },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  search: { width: { default: 280, '@media (max-width: 639.98px)': '100%' } },
  unit: { width: { default: 240, '@media (max-width: 639.98px)': '100%' } },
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

export function OthersResults({
  publicationId,
  as,
  units,
  first,
}: {
  publicationId: string
  /** whoever it is previewed as */
  as: string | null
  /** the reader's own units, to find those around them by */
  units: readonly { readonly id: string; readonly name: string }[]
  /** the one it opens on: where places are counted, when that is not everybody */
  first: string | null
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [unit, setUnit] = useState(units.some(({ id }) => id === first) ? first! : ALL)
  const q = useSettled(search.trim())
  const people = useQuery({
    ...query.assessmentPublication.listPublicationPeople.queryOptions({
      params: { publicationId },
      query: {
        page: String(page),
        limit: String(PEOPLE_PAGE),
        ...(q === '' ? {} : { q }),
        ...(unit === ALL ? {} : { unitId: unit }),
        ...(as === null ? {} : { as }),
      },
    }),
    // a page read a moment ago stays while the next one is on its way
    placeholderData: (previous) => previous,
    staleTime: 60_000,
  })
  const found = people.data
  return (
    <div {...stylex.props(styles.column)}>
      <div {...stylex.props(styles.toolbar)}>
        <SearchField
          name="publication-people-search"
          value={search}
          onChange={(next) => {
            setSearch(next)
            setPage(1)
          }}
          label={m.people_search()}
          xstyle={styles.search}
        />
        {units.length > 1 && (
          <Select
            value={unit}
            onValueChange={(next) => {
              setUnit(next)
              setPage(1)
            }}
          >
            <SelectTrigger
              aria-label={m.people_unit()}
              data-testid="publication-people-unit"
              xstyle={styles.unit}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{m.people_unitAll()}</SelectItem>
              {units.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <AsyncSection
        pending={people.isPending}
        error={people.isError && found === undefined ? failures.of(people.error) : null}
        framed
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void people.refetch()}
        retrying={people.isFetching}
        skeleton={<Skeleton height={360} radius={10} />}
      >
        {found !== undefined &&
          (found.items.length === 0 ? (
            <p data-testid="publication-people-none" {...stylex.props(styles.none)}>
              {m.people_none()}
            </p>
          ) : (
            <ResultsTable
              label={
                found.within === null ? m.others_all() : m.others_ofUnit({ unit: found.within })
              }
              busy={people.isFetching}
              ranked={found.ranked}
              rankedWithin={found.rankedWithin}
              columns={found.columns}
              rows={found.items.map((one) => ({
                id: one.id,
                name: one.displayName,
                tag: one.tag,
                unit: one.units[0] ?? '',
                place: one.rank?.place ?? null,
                total: one.total,
                values: one.values,
                self: one.self,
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
    </div>
  )
}
