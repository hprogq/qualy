import { Effect } from 'effect'
import { makeProviderActivity } from './providers/activity.ts'
import { makeArranging } from './providers/arranging.ts'
import { makeProvidersAuthority } from './providers/authority.ts'
import { makeConfiguring } from './providers/configuring.ts'
import { providersDeps } from './providers/deps.ts'
import { makeProviderReading } from './providers/reading.ts'
import { makeProviderTrying } from './providers/trying.ts'

// The ways into a tenant, administered.
//
// The password door is provisioned by the platform, one per tenant; doors of
// the other kinds are added by the tenant. A door is added as an empty shell,
// out of service, and told what its kind needs over as many saves as that
// takes; it can be put in service once it has everything, and while it is in
// service nothing may take a required setting away. What a tenant administers
// about any door is its name, whether it is in service, its place on the
// sign-in page and who may use it. The audience lives here and not on the
// user type, because "may use the school CAS" and "may use a password" are
// facts about the doors.

export const makeProviders = Effect.fn('Auth.makeProviders')(function* () {
  const deps = yield* providersDeps
  const authority = makeProvidersAuthority(deps)
  return {
    /** the handler's early refusal for a save that may need either permission */
    requireEither: authority.requireEither,
    ...makeConfiguring(deps, authority),
    ...makeArranging(deps, authority),
    ...makeProviderReading(deps),
    ...makeProviderActivity(deps),
    ...makeProviderTrying(deps, authority),
  }
})

export type Providers = Effect.Success<ReturnType<typeof makeProviders>>
