import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { identityKeyOf } from '@qualy/auth-contract/identity-key'
import { LoginSessions } from '@qualy/auth-contract/login'
import { AuthRequired, CurrentUser, CurrentViewer } from '@qualy/auth-contract/session'
import { renderTexts } from '@qualy/text'
import { EmailFlows } from '../email-flows.ts'
import { SignIn } from '../sign-in.ts'
import { local } from './handler.ts'

// Being signed in: how to, as whom, and no longer.

export const sessionApiHandlers = HttpApiBuilder.group(local, 'auth', (handlers) =>
  handlers
    .handle(
      'prepareBinding',
      Effect.fn('auth.prepareBinding.handler')(function* ({ payload }) {
        const principal = yield* CurrentUser
        const sessions = yield* LoginSessions
        yield* sessions.prepareBinding({ ...principal, providerId: payload.providerId })
        return { ok: true as const }
      }),
    )
    .handle(
      'listInstitutions',
      Effect.fn('auth.listInstitutions.handler')(function* () {
        const signIn = yield* SignIn
        return { institutions: yield* signIn.institutions(yield* requestLocale) }
      }),
    )
    .handle(
      'listLoginMethods',
      Effect.fn('auth.listLoginMethods.handler')(function* () {
        const signIn = yield* SignIn
        return renderTexts(yield* signIn.loginContext(), { locale: yield* requestLocale })
      }),
    )
    .handle(
      'getSession',
      Effect.fn('auth.getSession.handler')(function* () {
        const signIn = yield* SignIn
        const principal = yield* CurrentUser
        const user = yield* signIn.loadUser(principal.tenantId, principal.userId)
        // the middleware resolved the session a moment ago; if the account is
        // gone now, that is a lapsed session rather than a missing person
        if (!user) return yield* new AuthRequired()
        return { user, identity: identityKeyOf(principal) }
      }),
    )
    .handle(
      'endSession',
      Effect.fn('auth.endSession.handler')(function* () {
        const signIn = yield* SignIn
        // the caller may or may not have had one; either way they end up
        // without one, which is what they asked for - unless the session is
        // somebody else's than the page's (docs/adr/0013-document-identity.md)
        yield* signIn.endPageSession()
        return { ok: true as const }
      }),
    )
    .handle(
      'putLocale',
      Effect.fn('auth.putLocale.handler')(function* ({ payload }) {
        const signIn = yield* SignIn
        yield* signIn.chooseLocale((yield* CurrentViewer).principal, payload.locale)
        return { locale: payload.locale }
      }),
    )
    .handle(
      'createPasswordReset',
      Effect.fn('auth.createPasswordReset.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        yield* flows.requestReset({
          email: payload.email,
          locale: yield* requestLocale,
          ...(payload.captcha === undefined ? {} : { captcha: payload.captcha }),
        })
        return { ok: true as const }
      }),
    )
    .handle(
      'createPasswordResetInspection',
      Effect.fn('auth.createPasswordResetInspection.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        return { ok: true as const, ...(yield* flows.inspectReset(payload)) }
      }),
    )
    .handle(
      'createPasswordResetAssessment',
      Effect.fn('auth.createPasswordResetAssessment.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        return { checks: yield* flows.assessReset(payload) }
      }),
    )
    .handle(
      'createPasswordResetRedemption',
      Effect.fn('auth.createPasswordResetRedemption.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        yield* flows.redeemReset(payload)
        return { ok: true as const }
      }),
    )
    .handle(
      'createCredentialRenewalAssessment',
      Effect.fn('auth.createCredentialRenewalAssessment.handler')(function* ({ payload }) {
        const signIn = yield* SignIn
        return { checks: yield* signIn.assessRenewal(payload) }
      }),
    )
    .handle(
      'createCredentialRenewal',
      Effect.fn('auth.createCredentialRenewal.handler')(function* ({ payload }) {
        const signIn = yield* SignIn
        yield* signIn.renew(payload)
        return { ok: true as const }
      }),
    )
    .handle(
      'createEmailVerificationRedemption',
      Effect.fn('auth.createEmailVerificationRedemption.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        yield* flows.redeemVerification(payload.token)
        return { ok: true as const }
      }),
    )
    .handle(
      'createEmailChangeRedemption',
      Effect.fn('auth.createEmailChangeRedemption.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        // the session the link is followed in, if it is one, is the one that stays
        const viewer = (yield* CurrentViewer).principal
        yield* flows.redeemChange(payload.token, {
          locale: yield* requestLocale,
          ...(viewer === undefined ? {} : { viewer }),
        })
        return { ok: true as const }
      }),
    ),
)
