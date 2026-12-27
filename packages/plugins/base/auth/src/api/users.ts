import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  changed,
  expectedVersion,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated, TooManyAttemptsResponse } from '@qualy/auth-contract/session'
import { ReauthenticationRequired } from '@qualy/auth-contract/sign-in-failure'
import { supportedLocales } from '@qualy/i18n-contract'
import { AccessDenied, LastAdministrator } from '@qualy/rbac-contract/effect'
import {
  AuthBindingAudienceExcluded,
  AuthBindingCredentialInvalid,
  AuthBindingNotFound,
  AuthBindingUnsupported,
  AuthBindingUserFieldMissing,
  DemoAccountLocked,
  EmailMissing,
  GrantIncompatible,
  MailNotSent,
  PlacementNotAllowed,
  ProviderNotFound,
  SecretChecks,
  SessionNotFound,
  SystemAccountProtected,
  UserConflict,
  UserEmailConflict,
  UserNotFound,
  UserPlacementNotFound,
  UserTypeDisabled,
  UserTypeNotFound,
  UserVersionConflict,
} from '../server/errors.ts'
import { loginMethodIcon } from './providers.ts'
import {
  emailInput,
  recordPeriod,
  resourceStatus,
  signInAttempt,
  signInSession,
  user,
} from './shared.ts'

// People: who they are, where they stand, and the ways in they have.

/**
 * One person, for whoever met their name somewhere else.
 *
 * Where they stand is spelled from the top of the tree, and the duties are
 * the ones they hold now. Permission codes are deliberately absent: a reader
 * asks "what is this person to the organization", and a list of codes answers
 * a question nobody had.
 */
const userDetail = Schema.Struct({
  user,
  /** the language this person explicitly chose; null until they choose one */
  preferredLocale: Schema.NullOr(Schema.Literals(supportedLocales)),
  /** the way down to where they stand, each rung with the kind of unit it is */
  orgPath: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      orgTypeName: Schema.String,
    }),
  ),
  /**
   * Where this person's kind may stand at all.
   *
   * Sent with the person rather than inferred on the screen: the rule has a
   * branch for a system identity that the type's own policy does not carry,
   * and a screen offering a unit the write will refuse turns a rule into an
   * error message after the press. The write still decides - this only says
   * which units are worth offering.
   */
  placement: Schema.Union([
    Schema.Struct({ mode: Schema.Literal('unrestricted') }),
    Schema.Struct({ mode: Schema.Literal('tenant-root') }),
    Schema.Struct({
      mode: Schema.Literal('allow-list'),
      orgTypeIds: Schema.Array(Schema.String),
    }),
  ]),
  roles: Schema.Array(
    Schema.Struct({
      grantId: Schema.String,
      roleId: Schema.String,
      roleName: Schema.String,
      kind: Schema.Literals(['tenant', 'org']),
      orgNodeName: Schema.NullOr(Schema.String),
      coverage: Schema.NullOr(Schema.Literals(['self', 'subtree'])),
      /** held over one object rather than in general */
      scoped: Schema.Boolean,
    }),
  ),
  // When they last came in, through whichever door. Whether they CAN come
  // in is a question per entrance, answered on the ways-in page; a count of
  // bindings cannot answer it, because some doors keep none.
  lastSignInAt: Schema.NullOr(Schema.String),
  /**
   * Whether this caller may also change the person's account - their ways
   * in, email, business number, type, status, placement - or delete them.
   * `user.manageable` covers the record; this also needs everything the
   * person holds to be authority the caller could grant them.
   */
  accountManageable: Schema.Boolean,
})

/**
 * One door, as it stands for one person.
 *
 * `resolution` says how the door finds them - by a field of their own, which
 * the screen reads off the person, or by an account they bound - and
 * `binding` what may be written for them: a credential an administrator
 * sets, an account only the person can bind, or nothing at all. Both are
 * the driver's own words, null when this assembly has no driver for the
 * door. The screen offers a control only where one can work.
 */
export const userEntrance = Schema.Struct({
  providerId: Schema.String,
  code: Schema.String,
  name: Schema.String,
  type: Schema.String,
  icon: loginMethodIcon,
  status: resourceStatus,
  /** whether this person's user type may come through it at all */
  admits: Schema.Boolean,
  resolution: Schema.NullOr(
    Schema.Union([
      Schema.Struct({
        mode: Schema.Literal('user-field'),
        field: Schema.Literals(['email', 'businessNo']),
      }),
      Schema.Struct({ mode: Schema.Literal('binding-subject') }),
    ]),
  ),
  binding: Schema.NullOr(
    Schema.Union([
      Schema.Struct({
        mode: Schema.Literal('managed'),
        secret: Schema.Struct({
          label: Schema.String,
          hint: Schema.NullOr(Schema.String),
          minLength: Schema.Number,
          maxLength: Schema.Number,
        }),
      }),
      Schema.Struct({ mode: Schema.Literal('self') }),
    ]),
  ),
  /**
   * When the person last came in through this door. Read from the sign-in
   * record rather than a binding, because a door that finds people by a
   * field of theirs keeps no binding to touch.
   */
  lastSignInAt: Schema.NullOr(Schema.String),
  /** the live binding, when there is one; never the credential */
  bound: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      /** the external account's durable id; null where the door keeps none */
      subject: Schema.NullOr(Schema.String),
      /** how the external account is called, for a reader */
      displayLabel: Schema.NullOr(Schema.String),
      boundAt: Schema.String,
      lastUsedAt: Schema.NullOr(Schema.String),
      hasCredential: Schema.Boolean,
    }),
  ),
})

export const userEndpoints = [
  // The nodes this caller may administer users at, and the types they may
  // hand out; one call, so the screen needs no permission but its own. The
  // nodes are the ones inside the caller's coverage rather than the anchors
  // their grants sit on: a subtree grant at a college means every department
  // under it is a place a user may stand.
  HttpApiEndpoint.get('getUserOptions', '/iam/user-options', {
    query: Schema.Struct({
      search: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
      limit: Schema.optional(Schema.String),
    }),
    success: Schema.Struct({
      // says when the tree was cut short instead of presenting a partial
      // list as the whole of it
      truncated: Schema.Boolean,
      nodes: Schema.Array(
        Schema.Struct({
          orgNodeId: Schema.String,
          name: Schema.String,
          sortOrder: Schema.optional(Schema.Number),
          /** null for a root, or for a node whose parent is out of reach */
          parentId: Schema.NullOr(Schema.String),
          depth: Schema.Number,
          orgTypeId: Schema.String,
          /** people standing at this node itself, not at its subtree */
          userCount: Schema.Number,
          manageable: Schema.Boolean,
        }),
      ),
      // the kinds of unit there are: a picker labels every node with its
      // kind and filters by it, which is how somebody finds "all the classes"
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      // each type carries the org types it admits, so the screen can pair a
      // person with a place without a second round trip
      userTypes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          code: Schema.String,
          name: Schema.String,
          placementPolicy: Schema.Union([
            Schema.Struct({ mode: Schema.Literal('unrestricted') }),
            Schema.Struct({
              mode: Schema.Literal('allow-list'),
              orgTypeIds: Schema.Array(Schema.String),
            }),
          ]),
        }),
      ),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // how many people stand right at each unit, by the unit's id; one with
  // nobody the caller may read is left out
  HttpApiEndpoint.get('getHeadcounts', '/iam/headcounts', {
    success: Schema.Struct({ units: Schema.Record(Schema.String, Schema.Number) }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listUsers', '/iam/users', {
    query: Schema.Struct({
      orgNodeId: uuidInput,
      // an enum says what it means; `subtree=false` never did
      scope: Schema.optional(Schema.Literals(['self', 'subtree'])),
      /** absent = both states; the deleted are never listed */
      status: Schema.optional(resourceStatus),
      search: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
      userTypeId: Schema.optional(uuidInput),
      ...pageQuery,
      // Without a page, the answer is read forwards by cursor; naming a
      // page switches it to a counted one, which is how the roster and
      // the people picker walk it - by page number, knowing how many.
      page: Schema.optional(Schema.String),
    }),
    success: Schema.Struct({
      items: Schema.Array(user),
      nextCursor: Schema.NullOr(Schema.String),
      /** present only when a page was asked for by number */
      total: Schema.NullOr(Schema.Number),
      page: Schema.NullOr(Schema.Number),
      pageSize: Schema.NullOr(Schema.Number),
    }),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // the whole of one person, which is also what a card opened on their name
  // shows: no separate endpoint, because there is no second kind of person
  HttpApiEndpoint.get('getUser', '/iam/users/:userId', {
    params: Schema.Struct({ userId: uuidInput }),
    success: userDetail,
    error: [UserNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createUser', '/iam/users', {
    payload: Schema.Struct({
      displayName: trimmedName(100),
      userTypeId: uuidInput,
      primaryOrgNodeId: uuidInput,
      businessNo: Schema.optional(trimmedName(64)),
      email: Schema.optional(emailInput),
    }),
    success: Schema.Struct({ id: Schema.String }),
    error: [
      UserConflict,
      UserEmailConflict,
      UserTypeNotFound,
      UserTypeDisabled,
      UserPlacementNotFound,
      PlacementNotAllowed,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('updateUser', '/iam/users/:userId', {
    params: Schema.Struct({ userId: uuidInput }),
    payload: changed(
      {
        version: expectedVersion,
        displayName: Schema.optional(trimmedName(100)),
        userTypeId: Schema.optional(uuidInput),
        // null takes the number away, as it does the address
        businessNo: Schema.optional(Schema.NullOr(trimmedName(64))),
        // null takes the address away
        email: Schema.optional(Schema.NullOr(emailInput)),
      },
      ['displayName', 'userTypeId', 'businessNo', 'email'],
    ),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [
      UserConflict,
      UserEmailConflict,
      UserVersionConflict,
      UserTypeNotFound,
      UserTypeDisabled,
      SystemAccountProtected,
      UserPlacementNotFound,
      PlacementNotAllowed,
      GrantIncompatible,
      LastAdministrator,
      AccessDenied,
      DemoAccountLocked,
      ReauthenticationRequired,
    ],
  }).middleware(Authenticated),
  // where someone stands, replaced rather than acted on
  HttpApiEndpoint.put('setUserPlacement', '/iam/users/:userId/placement', {
    params: Schema.Struct({ userId: uuidInput }),
    payload: Schema.Struct({ primaryOrgNodeId: uuidInput, version: expectedVersion }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [
      UserVersionConflict,
      UserTypeNotFound,
      SystemAccountProtected,
      UserPlacementNotFound,
      PlacementNotAllowed,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  // in service or out of it, replaced as a resource
  HttpApiEndpoint.put('setUserStatus', '/iam/users/:userId/status', {
    params: Schema.Struct({ userId: uuidInput }),
    payload: Schema.Struct({ status: resourceStatus, version: expectedVersion }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [UserVersionConflict, SystemAccountProtected, LastAdministrator, AccessDenied],
  }).middleware(Authenticated),
  // Deletion is final: the row stays as a tombstone history names by id,
  // and the person is gone from every other read. Its own permission,
  // apart from administering them.
  HttpApiEndpoint.delete('deleteUser', '/iam/users/:userId', {
    params: Schema.Struct({ userId: uuidInput }),
    query: Schema.Struct({ version: Schema.String }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [UserVersionConflict, SystemAccountProtected, LastAdministrator, AccessDenied],
  }).middleware(Authenticated),
  // A link to the person's address on file, at an administrator's asking:
  // following it proves the address theirs, exactly as when they ask for
  // it themselves, and out of the same hourly allowance. Nobody but the
  // person following the link can mark an address proven.
  HttpApiEndpoint.post('createUserEmailVerification', '/iam/users/:userId/email-verifications', {
    params: Schema.Struct({ userId: uuidInput }),
    // false when the address is proven already and nothing was sent
    success: Schema.Struct({ sent: Schema.Boolean }),
    error: [AccessDenied, EmailMissing, MailNotSent, TooManyAttemptsResponse],
  }).middleware(Authenticated),
  // One person's sessions and sign-ins, for whoever administers their
  // account: the same records the person reads of themselves, and a way to
  // end the sessions. IP addresses and devices are security data rather than
  // directory data, so reading them takes the account's authority too; an id
  // the caller may not act on answers exactly as one that names nobody.
  HttpApiEndpoint.get('listUserSessions', '/iam/users/:userId/sessions', {
    params: Schema.Struct({ userId: uuidInput }),
    query: Schema.Struct({ ...pageQuery }),
    success: pageOf(signInSession),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // one of theirs; never the one the caller is using, which is ended by signing out
  HttpApiEndpoint.delete('deleteUserSession', '/iam/users/:userId/sessions/:sessionId', {
    params: Schema.Struct({ userId: uuidInput, sessionId: uuidInput }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [SessionNotFound, AccessDenied],
  }).middleware(Authenticated),
  // every one of theirs, but the caller's own in hand
  HttpApiEndpoint.delete('deleteUserSessions', '/iam/users/:userId/sessions', {
    params: Schema.Struct({ userId: uuidInput }),
    success: Schema.Struct({ ended: Schema.Number }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // every attempt to come in as them, newest first, as they read it themselves
  HttpApiEndpoint.get('listUserSignIns', '/iam/users/:userId/sign-ins', {
    params: Schema.Struct({ userId: uuidInput }),
    query: Schema.Struct({
      outcome: Schema.optional(Schema.Literals(['success', 'failure'])),
      ...recordPeriod,
      ...numberedPageQuery,
    }),
    success: numberedPageOf(signInAttempt),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // Every entrance in the tenant as it stands for one person: whether it
  // admits them, what is bound, and whether anything can be. A page of its
  // own question rather than more of getUser, which every banner reads.
  HttpApiEndpoint.get('listUserEntrances', '/iam/users/:userId/entrances', {
    params: Schema.Struct({ userId: uuidInput }),
    success: Schema.Struct({
      entrances: Schema.Array(userEntrance),
      /** read and manage are separate grants; a reader gets no controls */
      manageable: Schema.Boolean,
    }),
    error: [UserNotFound, AccessDenied],
  }).middleware(Authenticated),
  // The binding of one person to one door is a resource of its own: putting
  // it sets or replaces the credential, deleting it withdraws the binding.
  // What the secret is stays the driver's business - it arrives as typed and
  // is handed straight to the driver that declared it manages one.
  HttpApiEndpoint.put('putUserAuthBinding', '/iam/users/:userId/auth-bindings/:providerId', {
    params: Schema.Struct({ userId: uuidInput, providerId: uuidInput }),
    payload: Schema.Struct({
      secret: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
    }),
    success: Schema.Struct({ id: Schema.String }),
    error: [
      ProviderNotFound,
      SystemAccountProtected,
      AuthBindingUnsupported,
      AuthBindingUserFieldMissing,
      AuthBindingAudienceExcluded,
      AuthBindingCredentialInvalid,
      AccessDenied,
      DemoAccountLocked,
      ReauthenticationRequired,
    ],
  }).middleware(Authenticated),
  // what a secret being typed for the person would be held to, before it is put
  HttpApiEndpoint.post(
    'createUserAuthBindingAssessment',
    '/iam/users/:userId/auth-bindings/:providerId/assessments',
    {
      params: Schema.Struct({ userId: uuidInput, providerId: uuidInput }),
      payload: Schema.Struct({
        secret: Schema.String.check(Schema.isMaxLength(1024)),
      }),
      success: Schema.Struct({ checks: SecretChecks }),
      error: [
        ProviderNotFound,
        SystemAccountProtected,
        AuthBindingUnsupported,
        AccessDenied,
        DemoAccountLocked,
        TooManyAttemptsResponse,
      ],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.delete('deleteUserAuthBinding', '/iam/users/:userId/auth-bindings/:providerId', {
    params: Schema.Struct({ userId: uuidInput, providerId: uuidInput }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [SystemAccountProtected, AuthBindingNotFound, AccessDenied, DemoAccountLocked],
  }).middleware(Authenticated),
] as const
