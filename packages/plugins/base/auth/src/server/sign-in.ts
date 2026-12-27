import { Context, Effect, Layer } from 'effect'
import type { Audit } from '@qualy/audit-contract/effect'
import {
  type LoginDrivers,
  LoginSessions,
  type LoginSessionsShape,
} from '@qualy/auth-contract/login'
import type { Captcha } from '@qualy/plugin-captcha/server'
import type { Orm } from '@qualy/plugin-database/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { AuthConfig } from './auth-config.ts'
import type { PublicOriginResolver } from './public-origin.ts'
import { makeAttempts } from './sign-in/attempts.ts'
import { signInBasics } from './sign-in/basics.ts'
import { makeBindSubject } from './sign-in/binding.ts'
import { makeCompleteLogin } from './sign-in/completing.ts'
import { signInDeps } from './sign-in/deps.ts'
import { makeFinding } from './sign-in/finding.ts'
import { makeSignInPage } from './sign-in/page.ts'
import { makeRedirects } from './sign-in/redirects.ts'
import { makeRenewing } from './sign-in/renewing.ts'
import { makeTrying } from './sign-in/trying.ts'
import type { AnonymousTenantResolver } from './tenancy.ts'

// the configuration a host hands this layer comes from the same place
export { AuthConfig } from './auth-config.ts'

// Signing in, and signing out.
//
// The core owns the session; a driver owns the proof. Which drivers exist is a
// fact about the assembly, handed in as a catalog, so the core never becomes
// downstream of the plugins that depend on it.

export const make = Effect.fn('Auth.signIn.make')(function* () {
  const deps = yield* signInDeps
  const basics = signInBasics(deps)
  const finding = makeFinding(deps, basics)
  const redirects = makeRedirects(deps, basics, finding)
  const completing = makeCompleteLogin(deps, basics)
  const { beginRenewal, assessRenewal, renew } = makeRenewing(deps, basics, completing)
  const sessions: LoginSessionsShape = {
    ...finding,
    ...redirects,
    ...makeTrying(deps, basics, { ...finding, ...redirects }),
    ...makeAttempts(deps, basics),
    ...makeBindSubject(deps, basics),
    ...completing,
    beginRenewal,
  }
  return { sessions, assessRenewal, renew, ...makeSignInPage(deps, basics) }
})

export class SignIn extends Context.Service<SignIn, Effect.Success<ReturnType<typeof make>>>()(
  '@qualy/plugin-auth/SignIn',
) {}

export const layer: Layer.Layer<
  SignIn | LoginSessions,
  never,
  | Orm
  | AuthConfig
  | LoginDrivers
  | Secrets
  | Audit
  | AnonymousTenantResolver
  | PublicOriginResolver
  | Captcha
> = Layer.effectContext(
  Effect.gen(function* () {
    const signIn = yield* make()
    return Context.empty().pipe(
      Context.add(SignIn, signIn),
      // the driver-facing surface is the same construction, published under
      // the tag a driver can reach without importing this plugin
      Context.add(LoginSessions, signIn.sessions),
    )
  }),
)
