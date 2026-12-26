import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { MinusIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { closestTo, spanOf, spotIn } from './chart.ts'
import { chartSizes } from './chart.stylex.ts'
import { ChartDates, ChartGround } from './ChartDates.tsx'
import { ChartRow } from './ChartRow.tsx'
import { type Stage, takesTime } from './plan.ts'
import { Follower } from './Followers.tsx'
import { StageDot, UnsavedDot } from './StageDot.tsx'
import type { ChartView } from './use-chart-view.ts'
import type { PlanChartState } from './use-plan-chart.ts'
import type { Stages } from './use-stages.ts'
import { momentOf } from './wall.ts'
import { useStageTimes } from './words.ts'
import * as m from '#messages'

// Every stage of the round against time, one to a line, beside its name and
// when it begins. In the hand the name stands over the line instead.

const styles = stylex.create({
  // the names and the lines share their rows, so that a line with more under it
  // makes its name as tall
  chart: {
    display: 'grid',
    gridTemplateColumns: '184px minmax(0, 1fr)',
    gridTemplateRows: chartSizes.dates,
    paddingInline: 28,
    userSelect: 'none',
    WebkitUserSelect: 'none',
  },
  inHand: { display: 'block', paddingInline: 0 },
  rows: (many: number) => ({ gridRow: `1 / span ${String(many)}` }),
  row: (at: number) => ({ gridColumn: 1, gridRow: at }),
  names: {
    display: 'grid',
    gridColumn: 1,
    gridTemplateColumns: 'minmax(0, 1fr)',
    gridTemplateRows: 'subgrid',
    boxSizing: 'border-box',
  },
  tools: {
    gridColumn: 1,
    gridRow: '1 / -1',
    alignSelf: 'start',
    position: 'sticky',
    zIndex: 7,
    insetBlockStart: 0,
    display: 'flex',
    boxSizing: 'border-box',
    height: chartSizes.dates,
    alignItems: 'center',
    gap: 2,
    marginInlineStart: -6,
    backgroundColor: tokens.surface,
  },
  tool: { width: 28, height: 26, borderRadius: 7 },
  toolWide: { height: 26, paddingInline: 8, borderRadius: 7, fontSize: 13, fontWeight: 400 },
  toolInHand: { width: 40, height: 40 },
  toolWideInHand: { height: 40, paddingInline: 10 },
  glyph: { width: 15, height: 15 },
  named: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 48,
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'flex-start',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  name: {
    display: 'flex',
    maxWidth: 176,
    height: 22,
    alignItems: 'center',
    gap: 8,
    marginInlineStart: -6,
    paddingInline: 6,
    borderRadius: 6,
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  when: {
    maxWidth: 160,
    height: 20,
    marginInlineStart: 11,
    paddingInline: 6,
    borderRadius: 6,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  whenKey: {
    cursor: 'pointer',
    outline: 'none',
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 24%, transparent)`,
    textUnderlineOffset: 4,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  whenHeld: { color: tokens.warningForeground },
  lanes: {
    display: 'grid',
    gridColumn: 2,
    gridTemplateColumns: 'minmax(0, 1fr)',
    gridTemplateRows: 'subgrid',
  },
  axis: {
    position: 'relative',
    minWidth: 0,
    overflowX: 'clip',
    touchAction: 'pan-y',
    outline: 'none',
    borderRadius: 6,
    cursor: 'default',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  near: { cursor: { default: 'grab', ':active': 'grabbing' } },
  lane: {
    position: 'relative',
    boxSizing: 'border-box',
    minHeight: 48,
    minWidth: 0,
    // what follows a stage lies under its bar
    paddingBlockStart: 41,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  needle: {
    position: 'absolute',
    zIndex: 2,
    insetBlock: `${chartSizes.dates} 0`,
    width: 1.5,
    backgroundColor: tokens.foreground,
    pointerEvents: 'none',
  },
  at: (from: string) => ({ left: from }),
  // in the hand: the name over the line, and the line as wide as the page
  laneInHand: { minHeight: 66, paddingBlockStart: 22 },
  laneUndated: { minHeight: 36 },
  laneBar: {
    position: 'relative',
    boxSizing: 'border-box',
    minHeight: 44,
    marginBlockStart: -6,
    paddingBlockStart: 41,
  },
  beside: { position: 'relative', zIndex: 1, minWidth: 6 },
  unseen: { visibility: 'hidden' },
  along: (from: string, wide: string) => ({ marginInlineStart: from, width: wide }),
  over: {
    position: 'absolute',
    zIndex: 3,
    insetBlockStart: 5,
    insetInlineStart: 0,
    display: 'flex',
    maxWidth: '100%',
    height: 20,
    alignItems: 'center',
    gap: 8,
    paddingInlineStart: 1,
    paddingInlineEnd: 6,
    fontSize: 14,
    lineHeight: '20px',
    pointerEvents: 'none',
    // the line that says now passes behind the words
    backgroundColor: tokens.surface,
  },
  overName: { fontWeight: 600 },
  overWhen: {
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
})

const pc = (share: number) => `${share.toFixed(3)}%`

/** closer, further off, all of it, and back to today */
export function ChartTools({
  chart,
  now,
  wide = false,
}: {
  chart: ChartView
  now: number
  wide?: boolean
}) {
  const { view, whole, near } = chart
  const tool = stylex.props(styles.tool, wide && styles.toolInHand).className
  const word = stylex.props(styles.toolWide, wide && styles.toolWideInHand).className
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.stages_wider()}
        title={m.stages_wider()}
        disabled={!near}
        onClick={() => chart.by(1 / 1.8)}
        className={tool}
      >
        <MinusIcon aria-hidden {...stylex.props(styles.glyph)} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.stages_closer()}
        title={m.stages_closer()}
        disabled={spanOf(view) <= closestTo(whole) * 1.001}
        onClick={() => chart.by(1.8)}
        className={tool}
      >
        <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
      </Button>
      <Button
        variant="ghost"
        aria-label={m.stages_whole()}
        title={m.stages_whole()}
        disabled={!near}
        onClick={chart.all}
        className={word}
      >
        {m.stages_wholeKey()}
      </Button>
      {!wide && (
        <Button
          variant="ghost"
          aria-label={m.stages_today()}
          title={m.stages_today()}
          disabled={!near}
          onClick={() => chart.move(now - spanOf(view) * 0.35)}
          className={word}
        >
          {m.stages_todayKey()}
        </Button>
      )}
    </>
  )
}

export function PlanChart({
  work,
  state,
  hand = false,
  onOpen,
  onTime,
}: {
  work: Stages
  state: PlanChartState
  /** drawn for a phone: names over the lines, and the tools elsewhere */
  hand?: boolean
  onOpen: (id: string) => void
  /** asks when a stage is to begin, starting from where its edge was dragged to */
  onTime: (index: number, dragged: number | null) => void
}) {
  const { stages, edits, may, shape, zone } = work
  const { chart, drawn, width, now, held, hold, seat } = state
  const { moment, until } = useStageTimes()
  const [touched, touch] = useState<string | null>(null)
  const spot = spotIn(chart.view, now)
  const lane = (stage: Stage, index: number) => {
    const settable = may && takesTime(stages, index)
    const before = index === 0 ? null : drawn[index - 1]!.at
    return (
      <ChartRow
        stage={stage}
        drawn={drawn[index]!}
        chart={chart}
        width={width}
        now={now}
        touched={touched === stage.id}
        least={may && stage.standing === 'later' && index > 0 ? Math.max(now, before ?? now) : null}
        held={held?.id === stage.id}
        dragging={held !== null}
        low={index > 1 && index >= stages.length - 2}
        onTouch={(on) => touch(on ? stage.id : null)}
        onOpen={() => onOpen(stage.id)}
        onTime={settable ? () => onTime(index, null) : null}
        onHold={(at) => hold(at === null ? null : { id: stage.id, at })}
        onDrop={(at) => {
          hold(null)
          touch(null)
          onTime(index, momentOf(at, zone))
        }}
        flag={held === null ? '' : until(momentOf(held.at, zone))}
      >
        {(bar) => (
          <div
            inert={bar === null}
            {...stylex.props(
              styles.beside,
              bar === null
                ? styles.unseen
                : styles.along(pc(bar.seenFrom), pc(bar.seenTo - bar.seenFrom)),
            )}
          >
            <Follower batchId={work.batch.id} stage={stage} shown={{ kind: 'bar' }} />
          </div>
        )}
      </ChartRow>
    )
  }
  const whenOf = (stage: Stage, index: number) =>
    stage.at === null
      ? index === shape.undated && may
        ? m.stages_setTime()
        : stage.note || m.stages_undated()
      : moment(held?.id === stage.id ? momentOf(held.at, zone) : stage.at)
  const axis = (
    <div
      ref={seat}
      id="stages-chart"
      role="group"
      aria-label={m.stages_chart()}
      tabIndex={0}
      data-near={chart.near || undefined}
      {...chart.handlers}
      onPointerDown={(event) => {
        // whatever a finger asked about before is done with
        touch(null)
        chart.handlers.onPointerDown(event)
      }}
      {...stylex.props(
        styles.axis,
        chart.near && styles.near,
        !hand && styles.lanes,
        !hand && styles.rows(stages.length + 1),
      )}
    >
      <ChartGround chart={chart} width={width} />
      <ChartDates chart={chart} width={width} now={now} nowSaid={moment(momentOf(now, zone))} />
      {stages.map((stage, index) =>
        hand ? (
          <div
            key={stage.id}
            {...stylex.props(
              styles.lane,
              styles.laneInHand,
              stage.at === null && styles.laneUndated,
            )}
          >
            <div {...stylex.props(styles.over)}>
              <StageDot standing={stage.standing} />
              <span {...stylex.props(styles.words, styles.overName)}>{stage.name}</span>
              <span {...stylex.props(styles.overWhen)}>{whenOf(stage, -1)}</span>
            </div>
            {stage.at !== null && <div {...stylex.props(styles.laneBar)}>{lane(stage, index)}</div>}
          </div>
        ) : (
          <div
            key={stage.id}
            data-lane={stage.id}
            {...stylex.props(styles.lane, styles.row(index + 2))}
          >
            {lane(stage, index)}
          </div>
        ),
      )}
      {spot >= 0 && spot <= 100 && (
        <span aria-hidden {...stylex.props(styles.needle, styles.at(pc(spot)))} />
      )}
    </div>
  )
  if (hand) return <div {...stylex.props(styles.chart, styles.inHand)}>{axis}</div>
  return (
    <section aria-label={m.stages_times()} {...stylex.props(styles.chart)}>
      <div {...stylex.props(styles.names, styles.rows(stages.length + 1))}>
        <div {...stylex.props(styles.tools)}>
          <ChartTools chart={chart} now={now} />
        </div>
        {stages.map((stage, index) => {
          const settable = may && takesTime(stages, index)
          const when = whenOf(stage, index)
          return (
            <div key={stage.id} {...stylex.props(styles.named, styles.row(index + 2))}>
              <button type="button" onClick={() => onOpen(stage.id)} {...stylex.props(styles.name)}>
                <StageDot standing={stage.standing} silent />
                <span {...stylex.props(styles.words)}>{stage.name}</span>
                {edits.has(stage.id) && <UnsavedDot />}
              </button>
              {settable ? (
                <button
                  type="button"
                  aria-label={m.stages_changeTimeOf({ name: stage.name })}
                  onClick={() => onTime(index, null)}
                  {...stylex.props(
                    styles.when,
                    styles.whenKey,
                    held?.id === stage.id && styles.whenHeld,
                  )}
                >
                  {when}
                </button>
              ) : (
                <span title={stage.note || undefined} {...stylex.props(styles.when)}>
                  {when}
                </span>
              )}
            </div>
          )
        })}
      </div>
      {axis}
    </section>
  )
}
