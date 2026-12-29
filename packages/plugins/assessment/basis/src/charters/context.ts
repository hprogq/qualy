import { Clock, Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import type { Principal } from '@qualy/rbac-contract'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import { Documents } from '@qualy/plugin-documents/server'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { Storage } from '@qualy/plugin-storage/server'
import { LIBRARY } from '../ability.ts'
import { CharterRefused } from '../errors.ts'
import { makeAccess } from './access.ts'
import { editionOf } from './db.ts'

/** what every part of the library is built from */
export const libraryContext = Effect.gen(function* () {
  const provided = yield* withDatabase
  const features = yield* LlmFeatures
  const access = yield* makeAccess

  /**
   * Runs it on this plugin's own connection. A query that fails is a fault of
   * ours, and nothing a caller could act on.
   */
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm | LlmFeatures>) =>
    provided(Effect.provideService(effect, LlmFeatures, features)).pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          (error as { _tag?: string } | null)?._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>>

  /** who changes something, and when */
  const by = (as: Principal) =>
    Effect.map(Clock.currentTimeMillis, (now) => ({ at: new Date(now), userId: as.userId }))

  /** the edition of a charter that may be put right, held with it */
  const holdDraft = Effect.fnUntraced(function* (as: Principal, charterId: string) {
    const charter = yield* access.hold(as, charterId)
    const edition =
      charter.draftEditionId === null
        ? null
        : yield* editionOf(as.tenantId, charter.draftEditionId, true)
    if (edition === null || edition.state !== 'proofreading') {
      return yield* new CharterRefused({ reason: 'not-proofreading' })
    }
    return { charter, edition }
  })

  /** the text of a charter as its keepers have it: what is in hand, or what is in force where nothing is */
  const holdText = Effect.fnUntraced(function* (as: Principal, charterId: string) {
    const charter = yield* access.hold(as, charterId)
    const id = charter.draftEditionId ?? charter.currentEditionId
    const edition = id === null ? null : yield* editionOf(as.tenantId, id, true)
    if (edition === null || !['proofreading', 'published'].includes(edition.state)) {
      return yield* new CharterRefused({ reason: 'not-proofreading' })
    }
    return { charter, edition }
  })

  /** whether a model may be asked anything for the library of this institution */
  const assisted = (tenantId: string) =>
    Effect.map(features.refusal(tenantId, LIBRARY), (refusal) => refusal === null)

  return {
    withDb,
    by,
    assisted,
    access,
    holdDraft,
    holdText,
    audit: yield* Audit,
    storage: yield* Storage,
    documents: yield* Documents,
    secrets: yield* Secrets,
    llm: yield* Llm,
  }
})

export type LibraryContext = Effect.Success<typeof libraryContext>

/** where the password of a file is kept, for as long as the file has to be opened */
export const passwordOf = (tenantId: string, editionId: string) => ({
  tenantId,
  ownerKind: 'charter-edition',
  ownerId: editionId,
  key: 'password',
})
