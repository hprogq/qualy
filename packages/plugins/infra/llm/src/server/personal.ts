import { Clock, Context, Effect, Layer } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { PeopleReading } from '@qualy/auth-contract/people'
import { withDatabase, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { AllowanceReset } from '../actions.ts'
import { MANAGE } from '../permissions.ts'
import { FeatureCatalog, serviceIn } from '../plugin.ts'
import { LlmPersonNotFound } from '../tenant-errors.ts'
import { shareOf } from './calls.ts'
import { load } from './conditions.ts'
import { LlmConfig } from './config.ts'
import { lockTenantSpending, putReset } from './db.ts'

// How much of what one person may spend is gone: for themselves, and for
// whoever administers AI here, who can let it begin anew. A share and never an
// amount, like the institution's own; what they asked is told to nobody.

const make = Effect.gen(function* () {
  const settings = yield* LlmConfig
  const people = yield* PeopleReading
  const audit = yield* Audit
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const root = serviceIn(yield* FeatureCatalog)

  const share = (tenantId: string, userId: string) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      withDb(shareOf(settings, { tenantId, userId }, now)),
    ).pipe(Effect.orDie)

  /**
   * Whether there is anything here for them to use up: AI is on, and a role of
   * theirs lets them. That they have yet to read its first tips, or its terms
   * again, takes nothing of what they used away.
   */
  const has = Effect.fnUntraced(function* (who: Principal) {
    if (!root || !(yield* rbac.hasPermission(who, root.permission))) return false
    return (yield* withDb(load(who.tenantId, root.code)).pipe(Effect.orDie))?.enabled === true
  })

  /** somebody this administrator may read at all */
  const person = Effect.fnUntraced(function* (as: Principal, userId: string) {
    yield* rbac.require(as, MANAGE)
    const found = yield* people.read(as, userId)
    return found ?? (yield* new LlmPersonNotFound())
  })

  return {
    /** null for whoever has nothing here to use up */
    own: Effect.fn('Llm.personal.own')(function* (as: Principal) {
      return (yield* has(as)) ? yield* share(as.tenantId, as.userId) : null
    }),
    of: Effect.fn('Llm.personal.of')(function* (as: Principal, userId: string) {
      const { id } = yield* person(as, userId)
      const they: Principal = { tenantId: as.tenantId, userId: id, sessionId: '' }
      return (yield* has(they)) ? yield* share(as.tenantId, id) : null
    }),
    reset: Effect.fn('Llm.personal.reset')(function* (as: Principal, userId: string) {
      const { id, name } = yield* person(as, userId)
      const now = yield* Clock.currentTimeMillis
      yield* withDb(
        transaction(
          Effect.gen(function* () {
            // a call is let through under the same lock: it counts before this or after it
            yield* lockTenantSpending(as.tenantId)
            const before = yield* shareOf(settings, { tenantId: as.tenantId, userId: id }, now)
            yield* putReset({ tenantId: as.tenantId, userId: id, at: new Date(now) })
            yield* audit.record(AllowanceReset, {
              tenantId: as.tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id, label: name },
              details: { used: before.used },
            })
          }),
        ),
      ).pipe(Effect.orDie)
    }),
  }
})

export class PersonalAllowances extends Context.Service<
  PersonalAllowances,
  Effect.Success<typeof make>
>()('@qualy/plugin-llm/PersonalAllowances') {}
export const personalLayer = Layer.effect(PersonalAllowances, make)
