import { Context, Effect, Layer } from 'effect'
import { type Contributed, ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'

// What a question is judged by, beyond the rule written on it: whatever other
// plugins keep of it.
//
// This plugin has the rule. Everything else - the points reviewers agreed on,
// the clauses of an institution's own regulations - belongs to whoever keeps
// it, and is asked for here by whoever needs all of it in one place.

export interface BasisText {
  /** within everything there is, for good: a kind and an id */
  readonly id: string
  readonly kind:
    /** something that has to hold of the material or of who files it */
    | 'condition'
    /** how to classify, convert or count, which nothing is held against */
    | 'method'
    /** a passage of a regulation */
    | 'clause'
  /** whether it is for this question or for every question of the round */
  readonly scope: 'round' | 'question'
  /** what it is called: an article's number, a point's place in the list */
  readonly name: string | null
  /** the document it stands in, where it stands in one */
  readonly source: string | null
  /** in Markdown */
  readonly text: string
  /** changes with every word of it */
  readonly version: string
}

/** bound once while the catalog builds, over the running services */
export interface BasisKeeper {
  /** everything that is this question's, in the order it is to be read */
  readonly of: (
    tenantId: string,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<readonly BasisText[]>
}

export interface BasisRegistration<R = never> {
  readonly bind: Effect.Effect<BasisKeeper, never, R>
}

export const BasisPoint = ExtensionPoint.make<BasisRegistration<unknown>>(
  '@qualy/plugin-assessment/basis',
  { phase: 'runtime' },
)

/** what a question is judged by, whichever plugin keeps it */
export class BasisCatalog extends Context.Service<BasisCatalog, BasisKeeper>()(
  '@qualy/plugin-assessment/BasisCatalog',
) {}

/** the keepers, asked one after another, in the order of their plugins */
export const bindBasis = <R>(contributions: readonly Contributed<BasisRegistration<R>>[]) =>
  Effect.gen(function* () {
    const keepers = yield* Effect.forEach(contributions, ({ value }) => value.bind)
    return BasisCatalog.of({
      of: (tenantId, batchId, itemId) =>
        Effect.map(
          Effect.forEach(keepers, (keeper) => keeper.of(tenantId, batchId, itemId)),
          (texts) => texts.flat(),
        ),
    })
  })

export const Basis = {
  /** declares that this plugin keeps something questions are judged by */
  keep: <R>(registration: BasisRegistration<R>): PluginFeature =>
    Plugin.contribute(BasisPoint, registration),

  provider: Plugin.provideExtension(BasisPoint, {
    compile: (contributions) => Layer.effect(BasisCatalog, bindBasis(contributions)),
  }),
}
