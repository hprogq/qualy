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
 * How many formulas one person may have in the compiler at once: to publish
 * them, or because the assistant tries one for them. Two, so that one can be
 * tried while another is published; one more is refused, not queued. What an
 * editor compiles as its author types stays on the author's own machine.
 */
const COMPILES_PER_PERSON = 2

/** what one person may ask of the library in a while, and at once */
export const makeAllowance = Effect.gen(function* () {
  // Every draft write keeps a whole snapshot, and a write is cheap to send:
  // a restore of a large earlier state is a hundred bytes asking for a
  // quarter megabyte to be stored. So each person draws writes from an
  // allowance that refills over time. Keyed by tenant and user: one person
  // with several windows has one allowance.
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

  // What one person has running, so that one person cannot hold the compiler
  // on everybody else's behalf.
  const running = yield* Ref.make<ReadonlyMap<string, number>>(new Map())
  const admitted = <A, E, R>(
    as: Principal,
    work: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E | FormulaAuthoringBusy, R> => {
    const key = `${as.tenantId}:${as.userId}`
    return Effect.acquireUseRelease(
      Ref.modify(running, (held) => {
        const now = held.get(key) ?? 0
        if (now >= COMPILES_PER_PERSON) return [false, held] as const
        const next = new Map(held)
        next.set(key, now + 1)
        return [true, next] as const
      }),
      (seated): Effect.Effect<A, E | FormulaAuthoringBusy, R> =>
        seated ? work : Effect.fail(new FormulaAuthoringBusy()),
      (seated) =>
        seated
          ? Ref.update(running, (held) => {
              const next = new Map(held)
              const left = (held.get(key) ?? 1) - 1
              if (left > 0) next.set(key, left)
              else next.delete(key)
              return next
            })
          : Effect.void,
    )
  }

  return { chargeDraftWrite, admitted }
})

export type Allowance = Effect.Success<typeof makeAllowance>
