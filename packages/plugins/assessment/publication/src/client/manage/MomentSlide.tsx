import * as stylex from '@stylexjs/stylex'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationStage } from '../api.ts'
import * as m from '#messages'

// A moment of a round chosen along it: how many claims were under review at
// each, the stages under them, and a knob to pull along. A key moves it by
// the hour.

const styles = stylex.create({
  slide: { position: 'relative', height: 118, marginBlockStart: 6 },
  bars: {
    position: 'absolute',
    insetInline: 0,
    insetBlock: '18px 0',
    display: 'flex',
    alignItems: 'flex-end',
    gap: 2,
  },
  bar: {
    flexGrow: 1,
    flexBasis: '0%',
    minHeight: 3,
    borderStartStartRadius: 1.5,
    borderStartEndRadius: 1.5,
  },
  tall: (share: string) => ({ height: share }),
  before: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)` },
  at: { backgroundColor: tokens.mutedForeground },
  after: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 11%, transparent)` },
  range: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    margin: 0,
    appearance: 'none',
    backgroundColor: 'transparent',
    borderRadius: 4,
    outline: 'none',
    boxShadow: {
      default: 'none',
      ':focus-visible': `0 0 0 4px ${tokens.surfaceMuted}, 0 0 0 6px ${tokens.focusRing}`,
    },
    cursor: 'ew-resize',
    '::-webkit-slider-thumb': { appearance: 'none', width: 22, height: 118, opacity: 0 },
    '::-moz-range-thumb': { width: 22, height: 118, borderWidth: 0, opacity: 0 },
  },
  knob: { position: 'absolute', top: 18, bottom: -6, width: 0, pointerEvents: 'none' },
  from: (left: string) => ({ insetInlineStart: left }),
  pole: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: -0.75,
    width: 1.5,
    backgroundColor: tokens.foreground,
  },
  ball: {
    position: 'absolute',
    bottom: -5,
    insetInlineStart: -5.5,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: tokens.foreground,
    boxShadow: `0 0 0 2.5px ${tokens.surfaceMuted}`,
  },
  flag: {
    position: 'absolute',
    top: -22,
    insetInlineStart: 0,
    paddingInline: 8,
    borderRadius: 6,
    fontSize: 12.5,
    lineHeight: '22px',
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    color: tokens.background,
    backgroundColor: tokens.foreground,
  },
  flagStart: { transform: 'translateX(-6px)' },
  flagMiddle: { transform: 'translateX(-50%)' },
  flagEnd: { transform: 'translateX(calc(-100% + 6px))' },
  stages: {
    position: 'relative',
    height: 38,
    marginBlockStart: 12,
    fontSize: 12.5,
    lineHeight: '18px',
  },
  stage: {
    position: 'absolute',
    top: 0,
    boxSizing: 'border-box',
    paddingInlineStart: 7,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
  },
  wide: (width: string) => ({ width }),
  stageName: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
  },
  stageDay: { display: 'block', color: tokens.mutedForeground },
})

const HOUR = 3_600_000

export function MomentSlide({
  from,
  to,
  steps,
  stages,
  at,
  reviewing,
  onMove,
}: {
  from: number
  to: number
  /** how many claims were under review at each of these, in even steps */
  steps: readonly { readonly at: string; readonly reviewing: number }[]
  stages: readonly PublicationStage[]
  at: number
  /** how many were at this very moment; null while that is being counted */
  reviewing: number | null
  /** null once it is pulled to the end, which is whatever time it is then */
  onMove: (at: number | null) => void
}) {
  const { day, moment } = useWhen()
  const whole = Math.max(1, to - from)
  const share = (when: number) => Math.min(1, Math.max(0, (when - from) / whole))
  const place = share(at)
  const most = Math.max(...steps.map((step) => step.reviewing), 1)
  const mine = Math.min(steps.length - 1, Math.floor(place * steps.length))
  const count = reviewing ?? steps[mine]?.reviewing ?? 0
  const hours = Math.max(1, Math.ceil(whole / HOUR))
  const said = m.moment_reviewing({ count })
  const begun = stages.flatMap(({ id, name, startsAt }) =>
    startsAt === null || Date.parse(startsAt) >= to ? [] : [{ id, name, at: Date.parse(startsAt) }],
  )
  return (
    <div>
      <div {...stylex.props(styles.slide)}>
        <div aria-hidden {...stylex.props(styles.bars)}>
          {steps.map((step, index) => (
            <span
              key={step.at}
              {...stylex.props(
                styles.bar,
                styles.tall(`${((step.reviewing / most) * 100).toFixed(1)}%`),
                index < mine ? styles.before : index === mine ? styles.at : styles.after,
              )}
            />
          ))}
        </div>
        <input
          type="range"
          aria-label={m.fact_asOf()}
          aria-valuetext={`${moment(at)}, ${said}`}
          min={0}
          max={hours}
          step={1}
          value={Math.round(place * hours)}
          onChange={(event) => {
            const hour = Number(event.target.value)
            onMove(hour >= hours ? null : from + hour * HOUR)
          }}
          {...stylex.props(styles.range)}
        />
        <div
          aria-hidden
          {...stylex.props(styles.knob, styles.from(`${(place * 100).toFixed(3)}%`))}
        >
          <span {...stylex.props(styles.pole)} />
          <span
            {...stylex.props(
              styles.flag,
              place > 0.93 ? styles.flagEnd : place < 0.05 ? styles.flagStart : styles.flagMiddle,
            )}
          >
            {said}
          </span>
          <span {...stylex.props(styles.ball)} />
        </div>
      </div>
      <div aria-hidden {...stylex.props(styles.stages)}>
        {begun.map((stage, index) => {
          const [left, right] = [share(stage.at), share(begun[index + 1]?.at ?? to)]
          // a stage of a few hours has no room for its name
          if (right <= left) return null
          return (
            <span
              key={stage.id}
              {...stylex.props(
                styles.stage,
                styles.from(`${(left * 100).toFixed(3)}%`),
                styles.wide(`${((right - left) * 100).toFixed(3)}%`),
              )}
            >
              {right - left > 0.09 && (
                <>
                  <span {...stylex.props(styles.stageName)}>{stage.name}</span>
                  <span {...stylex.props(styles.stageDay)}>{day(stage.at)}</span>
                </>
              )}
            </span>
          )
        })}
      </div>
    </div>
  )
}
