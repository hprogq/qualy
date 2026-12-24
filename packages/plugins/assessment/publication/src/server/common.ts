import { Clock, Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import {
  AssessmentConfigurationAccess,
  AssessmentRoundHistory,
} from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { PublicationNotFound } from '../errors.ts'
import { MANAGE } from '../permissions.ts'
import { type Decided, type Standing, standingsOf } from '../standing.ts'
import { publicationOf, publicationsOf } from './db.ts'

// What every part of this service stands on.

export const servicesOf = Effect.gen(function* () {
  const provided = yield* withDatabase
  const access = yield* AssessmentConfigurationAccess
  const history = yield* AssessmentRoundHistory
  const audit = yield* Audit

  /** a query that fails is a fault of ours, and nothing a caller could act on */
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm>) =>
    provided(effect).pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          (error as { _tag?: string } | null)?._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>>

  /** whoever publishes a round administers it, and may publish it as well */
  const requireRound = (tenantId: string, batchId: string, as: Principal) =>
    access.requireManage(tenantId, batchId, as, [MANAGE])

  /** the same for a publication already found, whose round is there by its key */
  const requirePublisher = (tenantId: string, batchId: string, as: Principal) =>
    requireRound(tenantId, batchId, as).pipe(
      Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)),
    )

  const roundOf = (tenantId: string, batchId: string) =>
    history
      .round(tenantId, batchId)
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)))

  const find = Effect.fnUntraced(function* (tenantId: string, id: string) {
    const publication = yield* withDb(publicationOf(tenantId, id))
    return publication ?? (yield* new PublicationNotFound())
  })

  /**
   * The same asked by whoever goes on to write, inside their transaction. The
   * round is held until it ends, and one round's publications are written
   * under that alone: each is judged beside the others.
   */
  const holdRound = (tenantId: string, batchId: string, as: Principal) =>
    access.holdManaged(tenantId, batchId, as, [MANAGE])

  /** a publication as it is once nobody else can be writing it, by who may */
  const holdPublication = Effect.fnUntraced(function* (
    tenantId: string,
    id: string,
    as: Principal,
  ) {
    const { batchId } = yield* find(tenantId, id)
    yield* holdRound(tenantId, batchId, as).pipe(
      Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)),
    )
    return yield* find(tenantId, id)
  })

  /**
   * Where the publications of a round stand this moment. `as` puts one of
   * them differently from how it is stored, to ask what would become of it.
   */
  const standings = Effect.fnUntraced(function* (tenantId: string, batchId: string, as?: Decided) {
    const round = yield* roundOf(tenantId, batchId)
    const publications = yield* withDb(publicationsOf(tenantId, batchId))
    const now = yield* Clock.currentTimeMillis
    const standing = standingsOf(
      as === undefined ? publications : publications.map((one) => (one.id === as.id ? as : one)),
      round.stages,
      now,
    )
    return {
      round,
      publications,
      now,
      of: (id: string): Standing => standing.get(id)!,
    }
  })

  return {
    withDb,
    history,
    audit,
    requireRound,
    requirePublisher,
    holdRound,
    holdPublication,
    find,
    standings,
  }
})

export type Services = Effect.Success<typeof servicesOf>
