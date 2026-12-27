import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { EMAIL_MAX_LENGTH } from '@qualy/auth-contract/email'
import { Authenticated, TooManyAttemptsResponse } from '@qualy/auth-contract/session'
import { ReauthenticationRequired } from '@qualy/auth-contract/sign-in-failure'
import { supportedLocales } from '@qualy/i18n-contract'
import {
  AuthBindingCredentialInvalid,
  AuthBindingNotFound,
  AuthBindingUnsupported,
  AuthLastWayIn,
  DemoAccountLocked,
  EmailMissing,
  EmailUnverified,
  MailNotSent,
  PasswordIncorrect,
  PasswordUnavailable,
  ReauthenticationCodeInvalid,
  ReauthenticationMethodUnavailable,
  SecretChecks,
  SessionNotFound,
  SystemAccountProtected,
  UserEmailConflict,
  UserNotFound,
} from '../server/errors.ts'
import { recordPeriod, signInAttempt, signInSession } from './shared.ts'
import { userEntrance } from './users.ts'

/**
 * The signed-in person's own account.
 *
 * Its own group because it answers a different question from the directory
 * beside it: not "who is this person", asked with authority over them, but
 * "who am I", which being signed in is the whole of the authority for. There
 * is no user id anywhere in it - the session says who.
 */
const selfEntrance = Schema.Struct({
  providerId: Schema.String,
  code: Schema.String,
  name: Schema.String,
  type: Schema.String,
  icon: userEntrance.fields.icon,
  resolution: userEntrance.fields.resolution,
  binding: userEntrance.fields.binding,
  lastSignInAt: userEntrance.fields.lastSignInAt,
  bound: userEntrance.fields.bound,
  /** the session this was asked from signed in through the account bound here */
  thisSession: Schema.Boolean,
  /** where to begin binding an account here; null where nothing is to be bound */
  bindHref: Schema.NullOr(Schema.String),
  /** an account they bound themselves, and not the last way they have in */
  unbindable: Schema.Boolean,
})

/** one thing done to the reader's account, in the words given for them */
const selfAccountChange = Schema.Struct({
  id: Schema.String,
  occurredAt: Schema.String,
  name: Schema.String,
  /** the reader themselves, or somebody else */
  actor: Schema.Literals(['self', 'other']),
})

export const selfApiGroup = HttpApiGroup.make('self')
  .add(
    HttpApiEndpoint.get('getSelf', '/iam/self', {
      success: Schema.Struct({
        id: Schema.String,
        displayName: Schema.String,
        businessNo: Schema.NullOr(Schema.String),
        email: Schema.NullOr(Schema.String),
        emailVerified: Schema.Boolean,
        userType: Schema.Struct({ id: Schema.String, name: Schema.String }),
        unit: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
        /** the units above theirs and theirs, root first, each with the kind of unit it is */
        unitLineage: Schema.Array(
          Schema.Struct({ id: Schema.String, name: Schema.String, typeName: Schema.String }),
        ),
        /** a password they hold, one they could set, or no password way in for them */
        passwordStatus: Schema.Literals(['set', 'unset', 'unavailable']),
        /** the account preference, not necessarily this device's language */
        preferredLocale: Schema.NullOr(Schema.Literals(supportedLocales)),
      }),
      error: [UserNotFound],
    }).middleware(Authenticated),
  )
  .add(
    // the doors in service that let them through; a door that would not is
    // not a way in and is not listed
    HttpApiEndpoint.get('listSelfEntrances', '/iam/self/entrances', {
      success: Schema.Struct({ entrances: Schema.Array(selfEntrance) }),
      error: [UserNotFound],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.delete('deleteSelfAuthBinding', '/iam/self/auth-bindings/:providerId', {
      params: Schema.Struct({ providerId: uuidInput }),
      // whether the session this came from was one of those ended with it
      success: Schema.Struct({ signedOut: Schema.Boolean }),
      error: [
        UserNotFound,
        AuthBindingNotFound,
        AuthBindingUnsupported,
        AuthLastWayIn,
        DemoAccountLocked,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // a link to the address on file, which following proves it theirs
    HttpApiEndpoint.post('createSelfEmailVerification', '/iam/self/email-verifications', {
      // false when the address is proven already and nothing was sent
      success: Schema.Struct({ sent: Schema.Boolean }),
      error: [UserNotFound, EmailMissing, MailNotSent, TooManyAttemptsResponse],
    }).middleware(Authenticated),
  )
  .add(
    // a link to the new address; the old one stays until it is followed
    HttpApiEndpoint.post('createSelfEmailChange', '/iam/self/email-changes', {
      payload: Schema.Struct({
        newEmail: Schema.String.check(Schema.isMinLength(3), Schema.isMaxLength(EMAIL_MAX_LENGTH)),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        UserNotFound,
        UserEmailConflict,
        SystemAccountProtected,
        MailNotSent,
        TooManyAttemptsResponse,
        DemoAccountLocked,
        ReauthenticationRequired,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // what a new password of the reader's own is held to, while it is typed
    HttpApiEndpoint.post('createSelfPasswordAssessment', '/iam/self/password-assessments', {
      payload: Schema.Struct({
        password: Schema.String.check(Schema.isMaxLength(1024)),
      }),
      success: Schema.Struct({ checks: SecretChecks }),
      error: [UserNotFound, PasswordUnavailable, TooManyAttemptsResponse],
    }).middleware(Authenticated),
  )
  .add(
    // the current password is asked for whenever there is one; somebody
    // without one sets it only on a proven address
    HttpApiEndpoint.put('putSelfPassword', '/iam/self/password', {
      payload: Schema.Struct({
        currentPassword: Schema.optional(Schema.String.check(Schema.isMaxLength(1024))),
        newPassword: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        UserNotFound,
        PasswordIncorrect,
        EmailUnverified,
        PasswordUnavailable,
        AuthBindingCredentialInvalid,
        TooManyAttemptsResponse,
        DemoAccountLocked,
        ReauthenticationRequired,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // how the reader shows it is them before moving their address, setting
    // a first password or binding another way in, and until when the
    // session in hand already has
    HttpApiEndpoint.get('getSelfReauthentication', '/iam/self/reauthentication', {
      success: Schema.Struct({
        method: Schema.Literals(['password', 'email', 'sign-in', 'unavailable']),
        /** until when the session in hand stands re-authenticated; null when it does not */
        until: Schema.NullOr(Schema.String),
        /** for `sign-in`: the ways in to sign in again through, each with where it begins */
        entrances: Schema.Array(
          Schema.Struct({
            providerId: Schema.String,
            name: Schema.String,
            type: Schema.String,
            href: Schema.String,
          }),
        ),
      }),
      error: [UserNotFound],
    }).middleware(Authenticated),
  )
  .add(
    // the session in hand shows it is its owner's: their password, or the
    // code last mailed to it
    HttpApiEndpoint.put('putSelfReauthentication', '/iam/self/reauthentication', {
      payload: Schema.Union([
        Schema.Struct({
          method: Schema.Literal('password'),
          password: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
        }),
        Schema.Struct({
          method: Schema.Literal('code'),
          code: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
        }),
      ]),
      success: Schema.Struct({ until: Schema.String }),
      error: [
        UserNotFound,
        PasswordIncorrect,
        ReauthenticationCodeInvalid,
        ReauthenticationMethodUnavailable,
        ReauthenticationRequired,
        TooManyAttemptsResponse,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // a code to the address the reader proved, for an account with no password
    HttpApiEndpoint.post('createSelfReauthenticationCode', '/iam/self/reauthentication-codes', {
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        UserNotFound,
        ReauthenticationMethodUnavailable,
        MailNotSent,
        TooManyAttemptsResponse,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // every attempt to come in as the reader, newest first: the ones that
    // succeeded and the ones refused once the person was known. What was
    // typed at a door that found nobody is not recorded, so not here either
    HttpApiEndpoint.get('listSelfSignIns', '/iam/self/sign-ins', {
      query: Schema.Struct({
        outcome: Schema.optional(Schema.Literals(['success', 'failure'])),
        ...recordPeriod,
        ...numberedPageQuery,
      }),
      success: numberedPageOf(signInAttempt),
      error: [BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    // the same attempts as counts, for each of the last days on the calendar
    // of whoever reads them
    HttpApiEndpoint.get('getSelfSignInDays', '/iam/self/sign-in-days', {
      query: Schema.Struct({ zone: boundedText(64) }),
      success: Schema.Struct({
        /** when each day began, the last of them today */
        starts: Schema.Array(Schema.Number),
        days: Schema.Array(Schema.Struct({ succeeded: Schema.Number, failed: Schema.Number })),
      }),
      error: [BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    // what was done to the reader's account - their password, their address,
    // their ways in, their sessions - as the trail tells it to them
    HttpApiEndpoint.get('listSelfAccountChanges', '/iam/self/account-changes', {
      query: Schema.Struct({ ...recordPeriod, ...numberedPageQuery }),
      success: numberedPageOf(selfAccountChange),
      error: [BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    // the reader's sessions still open, the one in hand among them
    HttpApiEndpoint.get('listSelfSessions', '/iam/self/sessions', {
      query: Schema.Struct({ ...pageQuery }),
      success: pageOf(signInSession),
      error: [BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    // one of the others; the session in hand is ended by signing out
    HttpApiEndpoint.delete('deleteSelfSession', '/iam/self/sessions/:sessionId', {
      params: Schema.Struct({ sessionId: uuidInput }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [UserNotFound, SessionNotFound],
    }).middleware(Authenticated),
  )
  .add(
    // every session but the one in hand: the collection, less the reader's
    // own seat in it
    HttpApiEndpoint.delete('deleteSelfSessions', '/iam/self/sessions', {
      success: Schema.Struct({ ended: Schema.Number }),
      error: [UserNotFound],
    }).middleware(Authenticated),
  )
