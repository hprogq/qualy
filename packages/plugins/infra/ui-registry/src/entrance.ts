import { Context, Effect, Layer, type Scope } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { NamespacedId } from '@qualy/ui-contract'

// Pages somebody goes through before any other, for as long as they have
// something to ask of them.
//
// Asked with the manifest, which every new document reads whichever way
// somebody signed in: a form of our own, another system's, or a session that
// was there already. The host sends the document there first and hands over
// the address that was asked for; a page that is open is left alone. It keeps
// nobody from anything: what may not be done without an answer is refused
// where it would be done.

export interface Entrance {
  /** a page of the same plugin's, which asks and then goes on to `next` */
  readonly page: NamespacedId
  /** which of several comes first; the lower, the sooner */
  readonly order?: number
  /** whether there is something to ask this person now: asked with every page, so quick */
  readonly asks: (principal: Principal) => Effect.Effect<boolean>
}

export class Entrances extends Context.Service<
  Entrances,
  {
    /**
     * One more of them, for as long as whoever adds it is there. By a plugin
     * as it comes up, once it has what the question takes.
     */
    readonly add: (entrance: Entrance) => Effect.Effect<void, never, Scope.Scope>
    /** the page this person goes through first; null for nobody, and where nothing is asked */
    readonly of: (principal: Principal | undefined) => Effect.Effect<NamespacedId | null>
  }
>()('@qualy/plugin-ui-registry/Entrances') {}

const make = Effect.sync(() => {
  let all: readonly Entrance[] = []
  return Entrances.of({
    add: (entrance) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          all = [...all, entrance].toSorted(
            (a, b) => (a.order ?? 99) - (b.order ?? 99) || a.page.localeCompare(b.page),
          )
        }),
        () =>
          Effect.sync(() => {
            all = all.filter((one) => one !== entrance)
          }),
      ),
    of: Effect.fn('Ui.entrances')(function* (principal) {
      if (principal === undefined) return null
      for (const { page, asks } of all) {
        // every page there is waits for this answer: one that cannot be had
        // costs a question, and never the page
        const asked = yield* asks(principal).pipe(
          Effect.catchCause((cause) =>
            Effect.as(Effect.logWarning(`${page} could not say whether it asks`, cause), false),
          ),
        )
        if (asked) return page
      }
      return null
    }),
  })
})

export const entrancesLayer: Layer.Layer<Entrances> = Layer.effect(Entrances, make)
