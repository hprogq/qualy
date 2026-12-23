import { Clock, Effect, Ref } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { FormulaAuthoringBusy } from '../errors.ts'

/**
 * Draft writes one person may make in a burst, and how long each one takes
 * to come back. Saving is a deliberate act in the editor, so nobody writing
 * a formula meets this; a script replaying saves to fill the disk does.
 */
const DRAFT_WRITE_BURST = 40
const DRAFT_WRITE_REFILL_MS = 6_000

/**
 * How many runs - try-runs, publications, published versions tried - one
 * person may have under way at once. Two, so a draft and a publication can
 * be tried side by side; one more is refused, not queued.
 */
const RUNS_PER_PERSON = 2

/**
 * How many contract previews one person may have under way at once, counted
 * apart from the runs. The editor asks for one by itself as the author
 * types, one at a time per window; counted with the runs, a preview still
 * out refused the author's own press on "run" or "publish" right after it.
 */
const PREVIEWS_PER_PERSON = 2

/** what one person may ask of the library in a while, and at once */
export const makeAllowance = Effect.gen(function* () {
  // Every draft write keeps a whole snapshot, and a write is cheap to send:
  // a restore of a large earlier state is a hundred bytes asking for a
  // quarter megabyte to be stored. So each person draws writes from an
  // allowance that refills over time. Keyed by tenant and user, like the
  // language seats: one person with several windows has one allowance.
  const allowances = yield* Ref.make<
    ReadonlyMap<string, { readonly tokens: number; readonly at: number }>
  >(new Map())
  const chargeDraftWrite = (as: Principal) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const key = `${as.tenantId}:${as.userId}`
      const granted = yield* Ref.modify(allowances, (held) => {
        const was = held.get(key)
        const refilled =
          was === undefined
            ? DRAFT_WRITE_BURST
            : Math.min(DRAFT_WRITE_BURST, was.tokens + (now - was.at) / DRAFT_WRITE_REFILL_MS)
        if (refilled < 1) return [false, held] as const
        const next = new Map(held)
        next.set(key, { tokens: refilled - 1, at: now })
        return [true, next] as const
      })
      if (!granted) return yield* new FormulaAuthoringBusy()
    })

  // What one person has running, so that one person cannot hold the lane
  // above, or the compiler's queue, on everybody else's behalf. Previews the
  // editor asks for on its own are counted in a ledger of their own.
  const running = yield* Ref.make<ReadonlyMap<string, number>>(new Map())
  const previewing = yield* Ref.make<ReadonlyMap<string, number>>(new Map())
  const seatedIn =
    (ledger: Ref.Ref<ReadonlyMap<string, number>>, most: number) =>
    <A, E, R>(
      as: Principal,
      work: Effect.Effect<A, E, R>,
    ): Effect.Effect<A, E | FormulaAuthoringBusy, R> => {
      const key = `${as.tenantId}:${as.userId}`
      return Effect.acquireUseRelease(
        Ref.modify(ledger, (held) => {
          const now = held.get(key) ?? 0
          if (now >= most) return [false, held] as const
          const next = new Map(held)
          next.set(key, now + 1)
          return [true, next] as const
        }),
        (seated): Effect.Effect<A, E | FormulaAuthoringBusy, R> =>
          seated ? work : Effect.fail(new FormulaAuthoringBusy()),
        (seated) =>
          seated
            ? Ref.update(ledger, (held) => {
                const next = new Map(held)
                const left = (held.get(key) ?? 1) - 1
                if (left > 0) next.set(key, left)
                else next.delete(key)
                return next
              })
            : Effect.void,
      )
    }
  const admitted = seatedIn(running, RUNS_PER_PERSON)
  const admittedPreview = seatedIn(previewing, PREVIEWS_PER_PERSON)

  return { chargeDraftWrite, admitted, admittedPreview }
})

export type Allowance = Effect.Success<typeof makeAllowance>
