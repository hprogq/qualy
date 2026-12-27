import { Effect } from 'effect'
import type { LoginSessionsShape } from '@qualy/auth-contract/login'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { bindingBySubject, bindingForUser, providerByCode, userByField } from './doors.ts'

// Finding an entrance, and whoever is known behind it.

type Finding = Pick<
  LoginSessionsShape,
  'resolveProvider' | 'findUserByField' | 'findBindingForUser' | 'findBindingBySubject'
>

export const makeFinding = (
  { drivers, flows, readiness }: SignInDeps,
  { bound, defaultTenant, resolved }: SignInBasics,
): Finding => ({
  resolveProvider: bound(
    Effect.fn('Auth.signIn.resolveProvider')(function* (input: {
      providerCode: string
      expectedType: string
      returning?: string
    }) {
      const tenant = yield* defaultTenant()
      if (!tenant) return undefined
      // a driver nobody loaded proves nothing, so its rows are not routes
      if (!(yield* drivers.forType(input.expectedType))) return undefined
      const provider = yield* providerByCode(
        tenant.id,
        input.providerCode,
        input.expectedType,
      ).pipe(Effect.orDie)
      if (!provider || !(yield* readiness(provider)).ready) return undefined
      const serves =
        provider.enabled ||
        (input.returning !== undefined &&
          (yield* flows
            .trialIsOut({
              tenantId: tenant.id,
              providerId: provider.id,
              state: input.returning,
            })
            .pipe(Effect.orDie)))
      return serves ? resolved(tenant, provider) : undefined
    }),
  ),

  findUserByField: bound(
    Effect.fn('Auth.signIn.findUserByField')(function* (input: {
      tenantId: string
      providerId: string
      field: 'email' | 'businessNo'
      value: string
    }) {
      const row = yield* userByField(
        input.tenantId,
        input.providerId,
        input.field,
        input.value,
      ).pipe(Effect.orDie)
      return row === undefined ? undefined : { userId: row.userId }
    }),
  ),

  findBindingForUser: bound(
    Effect.fn('Auth.signIn.findBindingForUser')(function* (input: {
      tenantId: string
      providerId: string
      userId: string
    }) {
      return yield* bindingForUser(input.tenantId, input.providerId, input.userId).pipe(
        Effect.orDie,
      )
    }),
  ),

  findBindingBySubject: bound(
    Effect.fn('Auth.signIn.findBindingBySubject')(function* (input: {
      tenantId: string
      providerId: string
      subject: string
    }) {
      return yield* bindingBySubject(input.tenantId, input.providerId, input.subject).pipe(
        Effect.orDie,
      )
    }),
  ),
})
