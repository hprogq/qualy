import { Context, Effect, Layer } from 'effect'
import type { Audit } from '@qualy/audit-contract/effect'
import type { LoginDrivers } from '@qualy/auth-contract/login'
import { SystemAccounts } from '@qualy/auth-contract/system-account'
import type { Captcha } from '@qualy/plugin-captcha/server'
import type { Orm } from '@qualy/plugin-database/server'
import type { Mailer } from '@qualy/plugin-mail/plugin'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { AuthConfig } from './auth-config.ts'
import { emailBasics } from './email-flows/basics.ts'
import { type EmailChange, makeEmailChange } from './email-flows/change.ts'
import { emailDeps } from './email-flows/deps.ts'
import { makeOwnPassword, type OwnPassword } from './email-flows/password.ts'
import { makePasswordReset, type PasswordReset } from './email-flows/reset.ts'
import { makeVerification, type Verification } from './email-flows/verification.ts'
import type { PublicOriginResolver } from './public-origin.ts'
import { makeSystemAccounts } from './system-account.ts'
import type { AnonymousTenantResolver } from './tenancy.ts'

// The flows that go through somebody's inbox: proving an address, setting a
// password without the old one, moving to a new address - and changing one's
// own password, which needs no mail but is the same question of who may set it.
//
// A link carries a token; only its digest is stored, it works once and not
// for long, and a newer link of the same kind retires the older. The link is
// written and committed first and the mail sent after, never inside the
// transaction: a relay that is slow holds no lock, and a relay that fails
// leaves a link nobody was sent, which is then spent so it can never be used.
//
// A forgotten-password request answers the same whether or not anybody has
// that address, and costs the same: the answer is given once the request is
// counted, and finding the person, writing the link and sending it all happen
// after it, so how long the answer took says nothing either.

export class EmailFlows extends Context.Service<
  EmailFlows,
  PasswordReset & Verification & EmailChange & OwnPassword
>()('@qualy/plugin-auth/EmailFlows') {}

export const emailFlowsLayer: Layer.Layer<
  EmailFlows | SystemAccounts,
  never,
  | Orm
  | Mailer
  | Audit
  | LoginDrivers
  | Secrets
  | PublicOriginResolver
  | AnonymousTenantResolver
  | Captcha
  | AuthConfig
> = Layer.effectContext(
  Effect.gen(function* () {
    const deps = yield* emailDeps
    const basics = emailBasics(deps)
    return Context.empty().pipe(
      Context.add(EmailFlows, {
        ...makePasswordReset(deps, basics),
        ...makeVerification(deps, basics),
        ...makeEmailChange(deps, basics),
        ...makeOwnPassword(deps, basics),
      }),
      // the account an institution begins with is let in by a link as well
      Context.add(SystemAccounts, makeSystemAccounts(deps, basics)),
    )
  }),
)
