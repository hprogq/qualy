import { Effect } from 'effect'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Rbac } from '@qualy/rbac-contract/effect'
import { renderTexts } from '@qualy/text'
import { Iam } from '../index.ts'
import { SignIn } from '../sign-in.ts'
import { handlersOf } from './handler.ts'

// The ways into a tenant, administered.

export const providerHandlers = handlersOf({
  listAuthProviders: Effect.fn('iam.listAuthProviders.handler')(function* () {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.read')
    return {
      providers: renderTexts(yield* iam.providers.list(principal.tenantId), {
        locale: yield* requestLocale,
      }),
      capabilities: {
        canManage: yield* rbac.hasPermission(principal, 'auth.provider.manage'),
        canManageTrust: yield* rbac.hasPermission(principal, 'auth.provider.trust.manage'),
      },
    }
  }),

  getAuthProviderActivity: Effect.fn('iam.getAuthProviderActivity.handler')(function* ({ query }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.read')
    return yield* iam.providers.activity(principal.tenantId, query.zone)
  }),

  listAuthProviderKinds: Effect.fn('iam.listAuthProviderKinds.handler')(function* () {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.read')
    return { kinds: renderTexts(yield* iam.providers.kinds, { locale: yield* requestLocale }) }
  }),

  createAuthProvider: Effect.fn('iam.createAuthProvider.handler')(function* ({ payload }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.trust.manage')
    return {
      id: yield* iam.providers.create(
        principal.tenantId,
        { type: payload.type, code: payload.code, name: payload.name },
        principal,
      ),
    }
  }),

  getAuthProvider: Effect.fn('iam.getAuthProvider.handler')(function* ({ params }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.read')
    return renderTexts(yield* iam.providers.detail(principal.tenantId, params.providerId), {
      locale: yield* requestLocale,
    })
  }),

  tryAuthProvider: Effect.fn('iam.tryAuthProvider.handler')(function* ({ params }) {
    const iam = yield* Iam
    const { sessions } = yield* SignIn
    const principal = yield* CurrentUser
    yield* iam.providers.triable(principal, params.providerId)
    return {
      href: yield* sessions.prepareTrial({
        tenantId: principal.tenantId,
        userId: principal.userId,
        sessionId: principal.sessionId,
        providerId: params.providerId,
      }),
    }
  }),

  getAuthProviderTrial: Effect.fn('iam.getAuthProviderTrial.handler')(function* ({ params }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    return yield* iam.providers.trial(principal, params.providerId, params.trialId)
  }),

  deleteAuthProvider: Effect.fn('iam.deleteAuthProvider.handler')(function* ({ params, query }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.manage')
    yield* iam.providers.remove(
      principal.tenantId,
      params.providerId,
      Number(query.version),
      principal,
    )
    return { ok: true as const }
  }),

  deleteAuthProviderSecret: Effect.fn('iam.deleteAuthProviderSecret.handler')(function* ({
    params,
    query,
  }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.trust.manage')
    return {
      version: yield* iam.providers.clearSecret(
        principal.tenantId,
        params.providerId,
        params.key,
        Number(query.version),
        principal,
      ),
    }
  }),

  updateAuthProvider: Effect.fn('iam.updateAuthProvider.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    // a name and a setting are two permissions; which this save needs is
    // decided under the lock, from what it touches
    yield* iam.providers.requireEither(principal)
    return {
      version: yield* iam.providers.update(
        principal.tenantId,
        params.providerId,
        { expectedVersion: payload.version, name: payload.name, values: payload.values },
        principal,
      ),
    }
  }),

  setAuthProviderStatus: Effect.fn('iam.setAuthProviderStatus.handler')(function* ({
    params,
    payload,
  }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.manage')
    return {
      version: yield* iam.providers.setStatus(
        principal.tenantId,
        params.providerId,
        payload.status,
        payload.version,
        principal,
      ),
    }
  }),

  setAuthProviderOrder: Effect.fn('iam.setAuthProviderOrder.handler')(function* ({ payload }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.manage')
    yield* iam.providers.reorder(principal.tenantId, payload, principal)
    return { ok: true as const }
  }),

  setRecommendedAuthProvider: Effect.fn('iam.setRecommendedAuthProvider.handler')(function* ({
    payload,
  }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.manage')
    yield* iam.providers.recommend(principal.tenantId, payload.providerId, principal)
    return { ok: true as const }
  }),

  setAuthProviderAudience: Effect.fn('iam.setAuthProviderAudience.handler')(function* ({
    params,
    payload,
  }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.provider.manage')
    return {
      version: yield* iam.providers.setAudience(
        principal.tenantId,
        params.providerId,
        payload.audience,
        payload.version,
        principal,
      ),
    }
  }),
})
