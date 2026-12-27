import { mayTakePassword, opensFor, type Own, type OwnWay } from './own.ts'

// How well an account is kept, as a figure out of a hundred, and what would
// raise it. It is advice: nothing here has to be done, and nothing in the
// product waits for it. What cannot be done by somebody themselves - a second
// way in where the institution has only one for them - does not count.

/** what each weighs: being able to come in at all, and what makes losing that less likely */
const WEIGHT = { way: 60, email: 20, second: 20 }
type Part = keyof typeof WEIGHT

export type SafetyStep =
  /** an address that is proven theirs, which a forgotten password comes back through */
  | { readonly key: 'email'; readonly points: number }
  /** another way in, for when the one they use is out of reach */
  | {
      readonly key: 'second'
      readonly points: number
      /** a password can be set now */
      readonly password: boolean
      /** accounts elsewhere that can be bound now */
      readonly bind: readonly OwnWay[]
    }

export interface Safety {
  readonly score: number
  /** the same as parts of a whole, each as heavy as it counts */
  readonly shares: readonly { readonly weight: number; readonly full: number }[]
  /** what would raise it, the first to do first */
  readonly steps: readonly SafetyStep[]
}

export const safetyOf = (own: Own, ways: readonly OwnWay[]): Safety => {
  const open = ways.filter((way) => opensFor(way, own)).length
  const bind = ways.filter(({ bindHref }) => bindHref !== null)
  const parts: readonly { readonly key: Part; readonly done: boolean }[] = [
    { key: 'way', done: true },
    { key: 'email', done: own.emailVerified },
    ...(open > 1 || own.passwordStatus === 'unset' || bind.length > 0
      ? [{ key: 'second' as const, done: open > 1 }]
      : []),
  ]
  const whole = parts.reduce((sum, { key }) => sum + WEIGHT[key], 0)
  const points = (key: Part) => Math.round((WEIGHT[key] / whole) * 100)
  const steps = parts.flatMap(({ key, done }): SafetyStep[] =>
    done || key === 'way'
      ? []
      : key === 'email'
        ? [{ key, points: points(key) }]
        : [
            {
              key,
              points: points(key),
              password: own.passwordStatus === 'unset' && mayTakePassword(own),
              bind,
            },
          ],
  )
  return {
    score: 100 - steps.reduce((sum, step) => sum + step.points, 0),
    shares: parts.map(({ key, done }) => ({ weight: WEIGHT[key], full: done ? 1 : 0 })),
    steps,
  }
}
