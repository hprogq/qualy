import type { Stage } from './plan.ts'
import { DAY, momentOf, wallOf } from './wall.ts'

// What has not begun, put where somebody wants it: each way of doing so says
// what the plan becomes, for it to be shown before it is done.

export interface Placed {
  /** the stage; null for one that is added */
  readonly id: string | null
  readonly name: string
  readonly at: number | null
}

const placed = ({ id, name, at }: Stage): Placed => ({ id, name, at })

/** as far on, in what the wall shows, as one moment is from another */
const alongWith = (from: number, to: number, zone: string | undefined) => {
  const by = wallOf(to, zone) - wallOf(from, zone)
  return (at: number) => momentOf(wallOf(at, zone) + by, zone)
}

/** one stage begins at another time, and the ones behind it that have one move along with it */
export const timed = (
  stages: readonly Stage[],
  index: number,
  at: number,
  along: boolean,
  zone: string | undefined,
): readonly Placed[] => {
  const from = stages[index]!.at
  const move = from === null ? null : alongWith(from, at, zone)
  return stages.map((stage, here) =>
    here === index
      ? { ...placed(stage), at }
      : along && move !== null && here > index && stage.at !== null
        ? { ...placed(stage), at: move(stage.at) }
        : placed(stage),
  )
}

/** how long a stage lasts by the wall; null while it has no end */
const longBy = (stage: Stage, zone: string | undefined): number | null =>
  stage.at === null || stage.until === null
    ? null
    : wallOf(stage.until, zone) - wallOf(stage.at, zone)

/** a stage and the one after it change places, each as long as it was */
export const swapped = (
  stages: readonly Stage[],
  index: number,
  zone: string | undefined,
): readonly Placed[] => {
  const [first, second] = [stages[index]!, stages[index + 1]!]
  // the last one has no end: it is given as long as the other had
  const long = longBy(second, zone) ?? longBy(first, zone)
  const next = stages.map(placed)
  next[index] = { ...placed(second), at: first.at }
  next[index + 1] = {
    ...placed(first),
    at:
      first.at === null || second.at === null || long === null
        ? second.at
        : momentOf(wallOf(first.at, zone) + long, zone),
  }
  return next
}

/** a stage taken away, and the ones behind it moved up to where it began, or left where they are */
export const without = (
  stages: readonly Stage[],
  index: number,
  closing: boolean,
  zone: string | undefined,
): readonly Placed[] => {
  const gone = stages[index]!
  const up =
    closing && gone.at !== null && gone.until !== null ? alongWith(gone.until, gone.at, zone) : null
  return stages.flatMap((stage, here) =>
    here === index
      ? []
      : [
          up !== null && here > index && stage.at !== null
            ? { ...placed(stage), at: up(stage.at) }
            : placed(stage),
        ],
  )
}

/** the times taken back from one stage on */
export const undatedFrom = (stages: readonly Stage[], index: number): readonly Placed[] =>
  stages.map((stage, here) => (here >= index ? { ...placed(stage), at: null } : placed(stage)))

/**
 * One more stage: behind another, for so many days, with whatever was to begin
 * there begun that much later; or at the end, without a time.
 */
export const withOne = (
  stages: readonly Stage[],
  name: string,
  behind: { readonly index: number; readonly days: number } | null,
  zone: string | undefined,
): readonly Placed[] => {
  const next = behind === null ? undefined : stages[behind.index + 1]
  if (behind === null || next?.at == null) {
    return [...stages.map(placed), { id: null, name, at: null }]
  }
  const later = (at: number) => momentOf(wallOf(at, zone) + behind.days * DAY, zone)
  return [
    ...stages.slice(0, behind.index + 1).map(placed),
    { id: null, name, at: next.at },
    ...stages
      .slice(behind.index + 1)
      .map((stage) =>
        stage.at === null ? placed(stage) : { ...placed(stage), at: later(stage.at) },
      ),
  ]
}

/** one stage of the outcome beside what it was */
export interface Outcome {
  readonly id: string | null
  readonly name: string
  /** its place in the plan as it becomes */
  readonly index: number
  /** when it began before; null where it had no time, or was not there */
  readonly was: number | null
  /** null for one that is being given a time and has none yet */
  readonly at: number | null
  readonly moved: boolean
  /** how long it lasted, and will; null where it has no end */
  readonly wasLong: number | null
  readonly long: number | null
}

/** the stages with a time as they become, from the one before the first that is touched on */
export const outcomeOf = (
  stages: readonly Stage[],
  next: readonly Placed[],
): readonly Outcome[] => {
  const before = new Map(stages.map((stage) => [stage.id, stage]))
  const rows = next.flatMap(({ id, name, at }, index): readonly Outcome[] => {
    if (at === null) return []
    const was = id === null ? undefined : before.get(id)
    const end = next[index + 1]?.at ?? null
    return [
      {
        id,
        name,
        index,
        was: was?.at ?? null,
        at,
        moved: was?.at !== at,
        wasLong: was?.at == null || was.until === null ? null : was.until - was.at,
        long: end === null ? null : end - at,
      },
    ]
  })
  const first = rows.findIndex(({ moved, long, wasLong }) => moved || long !== wasLong)
  return rows.slice(Math.max(0, first - (rows[first]?.moved === true ? 1 : 0)))
}
