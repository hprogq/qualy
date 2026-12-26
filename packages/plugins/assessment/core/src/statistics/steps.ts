import { REVIEW_ROUTES, type ReviewRoute, stageRoles } from '../review/chain.ts'
import { readPolicy } from '../review/policy.ts'
import type { CountedStep } from './reviews-db.ts'

// The steps of a round's reviews. Every question has routes of its own, and
// most of them ask the same people in turn: a step is told once, by what it
// is called, whichever questions it is a step of.

export interface RouteStep {
  /** stable as long as the step is called the same */
  readonly key: string
  readonly route: ReviewRoute
  /** the administrator's name for it; null where it goes by whom it asks */
  readonly label: string | null
  readonly roleNames: readonly string[]
  /** where it stands on each question's own route */
  readonly counted: readonly CountedStep[]
}

export const routeSteps = (
  taken: readonly { readonly revisionId: string; readonly reviewPolicy: unknown }[],
  roleName: (id: string) => string,
): readonly RouteStep[] => {
  const found = new Map<
    string,
    Omit<RouteStep, 'key' | 'counted'> & {
      places: Omit<CountedStep, 'step'>[]
      first: number
      last: number
    }
  >()
  for (const { revisionId, reviewPolicy } of taken) {
    const policy = readPolicy(reviewPolicy)
    for (const route of REVIEW_ROUTES)
      for (const [index, stage] of policy[route].entries()) {
        const label = stage.label?.trim() || null
        const roleNames = label === null ? stageRoles(stage.selector).map(roleName) : []
        const key = `${route}:${label ?? roleNames.toSorted().join(',')}`
        const step = found.get(key) ?? {
          route,
          label,
          roleNames,
          places: [],
          first: index,
          last: index,
        }
        step.places.push({ revisionId, route, stageId: stage.id })
        step.first = Math.min(step.first, index)
        step.last = Math.max(step.last, index)
        found.set(key, step)
      }
  }
  // a step some questions skip stands where the longest of the routes has it
  return [...found]
    .toSorted(
      ([a, one], [b, other]) =>
        REVIEW_ROUTES.indexOf(one.route) - REVIEW_ROUTES.indexOf(other.route) ||
        one.last - other.last ||
        one.first - other.first ||
        a.localeCompare(b),
    )
    .map(([key, { route, label, roleNames, places }], step) => ({
      key,
      route,
      label,
      roleNames,
      counted: places.map((place) => ({ ...place, step })),
    }))
}

/** the axis the times of all the steps are told along, in seconds */
const REACHES = [6, 12, 24, 48, 96, 192, 336, 672, 1344, 2688].map((hours) => hours * 3600)

/** into how many cells the times of a step are told */
export const TIME_CELLS = 48

/** a number of times, the middle one of them and the one nine in ten are no longer than */
export interface Times {
  readonly cells: readonly number[]
  readonly middle: number
  readonly ninetieth: number
}

const quantile = (sorted: readonly number[], part: number): number => {
  const place = (sorted.length - 1) * part
  const below = sorted[Math.floor(place)]!
  return below + (sorted[Math.ceil(place)]! - below) * (place - Math.floor(place))
}

/** the middle one of these; null where there is none */
export const middleOf = (times: readonly number[]): number | null =>
  times.length === 0
    ? null
    : quantile(
        times.toSorted((a, b) => a - b),
        0.5,
      )

/** how long each step takes, all along one axis that nine in ten of the slowest's fit well within */
export const timesOf = (
  steps: readonly (readonly number[])[],
): { readonly reach: number; readonly steps: readonly (Times | null)[] } => {
  const sorted = steps.map((took) => took.toSorted((a, b) => a - b))
  const ends = sorted.map((took) => (took.length === 0 ? 0 : quantile(took, 0.9)))
  const longest = Math.max(0, ...ends) * 1.25
  const reach = REACHES.find((one) => one >= longest) ?? REACHES.at(-1)!
  return {
    reach,
    steps: sorted.map((took, at): Times | null => {
      if (took.length === 0) return null
      const cells = Array.from({ length: TIME_CELLS }, () => 0)
      // whatever took longer than the axis is long stands at its end
      for (const one of took)
        cells[Math.max(0, Math.min(TIME_CELLS - 1, Math.floor((one / reach) * TIME_CELLS)))]! += 1
      return { cells, middle: quantile(took, 0.5), ninetieth: ends[at]! }
    }),
  }
}
