import { Effect, Layer } from 'effect'
import { Places, type TenantNamed } from './place.ts'

/** the tenants a command may be told of, for a suite that runs one: a command is at no address itself */
export const placesOf = (
  tenants: readonly TenantNamed[] | Places['Service']['tenants'],
): Layer.Layer<Places> =>
  Layer.succeed(Places, {
    here: Effect.die(new Error('a command is at no address')),
    addressOf: () => undefined,
    tenants: Effect.isEffect(tenants) ? tenants : Effect.succeed(tenants),
  })
