import { Effect, Option } from 'effect'
import { authTerms } from '@qualy/auth-contract/terms'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { render } from '@qualy/text'
import { authTermDefinitions } from '../terms.ts'
import { makeUserAccounts } from './users/account.ts'
import { makeUsersAuthority } from './users/authority.ts'
import { makePeopleChanging } from './users/changing.ts'
import { makePeopleChoosing } from './users/choosing.ts'
import { makePeopleExport } from './users/exporting.ts'
import { makePeopleFrame } from './users/frame.ts'
import { makeUserBindings } from './users/bindings.ts'
import { usersDeps } from './users/deps.ts'
import { makeUserProvisioning } from './users/provisioning.ts'
import { makeUserReading } from './users/reading.ts'
import { makePeopleSought, makePeopleTable } from './users/table.ts'

// People, and where they stand.
//
// Authority over a person's record is authority over the node they stand at,
// so every write here re-decides that on the locked connection rather than
// trusting a check made before the lock. A transfer needs it at both ends,
// because moving someone changes who administers them. Their account - ways
// in, the names doors find them by, type, status, placement, deletion - also
// needs everything they hold to be authority the caller could grant them.

export const make = Effect.fn('Iam.users.make')(function* () {
  const deps = yield* usersDeps
  const authority = makeUsersAuthority(deps)
  const sought = yield* makePeopleSought(deps, authority)
  // the words are the settings plugin's to say; without it the term is called
  // what it is declared as
  const settings = yield* Effect.serviceOption(TenantSettings)
  const numberWord = (tenantId: string, locale: SupportedLocale) =>
    Option.isSome(settings)
      ? settings.value.resolveTerm(tenantId, authTerms.businessNumber, locale)
      : Effect.succeed(render(authTermDefinitions.businessNumber.default, { locale }))
  const { administered, requireAccount } = authority

  return {
    ...makeUserProvisioning(deps, authority),
    ...makeUserReading(deps, authority),
    ...makeUserBindings(deps, authority),
    ...makeUserAccounts(deps, authority),
    ...makePeopleChoosing(deps, authority),
    ...makePeopleTable(deps, sought),
    ...makePeopleExport(deps, sought, numberWord),
    ...(yield* makePeopleChanging(deps, authority)),
    ...(yield* makePeopleFrame(deps, authority)),
    /**
     * Whether the caller may act on this person's account on their behalf -
     * a living person they administer, whose account is theirs to - asked on
     * the caller's own transaction. For a write another service makes under
     * the tenant lock it holds itself, which asks this inside that lock
     * rather than opening a second connection to ask it beside.
     */
    accountGuard: (tenantId: string, userId: string, as: Principal) =>
      Effect.gen(function* () {
        yield* administered(tenantId, userId, as)
        yield* requireAccount(tenantId, userId, as)
      }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
  }
})
