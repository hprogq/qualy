import { useCallback, useMemo, useState } from 'react'
import { useNow } from '../batch/use-now.ts'
import { useWidthOf } from '../use-width-of.ts'
import { aimOf, drawnOf, firstView, wholeOf } from './chart.ts'
import { useChartView } from './use-chart-view.ts'
import type { Stages } from './use-stages.ts'
import { wallOf } from './wall.ts'

/** what the axis is taken to be until it can be measured */
const ASSUMED = { desk: 690, hand: 358 } as const

/** the chart as it is looked at: what is drawn, from when to when, and what is held in the hand */
export const usePlanChart = (work: Stages, hand: boolean) => {
  const { stages, shape, zone } = work
  const [measure, measured] = useWidthOf()
  const width = measured === null || measured === 0 ? ASSUMED[hand ? 'hand' : 'desk'] : measured
  const now = wallOf(useNow(), zone)
  const [held, hold] = useState<{ readonly id: string; readonly at: number } | null>(null)
  const drawn = useMemo(() => drawnOf(stages, (at) => wallOf(at, zone), held), [stages, zone, held])
  const whole = useMemo(
    // the dates stand still while an edge is dragged over them
    () =>
      wholeOf(
        drawnOf(stages, (at) => wallOf(at, zone), null),
        now,
      ),
    [stages, zone, now],
  )
  const first = useMemo(
    () => firstView(drawn, shape.now, now, whole, width),
    // where it opens is settled by the plan, not by an edge on its way
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stages, shape.now, whole, width],
  )
  const chart = useChartView(whole, first, (view) => aimOf(drawn, view, now, width))
  const { attach } = chart
  const seat = useCallback(
    (node: HTMLElement | null) => {
      attach(node)
      measure(node)
    },
    [attach, measure],
  )
  return { chart, drawn, width, now, held, hold, seat }
}

export type PlanChartState = ReturnType<typeof usePlanChart>
