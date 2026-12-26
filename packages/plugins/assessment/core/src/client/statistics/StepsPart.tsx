import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ReviewsDto, StepDto } from './dto.ts'
import { lasting, percent, useWhole } from './format.ts'
import { tones } from './marks.stylex.ts'
import { part, table } from './part-styles.ts'
import { useStepName } from './use-step-name.ts'
import { sheet } from './widths.stylex.ts'
import * as m from '#messages'

// Each step of the reviews: what waits there, how long it takes, and what it
// says. Half of the claims took no longer than the black mark, and nine in ten
// no longer than the grey one.

const styles = stylex.create({
  table: { marginBlockStart: 6 },
  name: {
    height: 44,
    paddingBlock: 0,
    paddingInlineEnd: 8,
    fontSize: 14,
    verticalAlign: 'middle',
    color: tokens.foreground,
  },
  route: { marginInlineStart: 9, fontSize: 12.5, color: tokens.mutedForeground },
  routeLess: { display: { default: 'inline', [sheet.tight]: 'none' } },
  open: { fontWeight: 600 },
  times: { width: { default: '11%', [sheet.tight]: '14%' } },
  lies: { paddingBlock: 0, paddingInlineStart: 32 },
  scale: { position: 'relative', height: 42 },
  scaleName: { position: 'absolute', top: 0, insetInlineStart: 0 },
  mark: { position: 'absolute', bottom: 4, fontSize: 12.5, whiteSpace: 'nowrap' },
  at: (left: string) => ({ insetInlineStart: left }),
  middleMark: { transform: 'translateX(-50%)' },
  lastMark: { transform: 'translateX(-100%)' },
  strip: { display: 'flex', height: 24, alignItems: 'center', gap: 2.5 },
  cell: { minWidth: 1, height: 10, flexGrow: 1, flexBasis: 0, borderRadius: 1.5 },
  half: { height: 22, backgroundColor: tones.ink },
  nine: { height: 16, backgroundColor: tones.grey6 },
  none: { backgroundColor: tones.bare },
  few: { backgroundColor: tones.grey1 },
  some: { backgroundColor: tones.grey2 },
  most: { backgroundColor: tones.grey3 },
  // ---- in the hand ----
  cards: { margin: 0, marginBlockStart: 8, padding: 0, listStyle: 'none' },
  card: {
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  cardHead: { display: 'flex', minHeight: 30, alignItems: 'baseline', gap: 8 },
  pending: { marginInlineStart: 'auto', flexShrink: 0 },
  pairs: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 24,
    margin: 0,
    marginBlockStart: 4,
    fontSize: 13,
  },
  pair: { display: 'flex', minWidth: 0, justifyContent: 'space-between', gap: 8 },
})

export function StepsPart({
  told,
  now,
  compact,
}: {
  told: ReviewsDto
  now: number
  compact: boolean
}) {
  const whole = useWhole()
  const nameOf = useStepName()
  const { steps, reach } = told
  const route = (step: StepDto) =>
    step.route === 'normal' ? m.statistics_routeNormal() : m.statistics_routeEscalation()
  const figures = (step: StepDto) => ({
    longest: step.since === null ? '' : lasting((now - step.since) / 1000),
    middle: step.times === null ? '' : lasting(step.times.middle),
    ninetieth: step.times === null ? '' : lasting(step.times.ninetieth),
    pass:
      step.passed + step.refused === 0 ? '' : percent(step.passed / (step.passed + step.refused)),
  })
  return (
    <section
      aria-label={m.statistics_steps()}
      {...stylex.props(part.part, compact && part.phone, part.ruled)}
    >
      <h2 {...stylex.props(part.heading)}>{m.statistics_steps()}</h2>
      {compact ? (
        <ul {...stylex.props(styles.cards)}>
          {steps.map((step) => {
            const said = figures(step)
            return (
              <li key={step.key} {...stylex.props(styles.card)}>
                <div {...stylex.props(styles.cardHead)}>
                  <span {...stylex.props(table.strong, table.clip)}>{nameOf(step)}</span>
                  <span {...stylex.props(part.quiet)}>{route(step)}</span>
                  <span {...stylex.props(styles.pending)}>
                    <span {...stylex.props(part.term)}>{m.statistics_pending()}</span>{' '}
                    <span {...stylex.props(step.pending > 0 && styles.open)}>
                      {whole(step.pending)}
                    </span>
                  </span>
                </div>
                <Times step={step} reach={reach} />
                <dl {...stylex.props(styles.pairs)}>
                  {(
                    [
                      [m.statistics_median(), said.middle],
                      [m.statistics_ninetieth(), said.ninetieth],
                      [m.statistics_judged(), whole(step.done)],
                      [m.statistics_passRate(), said.pass],
                      [m.statistics_longest(), said.longest],
                    ] as const
                  ).map(
                    ([name, says]) =>
                      says !== '' && (
                        <div key={name} {...stylex.props(styles.pair)}>
                          <dt {...stylex.props(part.term)}>{name}</dt>
                          <dd {...stylex.props(part.value)}>{says}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </li>
            )
          })}
        </ul>
      ) : (
        <table aria-label={m.statistics_steps()} {...stylex.props(table.table, styles.table)}>
          <thead>
            <tr>
              <th scope="col" {...stylex.props(table.head, table.wide('20%'))}>
                {m.statistics_step()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, table.wide('7%'))}>
                {m.statistics_pending()}
              </th>
              <th
                scope="col"
                {...stylex.props(table.head, table.headEnd, table.less, table.wide('10.5%'))}
              >
                {m.statistics_longest()}
              </th>
              <th scope="col" {...stylex.props(table.head, styles.lies)}>
                <div {...stylex.props(styles.scale)}>
                  <span {...stylex.props(styles.scaleName)}>{m.statistics_timeLies()}</span>
                  {marksOf(reach).map((mark, index, all) => (
                    <span
                      key={mark}
                      aria-hidden
                      {...stylex.props(
                        styles.mark,
                        styles.at(`${((mark / reach) * 100).toFixed(2)}%`),
                        index === 0
                          ? null
                          : index === all.length - 1 && mark === reach
                            ? styles.lastMark
                            : styles.middleMark,
                      )}
                    >
                      {mark === 0 ? '0' : lasting(mark)}
                    </span>
                  ))}
                </div>
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, styles.times)}>
                {m.statistics_median()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, styles.times)}>
                {m.statistics_ninetieth()}
              </th>
              <th
                scope="col"
                {...stylex.props(table.head, table.headEnd, table.less, table.wide('8%'))}
              >
                {m.statistics_judged()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, table.wide('7.5%'))}>
                {m.statistics_passRate()}
              </th>
            </tr>
          </thead>
          <tbody>
            {steps.map((step) => {
              const said = figures(step)
              return (
                <tr key={step.key}>
                  <th
                    scope="row"
                    title={nameOf(step)}
                    {...stylex.props(table.head, table.cell, table.clip, styles.name)}
                  >
                    <span {...stylex.props(table.strong)}>{nameOf(step)}</span>
                    <span {...stylex.props(styles.route, styles.routeLess)}>{route(step)}</span>
                  </th>
                  <td
                    {...stylex.props(
                      table.cell,
                      table.end,
                      step.pending > 0 ? styles.open : table.soft,
                    )}
                  >
                    {whole(step.pending)}
                  </td>
                  <td {...stylex.props(table.cell, table.end, table.less)}>{said.longest}</td>
                  <td {...stylex.props(table.cell, styles.lies)}>
                    <Times step={step} reach={reach} />
                  </td>
                  <td {...stylex.props(table.cell, table.end, table.strong)}>{said.middle}</td>
                  <td {...stylex.props(table.cell, table.end)}>{said.ninetieth}</td>
                  <td {...stylex.props(table.cell, table.end, table.less)}>{whole(step.done)}</td>
                  <td {...stylex.props(table.cell, table.end)}>{said.pass}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

const DAY = 86_400

/** a few marks along the axis of the times, each a whole number of hours or days */
const marksOf = (reach: number): readonly number[] => {
  const step = reach <= DAY ? reach / 4 : Math.ceil(reach / DAY / 4) * DAY
  return Array.from({ length: Math.floor(reach / step) + 1 }, (_, at) => at * step)
}

const CELLS = 48

function Times({ step: { times }, reach }: { step: StepDto; reach: number }) {
  const cells = times?.cells ?? Array.from({ length: CELLS }, () => 0)
  const most = Math.sqrt(Math.max(1, ...cells))
  const cellOf = (seconds: number) =>
    Math.min(cells.length - 1, Math.floor((seconds / reach) * cells.length))
  const middle = times === null ? -1 : cellOf(times.middle)
  const ninetieth = times === null ? -1 : cellOf(times.ninetieth)
  return (
    <div aria-hidden {...stylex.props(styles.strip)}>
      {cells.map((many, at) => {
        const share = Math.sqrt(many) / most
        return (
          <span
            key={at}
            {...stylex.props(
              styles.cell,
              many === 0
                ? styles.none
                : share > 0.6
                  ? styles.most
                  : share > 0.3
                    ? styles.some
                    : styles.few,
              at === ninetieth && styles.nine,
              at === middle && styles.half,
            )}
          />
        )
      })}
    </div>
  )
}
