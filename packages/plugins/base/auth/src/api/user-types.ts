import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { boundedText, changed, kebabCode, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  ProviderNotFound,
  RecoveryChannelRequired,
  UserTypeConflict,
  UserTypeInUse,
  UserTypeIsSystem,
  UserTypeLastForRole,
  UserTypeNeedsOrgType,
  UserTypeNotFound,
  UserTypeOrgTypeNotFound,
  UserTypePlacementInUse,
  UserTypeReferenced,
  UserTypeVersionConflict,
} from '../server/errors.ts'
import { loginMethodIcon } from './providers.ts'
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
  createdAt: Schema.String,
  // Where this kind of person may stand. A user type confers no authority
  // (that is what roles are for), so this is the whole of what it decides.
  placementPolicy: placementPolicyView,
})

/**
 * A kind of person with what is known of the people of it: at which kinds of
 * unit they stand, how their accounts stand, and how many of them have what a
 * way in could tell them apart by.
 */
const userTypeWithPeople = Schema.Struct({
  ...userType.fields,
  standing: Schema.Array(Schema.Struct({ orgTypeId: Schema.String, people: Schema.Number })),
  states: Schema.Struct({
    active: Schema.Number,
    never: Schema.Number,
    shut: Schema.Number,
    disabled: Schema.Number,
  }),
  withEmail: Schema.Number,
  withNumber: Schema.Number,
})

/** a door that lets people in now, whom it takes, and what it tells them apart by */
const wayIn = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  icon: loginMethodIcon,
  by: Schema.Literals(['email', 'businessNo', 'binding']),
  /** whether it takes every kind of person, those yet to be made included */
  everybody: Schema.Boolean,
  userTypeIds: Schema.Array(Schema.String),
  /** of each kind: how many bound an account of theirs to it, how many are signed in through it */
  people: Schema.Array(
    Schema.Struct({
      userTypeId: Schema.String,
      bound: Schema.Number,
      signedIn: Schema.Number,
    }),
  ),
})

const pairsOf = <A extends string, B extends string>(one: A, other: B) =>
  Schema.Array(
    Schema.Struct({ [one]: uuidInput, [other]: uuidInput } as Record<A | B, typeof uuidInput>),
  ).check(Schema.isMaxLength(500))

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
      /** the doors that take it in from the start, beside those that take everybody */
      providerIds: Schema.optional(Schema.Array(uuidInput).check(Schema.isMaxLength(50))),
    }),
    success: Schema.Struct({ id: Schema.String }),
    error: [
      UserTypeConflict,
      UserTypeOrgTypeNotFound,
      ProviderNotFound,
      RecoveryChannelRequired,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  // The rules of every kind of person at once: where they may stand and how
  // they may sign in, beside the figures each rule speaks to.
  HttpApiEndpoint.get('getUserTypeRules', '/iam/user-type-rules', {
    success: Schema.Struct({
      userTypes: Schema.Array(userTypeWithPeople),
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      ways: Schema.Array(wayIn),
      capabilities: Schema.Struct({
        canManage: Schema.Boolean,
        /** whom a door takes is the door's, and takes the say over doors */
        canArrangeWays: Schema.Boolean,
      }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // Several of those rules changed in one saving, or none of them: each a
  // pair that from now on holds, or no longer does.
  HttpApiEndpoint.patch('changeUserTypeRules', '/iam/user-type-rules', {
    payload: Schema.Struct({
      units: Schema.Struct({
        allow: pairsOf('userTypeId', 'orgTypeId'),
        forbid: pairsOf('userTypeId', 'orgTypeId'),
        /** kinds that may stand at whatever kind of unit there is, or no longer may */
        everywhere: Schema.Array(
          Schema.Struct({ userTypeId: uuidInput, on: Schema.Boolean }),
        ).check(Schema.isMaxLength(50)),
      }),
      ways: Schema.Struct({
        allow: pairsOf('userTypeId', 'providerId'),
        forbid: pairsOf('userTypeId', 'providerId'),
      }),
    }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [
      UserTypeNotFound,
      UserTypeIsSystem,
      UserTypeOrgTypeNotFound,
      UserTypeNeedsOrgType,
      UserTypePlacementInUse,
      UserTypeConflict,
      ProviderNotFound,
      RecoveryChannelRequired,
      AccessDenied,
    ],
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
] as const
