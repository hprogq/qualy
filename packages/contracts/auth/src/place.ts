import { Context, Effect } from 'effect'
import { CliRefused } from '@qualy/plugin-kit/cli'

// Where the address of a request leads.
//
// Every tenant has an address of its own (@qualy/api-kit/address), and
// what somebody may see begins with which one they came to. A tenant
// that was never there, one that is switched off and one whose time is over
// are the same answer on purpose: nobody is told which it is.

export type Place =
  | {
      readonly kind: 'tenant'
      readonly id: string
      readonly slug: string
      readonly name: string
    }
  /** the deployment's own address, where one says which tenant is theirs */
  | { readonly kind: 'entrance' }
  /** no tenant that is open to anybody; and where the way in is, if it is anywhere */
  | { readonly kind: 'nowhere'; readonly entrance?: string }

export class Places extends Context.Service<
  Places,
  {
    /** the address of the request being answered, as what it leads to */
    readonly here: Effect.Effect<Place>
    /** the address of a tenant; none where the deployment is only an IP address */
    readonly addressOf: (slug: string) => string | undefined
    /** every tenant there is, open or not, for whoever runs the deployment */
    readonly tenants: Effect.Effect<readonly TenantNamed[]>
  }
>()('@qualy/auth-contract/Places') {}

export interface TenantNamed {
  readonly id: string
  readonly slug: string
  readonly name: string
}

/**
 * The tenant a command was told of by `--tenant`, by its slug. There is
 * none to fall back on: a command about one tenant is told which, and one
 * that was told none is about all of them, or refuses.
 */
export const tenantAsked = Effect.fn('tenantAsked')(function* (slug: string) {
  const found = (yield* (yield* Places).tenants).find((one) => one.slug === slug)
  return found ?? (yield* Effect.fail(new CliRefused(`there is no tenant ${slug}`)))
})

/** the slugs of tenants by their ids, for a command that tells of several */
export const tenantSlugs = Effect.gen(function* () {
  const all = new Map((yield* (yield* Places).tenants).map(({ id, slug }) => [id, slug]))
  return (id: string) => all.get(id) ?? id
})
