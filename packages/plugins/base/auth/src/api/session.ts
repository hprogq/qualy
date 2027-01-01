import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { uuidInput } from '@qualy/api-kit/schema'
import { EMAIL_MAX_LENGTH } from '@qualy/auth-contract/email'
import {
  Authenticated,
  AuthRequired,
  IdentityChanged,
  IdentityProbe,
  IdentityUnasserted,
  TooManyAttemptsResponse,
  Viewer,
} from '@qualy/auth-contract/session'
import {
  ReauthenticationRequired,
  SignInFlowRejected,
  SignInMethodUnavailable,
} from '@qualy/auth-contract/sign-in-failure'
import { supportedLocales } from '@qualy/i18n-contract'
import { CaptchaProof, CaptchaRequired } from '@qualy/plugin-captcha/contract'
import {
  AuthBindingCredentialInvalid,
  ChallengeInvalid,
  CredentialUnchanged,
  SecretChecks,
  UserEmailConflict,
} from '../server/errors.ts'
import { loginMethodIcon } from './providers.ts'

// The session is a resource, not a pair of verbs: reading it says who is
// signed in, deleting it signs them out. /auth/me and /auth/logout modelled
// the same thing two different ways and left no room for the per-device
// listing this will grow.

/** where a door stands on the page and how it is drawn, the same for either kind */
const loginMethodShown = {
  code: Schema.String,
  type: Schema.String,
  name: Schema.String,
  prominence: Schema.Literals(['primary', 'secondary']),
  recommended: Schema.Boolean,
  icon: loginMethodIcon,
}

/** the public descriptor of one way in; never config, never internal ids */
const loginMethod = Schema.Union([
  Schema.Struct({
    ...loginMethodShown,
    // the renderer is found by `type`; naming its module here told every
    // anonymous visitor which package implements this way in
    mode: Schema.Literal('component'),
  }),
  Schema.Struct({
    ...loginMethodShown,
    mode: Schema.Literal('redirect'),
    href: Schema.String,
  }),
])

const signedInUser = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  userType: Schema.Struct({ id: Schema.String, code: Schema.String, name: Schema.String }),
  primaryOrgNode: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    orgType: Schema.Struct({ id: Schema.String, name: Schema.String }),
    lineage: Schema.Array(
      Schema.Struct({ id: Schema.String, name: Schema.String, typeName: Schema.String }),
    ),
  }),
  tenant: Schema.Struct({ id: Schema.String, slug: Schema.String, name: Schema.String }),
})

/** sealed by the server and handed back as it is */
const renewalTicket = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))

export const sessionApiGroup = HttpApiGroup.make('auth')
  .add(
    HttpApiEndpoint.post('prepareBinding', '/auth/session/binding-preparations', {
      payload: Schema.Struct({ providerId: uuidInput }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        SignInMethodUnavailable,
        SignInFlowRejected,
        ReauthenticationRequired,
        TooManyAttemptsResponse,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // What somebody chooses from at the deployment's own address, which is no
    // institution's: those that are open, by name and where each is.
    HttpApiEndpoint.get('listInstitutions', '/auth/institutions', {
      success: Schema.Struct({
        institutions: Schema.Array(Schema.Struct({ name: Schema.String, address: Schema.String })),
      }),
    }),
  )
  .add(
    // The public login context: which workspace this is, by name only, and
    // its ways in. Null when there is no workspace to sign in to here.
    HttpApiEndpoint.get('listLoginMethods', '/auth/login-methods', {
      success: Schema.Struct({
        failureMessages: Schema.optional(Schema.Record(Schema.String, Schema.String)),
        tenant: Schema.NullOr(Schema.Struct({ name: Schema.String })),
        methods: Schema.Array(loginMethod),
        // what a password here has to be, where a door keeps passwords
        passwordRule: Schema.NullOr(
          Schema.Struct({ minLength: Schema.Number, maxLength: Schema.Number }),
        ),
        // a demonstration deployment's shared accounts, offered by name
        demoAccounts: Schema.optional(
          Schema.Array(
            Schema.Struct({
              label: Schema.String,
              email: Schema.String,
              publicPassword: Schema.String,
            }),
          ),
        ),
      }),
    }),
  )
  .add(
    HttpApiEndpoint.get('getSession', '/auth/session', {
      success: Schema.Struct({ user: signedInUser, identity: Schema.optional(Schema.String) }),
      // the middleware already declares AUTH_REQUIRED and SESSION_EXPIRED, and
      // it is what tells them apart: a session that was presented and has
      // since lapsed is not the same as never having had one
      error: [AuthRequired],
    })
      .middleware(Authenticated)
      // asks who is signed in: the page decides its recovery by the answer
      .annotate(IdentityProbe, true),
  )
  .add(
    // no middleware: refusing an already-signed-out caller would make the
    // client handle a failure that means the thing it asked for is already true
    HttpApiEndpoint.delete('endSession', '/auth/session', {
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      // never refused for having no session; refused for ending somebody
      // else's (docs/adr/0013-document-identity.md)
      error: [IdentityChanged, IdentityUnasserted],
    }),
  )
  .add(
    // The language this browser reads Qualy in, written as a cookie; for
    // somebody signed in, also their account's, which is what mail to them
    // and a device they have not used before open in. The page reloads
    // after, so no answer beyond the choice itself is needed.
    HttpApiEndpoint.put('putLocale', '/auth/locale', {
      payload: Schema.Struct({ locale: Schema.Literals(supportedLocales) }),
      success: Schema.Struct({ locale: Schema.Literals(supportedLocales) }),
    }).middleware(Viewer),
  )
  .add(
    // the same answer whether or not anybody has that address
    HttpApiEndpoint.post('createPasswordReset', '/auth/password-resets', {
      payload: Schema.Struct({
        email: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(EMAIL_MAX_LENGTH)),
        // sent again with the same request once a challenge it was answered with is met
        captcha: Schema.optional(CaptchaProof),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [TooManyAttemptsResponse, CaptchaRequired],
    }),
  )
  .add(
    // whether a reset link would still be taken, asked when its page opens;
    // the token travels in the body, as it does to be redeemed
    HttpApiEndpoint.post('createPasswordResetInspection', '/auth/password-resets/inspections', {
      payload: Schema.Struct({
        token: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
      }),
      success: Schema.Struct({
        ok: Schema.Literal(true),
        // an account nobody has signed in to yet, and the address it will be
        first: Schema.optional(Schema.Struct({ email: Schema.String })),
      }),
      error: [ChallengeInvalid],
    }),
  )
  .add(
    // what the password a reset link would set is held to, while it is typed
    HttpApiEndpoint.post('createPasswordResetAssessment', '/auth/password-resets/assessments', {
      payload: Schema.Struct({
        token: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
        password: Schema.String.check(Schema.isMaxLength(1024)),
      }),
      success: Schema.Struct({ checks: SecretChecks }),
      error: [ChallengeInvalid, TooManyAttemptsResponse],
    }),
  )
  .add(
    HttpApiEndpoint.post('createPasswordResetRedemption', '/auth/password-resets/redemptions', {
      payload: Schema.Struct({
        token: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
        password: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [ChallengeInvalid, AuthBindingCredentialInvalid, TooManyAttemptsResponse],
    }),
  )
  .add(
    // What a password set by an administrator for one sign-in is exchanged
    // for: the ticket came back with the sign-in it could not complete.
    HttpApiEndpoint.post(
      'createCredentialRenewalAssessment',
      '/auth/credential-renewals/assessments',
      {
        payload: Schema.Struct({
          ticket: renewalTicket,
          secret: Schema.String.check(Schema.isMaxLength(1024)),
        }),
        success: Schema.Struct({ checks: SecretChecks }),
        error: [SignInFlowRejected, TooManyAttemptsResponse],
      },
    ),
  )
  .add(
    // the person's own password, set in its place, and the session it opens
    HttpApiEndpoint.post('createCredentialRenewal', '/auth/credential-renewals', {
      payload: Schema.Struct({
        ticket: renewalTicket,
        secret: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        SignInFlowRejected,
        AuthBindingCredentialInvalid,
        CredentialUnchanged,
        TooManyAttemptsResponse,
      ],
    }),
  )
  .add(
    HttpApiEndpoint.post(
      'createEmailVerificationRedemption',
      '/auth/email-verifications/redemptions',
      {
        payload: Schema.Struct({
          token: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
        }),
        success: Schema.Struct({ ok: Schema.Literal(true) }),
        error: [ChallengeInvalid],
      },
    ),
  )
  .add(
    // anybody holding the link may follow it; a session it is followed in,
    // when there is one, is read so it can be the one that stays
    HttpApiEndpoint.post('createEmailChangeRedemption', '/auth/email-changes/redemptions', {
      payload: Schema.Struct({
        token: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [ChallengeInvalid, UserEmailConflict],
    }).middleware(Viewer),
  )
