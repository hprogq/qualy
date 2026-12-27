import { Effect } from 'effect'
import { codeFrom } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Iam } from '../index.ts'
import { handlersOf } from './handler.ts'
import { toUserTypeDto } from './wire.ts'

// The kinds of people.

export const userTypeHandlers = handlersOf({
  createUserType: Effect.fn('iam.createUserType.handler')(function* ({ payload }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.manage')
    return {
      id: yield* iam.userTypes.create(
        principal.tenantId,
        {
          ...payload,
          code: payload.code ?? codeFrom(payload.name, 'user-type'),
        },
        principal,
      ),
    }
  }),

  listUserTypes: Effect.fn('iam.listUserTypes.handler')(function* () {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.read')
    const userTypes = yield* iam.userTypes.list(principal.tenantId)
    return {
      userTypes: userTypes.map(toUserTypeDto),
      capabilities: {
        canManage: yield* rbac.hasPermission(principal, 'auth.user-type.manage'),
      },
    }
  }),

  getUserTypeRules: Effect.fn('iam.getUserTypeRules.handler')(function* () {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.read')
    const { userTypes, orgTypes, ways, factsOf } = yield* iam.userTypes.rules(principal.tenantId)
    return {
      userTypes: userTypes.map((type) => ({ ...toUserTypeDto(type), ...factsOf(type.id) })),
      orgTypes,
      ways,
      capabilities: {
        canManage: yield* rbac.hasPermission(principal, 'auth.user-type.manage'),
        canArrangeWays: yield* rbac.hasPermission(principal, 'auth.provider.manage'),
      },
    }
  }),

  changeUserTypeRules: Effect.fn('iam.changeUserTypeRules.handler')(function* ({ payload }) {
    const iam = yield* Iam
    const principal = yield* CurrentUser
    yield* iam.userTypes.changeRules(principal.tenantId, payload, principal)
    return { ok: true as const }
  }),

  updateUserType: Effect.fn('iam.updateUserType.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.manage')
    const { version, ...fields } = payload
    return {
      version: yield* iam.userTypes.update(
        principal.tenantId,
        params.userTypeId,
        fields,
        version,
        principal,
      ),
    }
  }),

  setUserTypeStatus: Effect.fn('iam.setUserTypeStatus.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.manage')
    return {
      version: yield* iam.userTypes.setEnabled(
        principal.tenantId,
        params.userTypeId,
        payload.status === 'active',
        payload.version,
        principal,
      ),
    }
  }),

  deleteUserType: Effect.fn('iam.deleteUserType.handler')(function* ({ params, query }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.manage')
    yield* iam.userTypes.remove(
      principal.tenantId,
      params.userTypeId,
      Number(query.version),
      principal,
    )
    return { ok: true as const }
  }),
})
