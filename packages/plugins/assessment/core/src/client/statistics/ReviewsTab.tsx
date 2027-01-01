import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { FlowDto, ReviewsDto } from './dto.ts'
import { FlowChart, FlowLegend } from './FlowChart.tsx'
import { lasting, percent } from './format.ts'
import { OutcomesPart } from './OutcomesPart.tsx'
import { part } from './part-styles.ts'
import { ReviewersPart } from './ReviewersPart.tsx'
import { StepsPart } from './StepsPart.tsx'
import type { StatisticsAt } from './use-place.ts'
import { sheet } from './widths.stylex.ts'
import * as m from '#messages'

// How the reviews of the round went, or are going: how far they have got and
// when they are likely to be done, what each step takes, how its reviewers
// compare, and what became of what they said.

const styles = stylex.create({
  named: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 18, rowGap: 2 },
  legend: { marginInlineStart: 'auto' },
  legendPhone: { marginInlineStart: 0, width: '100%', marginBlockStart: 8 },
  facts: {
    display: { default: 'block', [sheet.tight]: 'grid' },
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 48,
    margin: 0,
  },
  factsPhone: { display: 'block' },
  fact: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  factPhone: { minHeight: 39 },
  value: { margin: 0, marginInlineStart: 'auto', fontWeight: 600, whiteSpace: 'nowrap' },
  late: {
    margin: 0,
    marginBlockStart: 12,
    paddingBlock: 10,
    paddingInline: 13,
    borderRadius: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    boxShadow: `0 0 0 1px color-mix(in oklab, ${tokens.warning} 38%, ${tokens.surface})`,
    textWrap: 'var(--q-tidy-wrap)',
  },
  none: { margin: 0, paddingBlock: 24, color: tokens.mutedForeground },
})

export function ReviewsTab({
  batchId,
  told,
  at,
  opens,
  compact,
}: {
  batchId: string
  told: ReviewsDto
  at: StatisticsAt
  /** the reader reads the claims of the round, and what was done with them */
  opens: boolean
  compact: boolean
}) {
  const now = Date.parse(told.asOf)
  const { flow } = told
  return (
    <>
      <section
        aria-label={m.statistics_progress()}
        {...stylex.props(part.part, compact && part.phone, part.first, part.ruled)}
      >
        {flow === null ? (
          <div>
            <h2 {...stylex.props(part.heading)}>{m.statistics_progress()}</h2>
            <p {...stylex.props(styles.none)}>{m.statistics_nothingFiled()}</p>
          </div>
        ) : (
          <>
            <div {...stylex.props(part.chart, compact && part.chartPhone)}>
              <div {...stylex.props(styles.named)}>
                <h2 {...stylex.props(part.heading)}>{m.statistics_progress()}</h2>
                {!compact && (
                  <span {...stylex.props(styles.legend)}>
                    <FlowLegend />
                  </span>
                )}
              </div>
              <FlowChart flow={flow} stages={told.stages} now={now} compact={compact} />
              {compact && (
                <div {...stylex.props(styles.legendPhone)}>
                  <FlowLegend />
                </div>
              )}
            </div>
            <div {...stylex.props(part.beside, compact && part.besidePhone)}>
              <Facts told={told} flow={flow} compact={compact} />
            </div>
          </>
        )}
      </section>
      {told.steps.length > 0 && <StepsPart told={told} now={now} compact={compact} />}
      <ReviewersPart
        batchId={batchId}
        steps={told.steps}
        place={at}
        opens={opens}
        compact={compact}
      />
      {flow !== null && <OutcomesPart told={told} compact={compact} />}
    </>
  )
}

function Facts({
  told: { reviewEndsAt, middle, ninetieth },
  flow,
  compact,
}: {
  told: ReviewsDto
  flow: FlowDto
  compact: boolean
}) {
  const when = useWhen()
  const { now, pace, clearedAt, concludedAt } = flow
  const open = now.reviewing + now.waiting
  const done = now.passed + now.refused
  const claims = (count: number) => m.statistics_claimsMany({ count })
  const times: readonly (readonly [string, string])[] =
    middle === null || ninetieth === null
      ? []
      : [
          [m.statistics_concludedMiddle(), lasting(middle)],
          [m.statistics_concludedNinetieth(), lasting(ninetieth)],
        ]
  const facts: readonly (readonly [string, string])[] =
    open === 0
      ? [
          [m.statistics_concluded(), claims(done)],
          ...(concludedAt === null
            ? []
            : [[m.statistics_concludedAt(), when.day(concludedAt)] as const]),
          ...(done === 0 ? [] : [[m.statistics_passRate(), percent(now.passed / done)] as const]),
          ...times,
        ]
      : [
          [m.statistics_pending(), claims(now.reviewing)],
          [m.statistics_waiting(), claims(now.waiting)],
          [
            m.statistics_pace(),
            pace < 10
              ? m.statistics_claimsAbout({ count: Number(pace.toFixed(1)) })
              : m.statistics_claimsAbout({ count: Math.round(pace) }),
          ],
          [
            m.statistics_clearedAt(),
            clearedAt === null ? m.statistics_cannotSay() : when.day(clearedAt),
          ],
          ...(reviewEndsAt === null
            ? []
            : [[m.statistics_reviewEnds(), when.until(reviewEndsAt)] as const]),
          ...times,
        ]
  const late = open > 0 && reviewEndsAt !== null && clearedAt !== null && clearedAt > reviewEndsAt
  return (
    <>
      <dl {...stylex.props(styles.facts, compact && styles.factsPhone)}>
        {facts.map(([name, says]) => (
          <div key={name} {...stylex.props(styles.fact, compact && styles.factPhone)}>
            <dt {...stylex.props(part.term)}>{name}</dt>
            <dd {...stylex.props(styles.value)}>{says}</dd>
          </div>
        ))}
      </dl>
      {late && (
        <p role="status" {...stylex.props(styles.late)}>
          {m.statistics_late()}
        </p>
      )}
    </>
  )
}
