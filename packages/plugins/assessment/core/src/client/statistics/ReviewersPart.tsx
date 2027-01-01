import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { PageLink, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineRows } from '@qualy/ui/outline'
import { chanceOf, FEWEST, isCompared, isRare, offBy, RARE } from '../../statistics/limits.ts'
import { assessmentApi } from '../api.ts'
import { ChoiceMenu } from './ChoiceMenu.tsx'
import type { ReviewerDto, StepDto } from './dto.ts'
import { lasting, percent, pointsApart, useWhole } from './format.ts'
import { tones } from './marks.stylex.ts'
import { part, table } from './part-styles.ts'
import { reviewersRead, type StatisticsPlace } from './reads.ts'
import { ReviewerChart } from './ReviewerChart.tsx'
import { useStepName } from './use-step-name.ts'
import { useLead } from '../round-claims/use-lead.ts'
import * as m from '#messages'

// How often each reviewer of a step passes a claim, against how often such
// claims pass. Whoever is further off than chance would have it is named and
// may be looked at; nobody is put in order by it.

const styles = stylex.create({
  views: { marginInlineStart: 'auto' },
  viewsPhone: { width: '100%' },
  body: { display: 'flex', flexWrap: 'wrap', columnGap: 48, rowGap: 18 },
  chart: { marginBlockStart: 10 },
  told: { paddingBlockStart: 16 },
  says: {
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  head: { fontWeight: 600 },
  // the unit gives way to it
  whole: { flexShrink: 0 },
  rare: { color: tokens.warningForeground },
  list: { marginBlockStart: 8, marginInline: -8 },
  one: {
    display: 'flex',
    width: '100%',
    minHeight: 34,
    alignItems: 'center',
    gap: 8,
    paddingInline: 8,
    borderRadius: 8,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  onePhone: { minHeight: 44 },
  oneOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  off: { marginInlineStart: 'auto', fontWeight: 600, color: tokens.warningForeground },
  card: {
    marginBlockStart: 14,
    paddingBlock: '12px 8px',
    paddingInline: 14,
    borderRadius: 12,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  cardHead: { display: 'flex', alignItems: 'center', gap: 8 },
  shut: { marginInlineStart: 'auto', marginInlineEnd: -6 },
  glyph: { width: 15, height: 15 },
  facts: { margin: 0, marginBlockStart: 4 },
  fact: { display: 'flex', minHeight: 27, alignItems: 'center', fontSize: 13 },
  value: { margin: 0, marginInlineStart: 'auto', fontWeight: 500 },
  go: {
    boxSizing: 'border-box',
    display: 'grid',
    width: '100%',
    height: 36,
    placeItems: 'center',
    marginBlock: '8px 6px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 9,
    fontWeight: 500,
    color: tokens.foreground,
    textDecorationLine: 'none',
    backgroundColor: { default: tokens.surface, ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  goPhone: { height: 44 },
  few: {
    marginBlockStart: 14,
    paddingBlock: 22,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  // ---- as a table ----
  table: { minWidth: 0, flexGrow: 1, flexBasis: 560, marginBlockStart: 10 },
  tablePhone: { flexBasis: '100%' },
  name: {
    height: 36,
    paddingBlock: 0,
    paddingInlineEnd: 8,
    fontSize: 14,
    verticalAlign: 'middle',
    color: tokens.foreground,
  },
  // the unit stands under the name
  namePhone: { height: 54, lineHeight: '20px' },
  link: {
    color: tokens.foreground,
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
  },
  unit: { marginInlineStart: 9, fontSize: 12.5, fontWeight: 400, color: tokens.mutedForeground },
  unitPhone: {
    display: 'block',
    overflow: 'hidden',
    marginInlineStart: 0,
    textOverflow: 'ellipsis',
    lineHeight: '18px',
  },
  limitsHead: { paddingInlineStart: 24 },
  limits: { paddingBlock: 0, paddingInlineStart: 24 },
  range: { position: 'relative', height: 12 },
  band: {
    position: 'absolute',
    insetBlock: 2,
    borderRadius: 2,
    backgroundColor: tones.bare,
  },
  span: (left: string, width: string) => ({ insetInlineStart: left, width }),
  spot: {
    boxSizing: 'border-box',
    position: 'absolute',
    top: 0,
    width: 12,
    height: 12,
    marginInlineStart: -6,
    borderWidth: 2.5,
    borderStyle: 'solid',
    borderColor: tones.grey6,
    borderRadius: 6,
    backgroundColor: tokens.surface,
  },
  spotRare: { borderColor: tones.near },
  at: (left: string) => ({ insetInlineStart: left }),
  more: { marginBlockStart: 6, marginInlineStart: -10 },
})

/** so many steps stand side by side; more of them are behind a key */
const BESIDE = 4
/** how many lines of the table there are before the others are asked for */
const LINES = 30
/** how many of those outside of the limits are listed beside the chart */
const LISTED = 6

export function ReviewersPart({
  batchId,
  steps,
  place,
  opens,
  compact,
}: {
  batchId: string
  steps: readonly StepDto[]
  place: Pick<StatisticsPlace, 'unitIds'>
  /** the reader reads the claims of the round, and what was done with them */
  opens: boolean
  compact: boolean
}) {
  const query = useApiQuery(assessmentApi).assessment
  const failures = useLoadFailure()
  const nameOf = useStepName()
  const [wanted, setWanted] = useState<string | null>(null)
  const [view, setView] = useState<'chart' | 'rows'>('chart')
  const [chosen, setChosen] = useState<string | null>(null)
  const judged = steps.filter(({ passed, refused }) => passed + refused > 0)
  const step = judged.find(({ key }) => key === wanted) ?? judged[0]
  const read = useQuery({
    ...query.getReviewerStatistics.queryOptions(reviewersRead(batchId, place, step?.key ?? null)),
    enabled: step !== undefined,
    placeholderData: (before) => before,
  })
  if (step === undefined) return null
  const all = read.data?.step === step.key ? read.data.reviewers : undefined
  const compared = (all ?? []).filter(isCompared)
  const rare = compared
    .filter(isRare)
    .toSorted(
      (a, b) => Math.abs(offBy(b)) / chanceOf(b, RARE) - Math.abs(offBy(a)) / chanceOf(a, RARE),
    )
  const fair = compared.length > 1
  const left = (all ?? []).length - compared.length
  const whom = compared.find(({ userId }) => userId === chosen)
  const pick = (key: string) => {
    setWanted(key)
    setChosen(null)
  }
  return (
    <section
      aria-label={m.statistics_reviewersRate()}
      {...stylex.props(part.part, compact && part.phone, part.ruled)}
    >
      <div {...stylex.props(part.row)}>
        <h2 {...stylex.props(part.heading)}>{m.statistics_reviewersRate()}</h2>
        {judged.length > 1 &&
          (compact || judged.length > BESIDE ? (
            <ChoiceMenu
              title={m.statistics_step()}
              label={m.statistics_stepNow({ name: nameOf(step) })}
              value={step.key}
              choices={judged.map((one) => ({ value: one.key, name: nameOf(one) }))}
              onChoose={pick}
              compact={compact}
            />
          ) : (
            <ToggleGroup aria-label={m.statistics_step()} value={step.key} onValueChange={pick}>
              {judged.map((one) => (
                <ToggleGroupItem key={one.key} value={one.key}>
                  {nameOf(one)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ))}
        {fair && (
          <ToggleGroup
            aria-label={m.statistics_shownAs()}
            size={compact ? 'touch' : 'sm'}
            fill={compact}
            value={view}
            onValueChange={(next) => setView(next as typeof view)}
            xstyle={compact ? styles.viewsPhone : styles.views}
          >
            <ToggleGroupItem value="chart">{m.statistics_asChart()}</ToggleGroupItem>
            <ToggleGroupItem value="rows">{m.statistics_asRows()}</ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>
      <AsyncSection
        pending={all === undefined && !read.isError}
        error={read.isError && all === undefined ? failures.of(read.error) : null}
        retrying={read.isFetching}
        headingLevel={3}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<OutlineRows single flush rows={6} />}
      >
        {all !== undefined && !fair && (
          <div {...stylex.props(styles.few)}>
            <div {...stylex.props(styles.head)}>
              {compared.length === 1 ? m.statistics_oneReviewer() : m.statistics_noReviewers()}
            </div>
            <div {...stylex.props(styles.says)}>{m.statistics_fewReviewers({ count: FEWEST })}</div>
          </div>
        )}
        {fair && (
          <>
            <div {...stylex.props(styles.body)}>
              {view === 'chart' ? (
                <div {...stylex.props(part.chart, styles.chart, compact && part.chartPhone)}>
                  <ReviewerChart
                    reviewers={compared}
                    chosen={chosen}
                    onChoose={setChosen}
                    compact={compact}
                  />
                </div>
              ) : (
                <Rows batchId={batchId} reviewers={compared} opens={opens} compact={compact} />
              )}
              <div {...stylex.props(part.beside, styles.told, compact && part.besidePhone)}>
                <div {...stylex.props(styles.head, rare.length > 0 && styles.rare)}>
                  {rare.length === 0
                    ? m.statistics_allWithin({ count: compared.length })
                    : m.statistics_someOutside({ count: rare.length })}
                </div>
                <div {...stylex.props(styles.says)}>
                  {left > 0
                    ? m.statistics_leftOut({ count: left, least: FEWEST })
                    : m.statistics_comparedMany({ count: compared.length })}
                </div>
                {rare.length > 0 && (
                  <div {...stylex.props(styles.list)}>
                    {rare.slice(0, LISTED).map((one) => (
                      <button
                        key={one.userId}
                        type="button"
                        aria-pressed={one.userId === chosen}
                        onClick={() => setChosen(one.userId)}
                        {...stylex.props(
                          styles.one,
                          compact && styles.onePhone,
                          one.userId === chosen && styles.oneOn,
                        )}
                      >
                        <span {...stylex.props(table.strong, styles.whole)}>{one.name}</span>
                        <span {...stylex.props(part.quiet, table.clip)}>{one.unitName}</span>
                        <span {...stylex.props(styles.off)}>{pointsApart(offBy(one))}</span>
                      </button>
                    ))}
                  </div>
                )}
                {whom !== undefined && (
                  <Whom
                    batchId={batchId}
                    whom={whom}
                    opens={opens}
                    onShut={() => setChosen(null)}
                    compact={compact}
                  />
                )}
              </div>
            </div>
            <p {...stylex.props(part.foot)}>
              {view === 'chart' ? m.statistics_reviewersFoot() : m.statistics_reviewersFootRows()}
            </p>
          </>
        )}
      </AsyncSection>
    </section>
  )
}

/** one of them, and what of their work there is to look at */
function Whom({
  batchId,
  whom,
  opens,
  onShut,
  compact,
}: {
  batchId: string
  whom: ReviewerDto
  opens: boolean
  onShut: () => void
  compact: boolean
}) {
  const back = useLead('statistics')
  return (
    <div role="group" aria-label={whom.name} data-testid="reviewer" {...stylex.props(styles.card)}>
      <div {...stylex.props(styles.cardHead)}>
        <span {...stylex.props(styles.head, styles.whole)}>{whom.name}</span>
        <span {...stylex.props(part.quiet, table.clip)}>{whom.unitName}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={commonMessages.action_close()}
          onClick={onShut}
          className={stylex.props(styles.shut).className}
        >
          <XIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </div>
      <dl {...stylex.props(styles.facts)}>
        {(
          [
            [m.statistics_judged(), m.statistics_claimsMany({ count: whom.judged })],
            [m.statistics_passRate(), percent(whom.passed / whom.judged)],
            [m.statistics_expectedRate(), percent(whom.expected / whom.judged)],
            [m.statistics_offShort(), m.statistics_offPoints({ off: pointsApart(offBy(whom)) })],
            [
              m.statistics_limitShort(),
              m.statistics_offPoints({ off: `±${(chanceOf(whom, RARE) * 100).toFixed(1)}` }),
            ],
            [m.statistics_medianTime(), whom.middle === null ? '' : lasting(whom.middle)],
          ] as const
        ).map(([name, says]) => (
          <div key={name} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(part.term)}>{name}</dt>
            <dd {...stylex.props(styles.value)}>{says}</dd>
          </div>
        ))}
      </dl>
      {opens && (
        <PageLink
          page="assessment/batch-claims"
          params={{ batchId }}
          search={{ ...actsOf(whom), ...back }}
          {...stylex.props(styles.go, compact && styles.goPhone)}
        >
          {m.statistics_seeActs()}
        </PageLink>
      )}
    </div>
  )
}

/** what one of them did, as the claims of the round tell it */
const actsOf = ({ userId }: ReviewerDto) => ({
  view: 'acts',
  f: JSON.stringify({ by: [userId] }),
})

function Rows({
  batchId,
  reviewers,
  opens,
  compact,
}: {
  batchId: string
  reviewers: readonly ReviewerDto[]
  opens: boolean
  compact: boolean
}) {
  const whole = useWhole()
  const back = useLead('statistics')
  const [all, setAll] = useState(false)
  const high = Math.max(
    0.01,
    ...reviewers.map((one) => Math.max(chanceOf(one, RARE), Math.abs(offBy(one)))),
  )
  const ordered = reviewers.toSorted(
    (a, b) => Number(isRare(b)) - Number(isRare(a)) || b.judged - a.judged,
  )
  const shown = all ? ordered : ordered.slice(0, LINES)
  return (
    <div {...stylex.props(styles.table, compact && styles.tablePhone)}>
      <table aria-label={m.statistics_reviewersRate()} {...stylex.props(table.table)}>
        <thead>
          <tr>
            <th scope="col" {...stylex.props(table.head, table.wide(compact ? '40%' : '26%'))}>
              {m.statistics_reviewer()}
            </th>
            <th scope="col" {...stylex.props(table.head, table.headEnd)}>
              {m.statistics_judged()}
            </th>
            <th scope="col" {...stylex.props(table.head, table.headEnd)}>
              {m.statistics_passRate()}
            </th>
            {!compact && (
              <th scope="col" {...stylex.props(table.head, table.headEnd)}>
                {m.statistics_expectedShort()}
              </th>
            )}
            <th scope="col" {...stylex.props(table.head, table.headEnd)}>
              {m.statistics_offShort()}
            </th>
            {!compact && (
              <>
                <th scope="col" {...stylex.props(table.head, table.wide('26%'), styles.limitsHead)}>
                  {m.statistics_limits()}
                </th>
                <th scope="col" {...stylex.props(table.head, table.headEnd, table.wide('14%'))}>
                  {m.statistics_medianTime()}
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {shown.map((one) => {
            const odd = isRare(one)
            const reach = chanceOf(one, RARE) / high
            return (
              <tr key={one.userId}>
                <th
                  scope="row"
                  title={one.unitName === null ? one.name : `${one.name}, ${one.unitName}`}
                  {...stylex.props(
                    table.head,
                    table.cell,
                    table.clip,
                    styles.name,
                    compact && styles.namePhone,
                  )}
                >
                  {opens ? (
                    <PageLink
                      page="assessment/batch-claims"
                      params={{ batchId }}
                      search={{ ...actsOf(one), ...back }}
                      {...stylex.props(table.strong, styles.link)}
                    >
                      {one.name}
                    </PageLink>
                  ) : (
                    <span {...stylex.props(table.strong)}>{one.name}</span>
                  )}
                  <span {...stylex.props(styles.unit, compact && styles.unitPhone)}>
                    {one.unitName}
                  </span>
                </th>
                <td {...stylex.props(table.cell, table.end)}>{whole(one.judged)}</td>
                <td {...stylex.props(table.cell, table.end)}>{percent(one.passed / one.judged)}</td>
                {!compact && (
                  <td {...stylex.props(table.cell, table.end)}>
                    {percent(one.expected / one.judged)}
                  </td>
                )}
                <td {...stylex.props(table.cell, table.end, table.strong, odd && styles.rare)}>
                  {pointsApart(offBy(one))}
                </td>
                {!compact && (
                  <>
                    <td {...stylex.props(table.cell, styles.limits)}>
                      <div aria-hidden {...stylex.props(styles.range)}>
                        <span
                          {...stylex.props(
                            styles.band,
                            styles.span(
                              `${(((1 - reach) / 2) * 100).toFixed(1)}%`,
                              `${(reach * 100).toFixed(1)}%`,
                            ),
                          )}
                        />
                        <span
                          {...stylex.props(
                            styles.spot,
                            odd && styles.spotRare,
                            styles.at(`${((offBy(one) / high + 1) * 50).toFixed(1)}%`),
                          )}
                        />
                      </div>
                    </td>
                    <td {...stylex.props(table.cell, table.end)}>
                      {one.middle === null ? '' : lasting(one.middle)}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {!all && ordered.length > LINES && (
        <Button
          variant="ghost"
          onClick={() => setAll(true)}
          className={stylex.props(styles.more).className}
        >
          {m.statistics_peopleRest({ count: ordered.length - LINES })}
        </Button>
      )}
    </div>
  )
}
