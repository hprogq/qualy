import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  boundedText,
  changed,
  expectedVersion,
  kebabCode,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  UserTypeConflict,
  UserTypeInUse,
  UserTypeIsSystem,
  UserTypeLastForRole,
  UserTypeNotFound,
  UserTypeOrgTypeNotFound,
  UserTypePlacementInUse,
  UserTypeReferenced,
  UserTypeVersionConflict,
} from '../server/errors.ts'
import { resourceStatus, sortOrder, versioned } from './shared.ts'

// The kinds of people, and where each may stand.

/**
 * What a reader is told, which for a system identity is not what the row stores.
 *
 * `tenant-root` is readable and not writable: it is the rule enforced for a
 * system type, which ignores the stored mode entirely, and it is a platform
 * fact rather than a configuration.
 */
const placementPolicyView = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    orgTypeIds: Schema.Array(Schema.String),
  }),
  Schema.Struct({ mode: Schema.Literal('tenant-root') }),
])

const userType = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  status: resourceStatus,
  // a system type is provisioned by the platform and never handed out
  isSystem: Schema.Boolean,
  sortOrder: Schema.Number,
  version: Schema.Number,
  userCount: Schema.Number,
  // Where this kind of person may stand. A user type confers no authority
  // (that is what roles are for), so this is the whole of what it decides.
  placementPolicy: placementPolicyView,
})

/**
 * Where a kind of person may stand.
 *
 * The mode is stated rather than inferred from an empty list: reading "no
 * rows" as "anywhere" makes unchecking the last box widen the rule instead of
 * narrowing it.
 */
const placementPolicy = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    orgTypeIds: Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(50)),
  }),
])

export const userTypeEndpoints = [
  HttpApiEndpoint.get('listUserTypes', '/iam/user-types', {
    success: Schema.Struct({
      userTypes: Schema.Array(userType),
      // read and manage are separate grants, so a read-only administrator
      // gets a screen without buttons rather than buttons that answer 403
      capabilities: Schema.Struct({ canManage: Schema.Boolean }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createUserType', '/iam/user-types', {
    payload: Schema.Struct({
      // optional: the code is a stable machine key, and asking a person to
      // invent one produced screens where the required field nobody
      // understood sat above the two that mattered. Absent means "derive
      // one", and it stays accepted so an import can carry its own.
      code: Schema.optional(kebabCode),
      name: trimmedName(100),
      description: Schema.optional(boundedText(500)),
      sortOrder: Schema.optional(sortOrder),
      // required: a type created without one constrains nothing, and "not
      // configured yet" is indistinguishable from "deliberately open"
      placementPolicy,
    }),
    success: Schema.Struct({ id: Schema.String }),
    error: [UserTypeConflict, UserTypeOrgTypeNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getUserTypeOptions', '/iam/user-type-options', {
    success: Schema.Struct({
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getUserType', '/iam/user-types/:userTypeId', {
    params: Schema.Struct({ userTypeId: uuidInput }),
    success: Schema.Struct({ userType }),
    error: [UserTypeNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('updateUserType', '/iam/user-types/:userTypeId', {
    params: Schema.Struct({ userTypeId: uuidInput }),
    payload: changed(
      {
        ...versioned,
        name: Schema.optional(trimmedName(100)),
        description: Schema.optional(Schema.NullOr(boundedText(500))),
        sortOrder: Schema.optional(sortOrder),
      },
      ['name', 'description', 'sortOrder'],
    ),
    success: Schema.Struct({ version: Schema.Number }),
    error: [UserTypeNotFound, UserTypeVersionConflict, UserTypeConflict, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('setUserTypeStatus', '/iam/user-types/:userTypeId/status', {
    params: Schema.Struct({ userTypeId: uuidInput }),
    payload: Schema.Struct({ ...versioned, status: Schema.Literals(['active', 'disabled']) }),
    success: Schema.Struct({ version: Schema.Number }),
    error: [
      UserTypeNotFound,
      UserTypeVersionConflict,
      UserTypeInUse,
      UserTypeConflict,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('deleteUserType', '/iam/user-types/:userTypeId', {
    params: Schema.Struct({ userTypeId: uuidInput }),
    query: Schema.Struct({ version: Schema.String }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [
      UserTypeNotFound,
      UserTypeVersionConflict,
      UserTypeIsSystem,
      UserTypeInUse,
      UserTypeLastForRole,
      UserTypeReferenced,
      UserTypeConflict,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getPlacementPolicy', '/iam/user-types/:userTypeId/placement-policy', {
    params: Schema.Struct({ userTypeId: uuidInput }),
    success: Schema.Struct({
      // nested as the contract declares it, and 'tenant-root' is readable
      // and not writable: it is the rule the database enforces for a system
      // identity, which ignores the stored mode entirely
      policy: placementPolicyView,
      version: Schema.Number,
    }),
    error: [UserTypeNotFound, AccessDenied],
  }).middleware(Authenticated),
  // replaced whole, and the mode is stated rather than inferred: an empty
  // allow-list means "nowhere", not "anywhere"
  HttpApiEndpoint.put('setPlacementPolicy', '/iam/user-types/:userTypeId/placement-policy', {
    params: Schema.Struct({ userTypeId: uuidInput }),
    // the same constrained union createUserType takes: an empty allow-list
    // commits a type nobody may stand anywhere with, which the contract
    // refuses and this accepted
    payload: Schema.Struct({ version: expectedVersion, policy: placementPolicy }),
    success: Schema.Struct({ version: Schema.Number }),
    error: [
      UserTypeNotFound,
      UserTypeIsSystem,
      UserTypeVersionConflict,
      UserTypeOrgTypeNotFound,
      UserTypePlacementInUse,
      UserTypeConflict,
      AccessDenied,
    ],
  }).middleware(Authenticated),
] as const
