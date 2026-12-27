import { Effect, Redacted } from 'effect'
import { sql } from 'kysely'
import type { Principal } from '@qualy/rbac-contract'
import { db } from '../db.ts'
import {
  ProviderConfigIncomplete,
  ProviderKindUnavailable,
  ProviderNotFound,
  ProviderTrialNotFound,
} from '../errors.ts'
import { findingRef } from '../flows.ts'
import type { KeptTrial } from '../sign-in/trying.ts'
import type { ProvidersAuthority } from './authority.ts'
import type { ProvidersDeps } from './deps.ts'
import { oneProvider } from './rows.ts'

// Trying a way in: who may, what has to be settled before anybody is sent
// away, and what came of it, which is read by the session that tried it.

/** how long what a trial found can be read */
const READABLE_MINUTES = 60

export const makeProviderTrying = (
  { withDb, drivers, readiness, secrets }: ProvidersDeps,
  { requireEither }: ProvidersAuthority,
) => ({
  /** the entrance is one that can be tried as it stands, by whoever arranges or configures it */
  triable: Effect.fn('Iam.providers.triable')(function* (as: Principal, providerId: string) {
    yield* requireEither(as)
    return yield* withDb(
      Effect.gen(function* () {
        const provider = yield* oneProvider(as.tenantId, providerId)
        if (!provider) return yield* new ProviderNotFound()
        if ((yield* drivers.forType(provider.type))?.driver.trial === undefined) {
          return yield* new ProviderKindUnavailable()
        }
        const { ready, missing } = yield* readiness(provider)
        if (!ready) return yield* new ProviderConfigIncomplete({ missing })
      }),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  }),

  /** what one trial found, for the session it was begun in */
  trial: Effect.fn('Iam.providers.trial')(function* (
    as: Principal & { readonly sessionId: string },
    providerId: string,
    trialId: string,
  ) {
    yield* requireEither(as)
    const row = yield* withDb(
      db.query((k) =>
        k
          .selectFrom('AuthFlow')
          .select(['consumedAt', 'payloadSealed'])
          .where('tenantId', '=', as.tenantId)
          .where('id', '=', trialId)
          .where('authProviderId', '=', providerId)
          .where('purpose', '=', 'trial')
          .where('userId', '=', as.userId)
          .where('sessionId', '=', as.sessionId)
          .where('consumedAt', '>', sql<Date>`now() - make_interval(mins => ${READABLE_MINUTES})`)
          .executeTakeFirst(),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    if (!row?.consumedAt || row.payloadSealed === null) return yield* new ProviderTrialNotFound()
    // until it is concluded the row holds what the trial set out with, which
    // is sealed as something else and does not open as this
    const found = yield* secrets
      .open(findingRef({ tenantId: as.tenantId, providerId, flowId: trialId }), row.payloadSealed)
      .pipe(Effect.catchTag('SecretUnreadable', () => Effect.fail(new ProviderTrialNotFound())))
    return {
      triedAt: new Date(row.consumedAt).toISOString(),
      ...(JSON.parse(Redacted.value(found)) as KeptTrial),
    }
  }),
})
