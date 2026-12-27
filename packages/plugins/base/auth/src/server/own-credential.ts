import { Effect } from 'effect'
import type { Audit } from '@qualy/audit-contract/effect'
import type { Principal } from '@qualy/rbac-contract'
import { BindingWritten } from '../actions.ts'
import { actorOf } from './audit-actor.ts'
import { db } from './db.ts'
import { retireChallenges } from './email-flows/challenges.ts'
import { credentialOf, endSessions, type Person } from './email-flows/people.ts'

/**
 * Writes a credential somebody chose for themselves: from their account page,
 * through a mailed link, or in place of one set for them for one sign-in. It
 * runs inside the caller's transaction, under the tenant's lock.
 */
export const makeWriteOwnCredential = (audit: Audit['Service']) =>
  Effect.fn('Auth.writeOwnCredential')(function* (
    tenantId: string,
    person: Person,
    door: { readonly id: string },
    credentialHash: string,
    /** the session that goes on; every other one ends */
    keep: string | undefined,
    actor: Principal,
  ) {
    const standing = yield* credentialOf(tenantId, person.id, door.id)
    const bindingId =
      standing === undefined
        ? (yield* db.query((k) =>
            k
              .insertInto('UserAuthBinding')
              .values({
                tenantId,
                userId: person.id,
                authProviderId: door.id,
                subject: null,
                credentialHash,
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )).id
        : (yield* db.query((k) =>
            k
              .updateTable('UserAuthBinding')
              // theirs from now on, whoever set the last one and for how long
              .set({ credentialHash, credentialTemporary: false })
              .where('tenantId', '=', tenantId)
              .where('id', '=', standing.id)
              .returning('id')
              .executeTakeFirstOrThrow(),
          )).id
    const endedSessions = yield* endSessions(tenantId, person.id, keep)
    // a move to another address asked for in a session that just ended
    // must not outlive it in somebody's inbox
    yield* retireChallenges(tenantId, person.id, ['change'])
    yield* audit.record(BindingWritten, {
      tenantId,
      actor: yield* actorOf(tenantId, actor),
      target: { id: person.id, label: person.displayName },
      ...(person.primaryOrgNodeId === null ? {} : { organizationId: person.primaryOrgNodeId }),
      details: {
        providerId: door.id,
        bindingId,
        replaced: standing !== undefined,
        endedSessions,
      },
    })
    return bindingId
  })
