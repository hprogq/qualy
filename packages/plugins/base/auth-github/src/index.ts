import { Effect, Redacted } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { HttpApiBuilder, HttpApiClient } from 'effect/http-api'
import {
  LoginSessions,
  type BindingRejection,
  type EntranceField,
  type LoginDriver,
  type TrialFinding,
} from '@qualy/auth-contract/login'
import { Login } from '@qualy/auth-contract/plugin'
import { AuthRequired, CurrentViewer } from '@qualy/auth-contract/session'
import {
  BindingAlreadyBound,
  BindingSubjectTaken,
  ExternalAccountUnbound,
  SignInFlowRejected,
  SignInMethodUnavailable,
  SignInPersonNotFound,
  failureLocation,
  signInFailureLocation,
} from '@qualy/auth-contract/sign-in-failure'
import { Api } from '@qualy/api-kit/local'
import { Api as ApiFeature } from '@qualy/api-kit/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { Plugin } from '@qualy/plugin-kit'
import { recoveryReturn } from '@qualy/ui-contract/session-notice'
import { authGithubApiGroup, GithubRejected, GithubUnavailable } from './api.ts'
import { authorizeRedirect, endpointsOf, identify, pkce } from './oauth.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Signing in with a GitHub account, and binding one to yourself.
//
// A thin OAuth web flow written here rather than a general client: the
// authorization code with a mandatory S256 challenge, the code traded for a
// token, the token asked who it is for, and the token dropped. The account's
// numeric id is the subject; its login is only what the account is called,
// refreshed on every sign-in because its owner can rename it any day.
//
// Nobody is found by email and nobody is created. An account nobody has
// bound signs nobody in: the person binds it from their own account first,
// signed in some other way, and the binding is written for whoever began
// that flow - never for anybody the callback names.

const local = Api.local(authGithubApiGroup)
const urls = HttpApiClient.urlBuilder(local)

const fields: readonly EntranceField[] = [
  {
    key: 'clientId',
    label: text(m.field_clientId),
    kind: 'text',
    required: true,
  },
  {
    key: 'clientSecret',
    label: text(m.field_clientSecret),
    kind: 'secret',
    required: true,
  },
  {
    key: 'enterpriseUrl',
    label: text(m.field_enterpriseUrl),
    hint: text(m.field_enterpriseUrlHint),
    kind: 'url',
    required: false,
    section: 'advanced',
  },
]

export const driver: LoginDriver = {
  failures: {
    AUTH_GITHUB_REJECTED: text(m.error_rejected),
    AUTH_GITHUB_UNAVAILABLE: text(m.error_unavailable),
  },
  type: 'github',
  icon: 'github',
  presentation: {
    mode: 'redirect',
    href: ({ code }) => urls.authGithub.start({ params: { providerCode: code }, query: {} }),
  },
  provisioning: {
    mode: 'tenant-managed',
    entrance: {
      label: text(m.entrance_kind),
      about: text(m.entrance_about),
      fields,
      // an account id means one account on one server; on another server
      // the same number is somebody else
      identityNamespaceKeys: ['enterpriseUrl'],
    },
  },
  resolution: { mode: 'binding-subject' },
  binding: {
    mode: 'self',
    start: ({ code }) =>
      urls.authGithub.start({ params: { providerCode: code }, query: { intent: 'bind' } }),
  },
  callback: ({ code }) => urls.authGithub.callback({ params: { providerCode: code }, query: {} }),
  trial: ({ code }) =>
    urls.authGithub.start({ params: { providerCode: code }, query: { intent: 'trial' } }),
}

const away = (location: string, status: 302 | 303 = 302) =>
  HttpServerResponse.redirect(location, { status })

/** back to the sign-in page, which says why */
const failed = (failure: { readonly _tag: string; readonly retryAfterSeconds?: number }) =>
  away(signInFailureLocation(failure), 303)

/** the settings as a GitHub entrance reads them */
const settingsOf = (config: Readonly<Record<string, unknown>>) => {
  const clientId = typeof config['clientId'] === 'string' ? config['clientId'] : undefined
  const enterprise =
    typeof config['enterpriseUrl'] === 'string' ? config['enterpriseUrl'] : undefined
  return clientId === undefined ? undefined : { clientId, endpoints: endpointsOf(enterprise) }
}

/** why a bind did not go through, as the account page is told */
const bindFailure = (reason: BindingRejection) => {
  switch (reason) {
    case 'subject-taken':
      return new BindingSubjectTaken()
    case 'already-bound':
      return new BindingAlreadyBound()
    case 'provider-unavailable':
    case 'audience-excluded':
    case 'demo-account':
      return new SignInMethodUnavailable()
    case 'user-unavailable':
      return new SignInPersonNotFound()
    case 'not-a-bind':
      return new SignInFlowRejected()
  }
}

const handlers = HttpApiBuilder.group(local, 'authGithub', (handlers) =>
  handlers
    .handle(
      'start',
      Effect.fn('authGithub.start')(function* ({ params, query }) {
        const sessions = yield* LoginSessions
        const entrance = { providerCode: params.providerCode, expectedType: 'github' }
        // a bind and a trial are for whoever is signed in, in the session they are in
        const viewer = (yield* CurrentViewer).principal
        const binding = query.intent === 'bind'
        const trying = query.intent === 'trial'
        if ((binding || trying) && viewer === undefined) return failed(new AuthRequired())
        const trial = trying
          ? yield* sessions.takePreparedTrial(entrance).pipe(Effect.option)
          : undefined
        if (trial?._tag === 'None') return failed(new SignInFlowRejected())
        const provider = trial?.value.provider ?? (yield* sessions.resolveProvider(entrance))
        const settings = provider === undefined ? undefined : settingsOf(provider.config)
        if (provider === undefined || settings === undefined) {
          return failed(new SignInMethodUnavailable())
        }
        const callback = yield* sessions.callbackUrl(provider).pipe(Effect.option)
        if (callback._tag === 'None') return failed(new SignInMethodUnavailable())
        if (binding) {
          const prepared = yield* sessions
            .takePreparedBinding({ provider, origin: callback.value.origin })
            .pipe(Effect.result)
          if (prepared._tag === 'Failure')
            return away(failureLocation(query.returnTo ?? '/', new SignInFlowRejected()), 303)
        }
        const { verifier, challenge } = pkce()
        const started = yield* sessions
          .startFlow({
            provider,
            purpose: binding ? 'bind' : trying ? 'trial' : 'login',
            ...(binding || trying
              ? { binding: { userId: viewer!.userId, sessionId: viewer!.sessionId } }
              : {}),
            ...(query.returnTo === undefined ? {} : { returnPath: query.returnTo }),
            payload: Redacted.make(verifier),
          })
          .pipe(Effect.result)
        if (started._tag === 'Failure') {
          const refusal = started.failure
          // a bind goes back to the page it was asked from, and says why there
          const refused = (failure: {
            readonly _tag: string
            readonly retryAfterSeconds?: number
          }) =>
            binding ? away(failureLocation(query.returnTo ?? '/', failure), 303) : failed(failure)
          return refusal._tag === 'TOO_MANY_ATTEMPTS' ||
            refusal._tag === 'AUTH_REAUTHENTICATION_REQUIRED'
            ? refused(refusal)
            : refused(new SignInMethodUnavailable())
        }
        return away(
          authorizeRedirect(settings.endpoints, {
            clientId: settings.clientId,
            callback: callback.value.toString(),
            state: Redacted.value(started.success.state),
            challenge,
          }),
        )
      }),
    )
    .handle(
      'callback',
      Effect.fn('authGithub.callback')(function* ({ params, query }) {
        const sessions = yield* LoginSessions
        const provider = yield* sessions.resolveProvider({
          providerCode: params.providerCode,
          expectedType: 'github',
          ...(query.state === undefined ? {} : { returning: query.state }),
        })
        const settings = provider === undefined ? undefined : settingsOf(provider.config)
        if (provider === undefined || settings === undefined) {
          return failed(new SignInMethodUnavailable())
        }
        if (query.state === undefined) return failed(new SignInFlowRejected())
        const taken = yield* sessions
          .consumeFlow({ provider, state: query.state })
          .pipe(Effect.result)
        if (taken._tag === 'Failure' || taken.success.payload === undefined) {
          return failed(new SignInFlowRejected())
        }
        const flow = taken.success
        // A trial ends in what it found. A bind goes back to where it was
        // asked from, a sign-in to the door, and only a sign-in is recorded:
        // unless it was this side that could not go on.
        const back = Effect.fnUntraced(function* (
          found: Extract<TrialFinding, { kind: 'stopped' }>,
          failure: { readonly _tag: string },
        ) {
          if (flow.purpose === 'trial') {
            return away(yield* sessions.concludeTrial({ provider, flow, found }), 303)
          }
          if (flow.purpose === 'bind') {
            return away(failureLocation(flow.returnPath ?? '/', failure), 303)
          }
          if (found.reason !== 'provider-unavailable') {
            yield* sessions.failAttempt(provider, { reason: found.reason })
          }
          return failed(failure)
        })
        const unavailable = () =>
          back(
            { kind: 'stopped', at: 'proof', reason: 'provider-unavailable' },
            new SignInMethodUnavailable(),
          )

        if (query.error !== undefined || query.code === undefined) {
          return yield* back(
            {
              kind: 'stopped',
              at: 'return',
              reason: 'external-rejected',
              ...(query.error === undefined ? {} : { detail: query.error }),
            },
            new GithubRejected(),
          )
        }
        const clientSecret = yield* provider.secret('clientSecret').pipe(Effect.option)
        if (clientSecret._tag === 'None') return yield* unavailable()
        const callback = yield* sessions.callbackUrl(provider).pipe(Effect.option)
        if (callback._tag === 'None') return yield* unavailable()

        const answer = yield* identify(settings.endpoints, {
          clientId: settings.clientId,
          clientSecret: clientSecret.value,
          code: query.code,
          verifier: Redacted.value(flow.payload!),
          callback: callback.value.toString(),
        })
        if (answer.kind !== 'account') {
          yield* Effect.logWarning('github did not name an account').pipe(
            Effect.annotateLogs({
              provider: provider.code,
              stage: answer.stage,
              reason: answer.reason,
            }),
          )
          return yield* back(
            {
              kind: 'stopped',
              at: 'proof',
              reason: answer.kind === 'rejected' ? 'external-rejected' : 'external-unavailable',
              detail: answer.reason,
            },
            answer.kind === 'rejected' ? new GithubRejected() : new GithubUnavailable(),
          )
        }

        if (flow.purpose === 'trial') {
          const path = yield* sessions.concludeTrial({
            provider,
            flow,
            found: { kind: 'vouched', by: answer.subject },
            told: [
              { name: 'id', value: answer.subject },
              { name: 'login', value: answer.login },
            ],
          })
          return away(path, 303)
        }

        if (flow.purpose === 'bind') {
          const bound = yield* sessions
            .bindSubject({ provider, flow, subject: answer.subject, displayLabel: answer.login })
            .pipe(Effect.result)
          if (bound._tag === 'Failure') {
            const failure = bindFailure(bound.failure.reason)
            return away(failureLocation(flow.returnPath ?? '/', failure), 303)
          }
          return away(flow.returnPath ?? '/', 303)
        }

        const binding = yield* sessions.findBindingBySubject({
          tenantId: provider.tenantId,
          providerId: provider.providerId,
          subject: answer.subject,
        })
        if (binding === undefined) {
          yield* sessions.failAttempt(provider, { reason: 'binding-not-found' })
          return failed(new ExternalAccountUnbound())
        }
        const user = yield* sessions.completeLogin({
          tenantId: provider.tenantId,
          providerId: provider.providerId,
          userId: binding.userId,
          notifySessionChange: !recoveryReturn(flow.returnPath),
          bindingId: binding.id,
          bindingDisplayLabel: answer.login,
        })
        if (user === undefined) return failed(new SignInPersonNotFound())
        return away(flow.returnPath ?? '/', 303)
      }),
    ),
)

const plugin = Plugin.define(
  '@qualy/plugin-auth-github',
  { dependsOn: ['@qualy/plugin-auth'] },
  Login.driver(driver),
  ApiFeature.group(authGithubApiGroup, handlers),
)

export default plugin

export const apiHandlers = handlers
