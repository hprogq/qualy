import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Skeleton } from '@qualy/ui/skeleton'
import { figuresOf, type Spread } from '../../statistics/figures.ts'
import { assessmentApi } from '../api.ts'
import type { SpreadDto } from './dto.ts'
import { score } from './format.ts'
import { GroupsPart } from './GroupsPart.tsx'
import { NearList } from './NearList.tsx'
import { part } from './part-styles.ts'
import { QuotaPanel } from './QuotaPanel.tsx'
import { quotaRead } from './reads.ts'
import { SpreadChart } from './SpreadChart.tsx'
import { UnitsPart } from './UnitsPart.tsx'
import type { StatisticsAt } from './use-place.ts'
import { useQuota } from './use-quota.ts'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// What everybody came to: how the totals lie and who has a place among them,
// what each group has to do with it, and how the units compare.

const styles = stylex.create({
  named: { display: 'flex', alignItems: 'baseline', gap: 12 },
  facts: { marginBlockStart: 6 },
  factsPhone: {
    display: 'grid',
    gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
    rowGap: 6,
  },
  factPhone: { flexDirection: 'column', gap: 0 },
  third: { gridColumn: 'span 2' },
  half: { gridColumn: 'span 3' },
  valuePhone: { fontSize: 15 },
  missing: { marginBlockStart: 10 },
  bones: { display: 'flex', flexDirection: 'column', gap: 12, padding: 36 },
})

export function ScoresTab({
  batchId,
  told,
  at,
  scope,
  opens,
  compact,
}: {
  batchId: string
  told: SpreadDto
  at: StatisticsAt
  scope: Scope
  /** the reader opens accounts in the round */
  opens: boolean
  compact: boolean
}) {
  const query = useApiQuery(assessmentApi).assessment
  const failures = useLoadFailure()
  const [listed, setListed] = useState(false)
  const spread: Spread = told
  const moves = useQuota(spread, at)
  const figures = figuresOf(spread)
  const groups = useQuery({
    ...query.getGroupStatistics.queryOptions(quotaRead(batchId, at)),
    placeholderData: (before) => before,
  })
  const facts =
    figures === null
      ? []
      : [
          [m.statistics_mean(), score(figures.mean)],
          [m.statistics_median(), score(figures.median)],
          [
            m.statistics_deviation(),
            figures.deviation === null ? m.statistics_none() : score(figures.deviation),
          ],
          [
            m.statistics_quartiles(),
            m.statistics_range({ from: score(figures.lower), to: score(figures.upper) }),
          ],
          [
            m.statistics_scores(),
            m.statistics_range({ from: score(figures.lowest), to: score(figures.highest) }),
          ],
        ]
  return (
    <>
      <section
        aria-label={m.statistics_spread()}
        data-testid="statistics-scores"
        {...stylex.props(part.part, compact && part.phone, part.first, part.ruled)}
      >
        <div {...stylex.props(part.chart, compact && part.chartPhone)}>
          <div {...stylex.props(styles.named)}>
            <h2 {...stylex.props(part.heading)}>{m.statistics_spread()}</h2>
            <span {...stylex.props(part.quiet)}>
              {m.statistics_peopleMany({ count: moves.people })}
            </span>
          </div>
          <dl {...stylex.props(part.facts, styles.facts, compact && styles.factsPhone)}>
            {facts.map(([name, says], index) => (
              <div
                key={name}
                {...stylex.props(
                  part.fact,
                  compact && styles.factPhone,
                  compact && (index < 3 ? styles.third : styles.half),
                )}
              >
                <dt {...stylex.props(part.term)}>{name}</dt>
                <dd {...stylex.props(part.value, compact && styles.valuePhone)}>{says}</dd>
              </div>
            ))}
          </dl>
          <SpreadChart spread={spread} moves={moves} within={at.within} compact={compact} />
          {told.missing > 0 && (
            <p role="status" {...stylex.props(part.foot, styles.missing)}>
              {m.statistics_missing({ count: told.missing })}
            </p>
          )}
        </div>
        <div {...stylex.props(part.beside, compact && part.besidePhone)}>
          <QuotaPanel
            spread={spread}
            moves={moves}
            at={at}
            onList={() => setListed(true)}
            compact={compact}
          />
        </div>
      </section>
      <AsyncSection
        pending={groups.isPending && !groups.isError}
        error={groups.isError && groups.data === undefined ? failures.of(groups.error) : null}
        retrying={groups.isFetching}
        headingLevel={2}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void groups.refetch()}
        skeleton={
          <div {...stylex.props(styles.bones)}>
            <Skeleton height={26} width={80} radius={6} />
            <Skeleton height={86} radius={8} />
            <Skeleton height={220} radius={8} />
          </div>
        }
      >
        {groups.data !== undefined && groups.data.groups.length > 0 && (
          <GroupsPart told={groups.data} compact={compact} />
        )}
      </AsyncSection>
      <UnitsPart
        batchId={batchId}
        place={at}
        cut={moves.line?.cut ?? null}
        scope={scope}
        compact={compact}
      />
      <NearList
        open={listed}
        batchId={batchId}
        at={at}
        opens={opens}
        onClose={() => setListed(false)}
      />
    </>
  )
}
