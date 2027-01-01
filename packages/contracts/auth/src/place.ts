import { Context, Effect } from 'effect'
import { CliRefused } from '@qualy/plugin-kit/cli'

// Where the address of a request leads.
//
// Every institution has an address of its own (@qualy/api-kit/address), and
// what somebody may see begins with which one they came to. An institution
// that was never there, one that is switched off and one whose time is over
// are the same answer on purpose: nobody is told which it is.

export type Place =
  | {
      readonly kind: 'institution'
      readonly id: string
      readonly slug: string
      readonly name: string
    }
  /** the deployment's own address, where one says which institution is theirs */
  | { readonly kind: 'entrance' }
  /** no institution that is open to anybody; and where the way in is, if it is anywhere */
  | { readonly kind: 'nowhere'; readonly entrance?: string }

export class Places extends Context.Service<
  Places,
  {
    /** the address of the request being answered, as what it leads to */
    readonly here: Effect.Effect<Place>
    /** the address of an institution; none where the deployment is only an IP address */
    readonly addressOf: (slug: string) => string | undefined
    /** every institution there is, open or not, for whoever runs the deployment */
    readonly institutions: Effect.Effect<readonly InstitutionNamed[]>
  }
>()('@qualy/auth-contract/Places') {}

export interface InstitutionNamed {
  readonly id: string
  readonly slug: string
  readonly name: string
}

/**
 * The institution a command was told of by `--tenant`, by its slug. There is
 * none to fall back on: a command about one institution is told which, and one
 * that was told none is about all of them, or refuses.
 */
export const institutionAsked = Effect.fn('institutionAsked')(function* (slug: string) {
  const found = (yield* (yield* Places).institutions).find((one) => one.slug === slug)
  return found ?? (yield* Effect.fail(new CliRefused(`there is no institution ${slug}`)))
})

/** the slugs of institutions by their ids, for a command that tells of several */
export const institutionSlugs = Effect.gen(function* () {
  const all = new Map((yield* (yield* Places).institutions).map(({ id, slug }) => [id, slug]))
  return (id: string) => all.get(id) ?? id
})
