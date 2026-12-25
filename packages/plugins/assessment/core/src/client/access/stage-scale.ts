import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

// How far along the round something runs, told by its stages rather than by
// the clock: each of them takes the same room, so one that lasts an afternoon
// is seen beside one that lasts a month, and what is measured against them
// lies in the stage it ends in.

export type StageDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getTimeline'
>['timeline'][number]

export interface StageSpan {
  readonly id: string
  readonly name: string
  readonly status: StageDto['status']
  readonly from: number
  /** when it ends; null for one nobody has said that of */
  readonly to: number | null
}

/** the stages that have a time, in their order; the first without one ends what can be told */
export const spansOf = (stages: readonly StageDto[]): readonly StageSpan[] => {
  const dated: StageDto[] = []
  for (const stage of stages) {
    if (stage.entry.at === null) break
    dated.push(stage)
  }
  return dated.map((stage, index) => ({
    id: stage.phaseId,
    name: stage.displayName,
    status: stage.status,
    from: Date.parse(stage.entry.at!),
    to: dated[index + 1] === undefined ? null : Date.parse(dated[index + 1]!.entry.at!),
  }))
}

/** where a moment lies along them, from 0 to 1; never is where they end */
export const placeAt = (spans: readonly StageSpan[], at: number | null): number => {
  if (spans.length === 0) return 0
  if (at === null) return 1
  const index = spans.findLastIndex(({ from }) => from <= at)
  if (index === -1) return 0
  const { from, to } = spans[index]!
  // the last of them has no end to measure by: it is as long as the ones before it are on average
  const known = spans.flatMap((span) => (span.to === null ? [] : [span.to - span.from]))
  const usual =
    known.length === 0 ? 7 * 86_400_000 : known.reduce((sum, one) => sum + one, 0) / known.length
  const long = to === null ? usual : to - from
  const within = long <= 0 ? 0 : Math.min(1, (at - from) / long)
  return Math.min(1, (index + within) / spans.length)
}

/** the ends of stages somebody may be given something until: still to come, the soonest first */
export const endsAhead = (spans: readonly StageSpan[], now: number) =>
  spans.flatMap(({ id, name, to }) => (to === null || to <= now ? [] : [{ id, name, at: to }]))
