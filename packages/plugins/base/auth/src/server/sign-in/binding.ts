import { Effect } from 'effect'
import {
  AuthBindingRejected,
  type BindingRejection,
  type ConsumedFlow,
  type LoginSessionsShape,
  type ResolvedProvider,
} from '@qualy/auth-contract/login'
import { transaction } from '@qualy/plugin-database/server'
import { BindingWritten } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { db, lockTenant } from '../db.ts'
import { isDemoAccount } from '../demo-accounts.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { bindablePerson, consumedBindFlow, emailOf, servingDoor, subjectHeld } from './doors.ts'

// Binding a way in somebody proved to the person who set out to prove it.

export const makeBindSubject = (
  { audit, config }: SignInDeps,
  { bound }: SignInBasics,
): Pick<LoginSessionsShape, 'bindSubject'> => ({
  bindSubject: bound(
    Effect.fn('Auth.signIn.bindSubject')(function* (input: {
      provider: ResolvedProvider
      flow: ConsumedFlow
      subject: string
      displayLabel?: string
    }) {
      const { provider, flow } = input
      const refuse = (reason: BindingRejection) => new AuthBindingRejected({ reason })
      if (flow.purpose !== 'bind' || flow.userId === undefined || flow.sessionId === undefined) {
        return yield* refuse('not-a-bind')
      }
      const userId = flow.userId
      const sessionId = flow.sessionId
      return yield* transaction(
        Effect.gen(function* () {
          yield* lockTenant(provider.tenantId)
          // the person comes from a bind flow this entrance just took up,
          // never from anything that arrived with the callback
          const taken = yield* consumedBindFlow({
            tenantId: provider.tenantId,
            flowId: flow.flowId,
            providerId: provider.providerId,
            userId,
            sessionId,
          })
          if (!taken) return yield* refuse('not-a-bind')
          if (!(yield* servingDoor(provider.tenantId, provider.providerId))) {
            return yield* refuse('provider-unavailable')
          }
          const person = yield* bindablePerson(provider.tenantId, userId, provider.providerId)
          if (!person || !person.usable) return yield* refuse('user-unavailable')
          const email = yield* emailOf(provider.tenantId, userId)
          if (isDemoAccount(config.demoAccounts, provider.tenantSlug, email)) {
            return yield* refuse('demo-account')
          }
          if (!person.admits) return yield* refuse('audience-excluded')
          if (person.bound) return yield* refuse('already-bound')
          if (yield* subjectHeld(provider.tenantId, provider.providerId, input.subject)) {
            return yield* refuse('subject-taken')
          }
          const binding = yield* db.query((k) =>
            k
              .insertInto('UserAuthBinding')
              .values({
                tenantId: provider.tenantId,
                userId,
                authProviderId: provider.providerId,
                subject: input.subject,
                displayLabel: input.displayLabel?.slice(0, 255) ?? null,
                credentialHash: null,
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )
          yield* audit.record(BindingWritten, {
            tenantId: provider.tenantId,
            actor: yield* actorOf(provider.tenantId, {
              tenantId: provider.tenantId,
              userId,
              sessionId,
            }),
            target: { id: userId, label: person.displayName },
            ...(person.primaryOrgNodeId === null
              ? {}
              : { organizationId: person.primaryOrgNodeId }),
            details: {
              providerId: provider.providerId,
              bindingId: binding.id,
              replaced: false,
              endedSessions: 0,
            },
          })
          return { bindingId: binding.id }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  ),
})
