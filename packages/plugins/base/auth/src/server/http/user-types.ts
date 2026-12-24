import { Effect } from 'effect'
import { codeFrom } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Iam } from '../index.ts'
import { handlersOf } from './handler.ts'
import { placementModeOf, toUserTypeDto } from './wire.ts'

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

  getUserTypeOptions: Effect.fn('iam.getUserTypeOptions.handler')(function* () {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.read')
    return { orgTypes: yield* iam.userTypes.orgTypeOptions(principal.tenantId) }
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

  getUserType: Effect.fn('iam.getUserType.handler')(function* ({ params }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.read')
    return {
      userType: toUserTypeDto(yield* iam.userTypes.get(principal.tenantId, params.userTypeId)),
    }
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

  getPlacementPolicy: Effect.fn('iam.getPlacementPolicy.handler')(function* ({ params }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.read')
    const type = yield* iam.userTypes.get(principal.tenantId, params.userTypeId)
    const mode = placementModeOf(type)
    return {
      policy: mode === 'allow-list' ? { mode, orgTypeIds: type.allowedOrgTypes } : { mode },
      version: type.version,
    }
  }),

  setPlacementPolicy: Effect.fn('iam.setPlacementPolicy.handler')(function* ({ params, payload }) {
    const iam = yield* Iam
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'auth.user-type.manage')
    return {
      version: yield* iam.userTypes.setPlacementPolicy(
        principal.tenantId,
        params.userTypeId,
        payload.policy.mode === 'allow-list'
          ? { mode: 'allow-list', orgTypeIds: payload.policy.orgTypeIds }
          : { mode: 'unrestricted', orgTypeIds: [] },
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
