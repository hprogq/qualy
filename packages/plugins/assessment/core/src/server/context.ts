import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { withDatabase } from '@qualy/plugin-database/server'
import { Storage } from '@qualy/plugin-storage/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Arrivals } from '../advice/arrivals.ts'
import { ItemTypeCatalog, ScoringDefinitionCatalog } from '../plugin.ts'

/** what every part of this domain's service is built from */
export const serviceContext = Effect.gen(function* () {
  return {
    withDb: yield* withDatabase,
    rbac: yield* Rbac,
    audit: yield* Audit,
    itemTypes: yield* ItemTypeCatalog,
    scoring: yield* ScoringDefinitionCatalog,
    storage: yield* Storage,
    arrivals: yield* Arrivals,
  }
})

export type ServiceContext = Effect.Success<typeof serviceContext>

/** a query that fails is a fault of ours, and nothing a caller could act on */
export const dieQuery = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>, R> =>
  effect.pipe(
    Effect.catchIf(
      (error): error is E & { _tag: 'QueryFailed' } =>
        typeof error === 'object' &&
        error !== null &&
        (error as { _tag?: string })._tag === 'QueryFailed',
      (error) => Effect.die(error),
    ),
  ) as never
