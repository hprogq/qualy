import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import type { Principal } from '@qualy/rbac-contract'
import { Entrances, entrancesLayer, type Entrance } from '../src/entrance.ts'

// Which page somebody goes through first: the soonest of those that have
// something to ask of them, and none for nobody.

const person: Principal = { tenantId: 't', userId: 'u', sessionId: 's' }

const asking = (page: `${string}/${string}`, order: number, of: readonly string[]): Entrance => ({
  page,
  order,
  asks: ({ userId }) => Effect.succeed(of.includes(userId)),
})

const run = <A>(effect: (entrances: Entrances['Service']) => Effect.Effect<A, never, any>) =>
  Effect.runPromise(
    Effect.scoped(Effect.flatMap(Entrances, effect)).pipe(
      Effect.provide(entrancesLayer),
    ) as Effect.Effect<A>,
  )

const firstFor = (all: readonly Entrance[], principal: Principal | undefined) =>
  run((entrances) =>
    Effect.gen(function* () {
      for (const one of all) yield* entrances.add(one)
      return yield* entrances.of(principal)
    }),
  )

describe('entrances', () => {
  it('sends nobody anywhere while nothing is asked', async () => {
    expect(await firstFor([], person)).toBeNull()
    expect(await firstFor([asking('a/ask', 1, [])], person)).toBeNull()
  })

  it('goes to the soonest that asks something', async () => {
    const all = [asking('b/ask', 2, ['u']), asking('a/ask', 1, []), asking('c/ask', 3, ['u'])]
    expect(await firstFor(all, person)).toBe('b/ask')
  })

  it('passes over one that fails, which keeps nobody from their page', async () => {
    const broken: Entrance = { page: 'a/ask', order: 1, asks: () => Effect.die(new Error('no')) }
    expect(await firstFor([broken], person)).toBeNull()
    expect(await firstFor([broken, asking('b/ask', 2, ['u'])], person)).toBe('b/ask')
  })

  it('asks nothing of a visitor', async () => {
    expect(await firstFor([asking('a/ask', 1, ['u'])], undefined)).toBeNull()
  })

  it('is gone with whoever added it', async () => {
    const left = await run((entrances) =>
      Effect.gen(function* () {
        yield* Effect.scoped(entrances.add(asking('a/ask', 1, ['u'])))
        return yield* entrances.of(person)
      }),
    )
    expect(left).toBeNull()
  })
})
