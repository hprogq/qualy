import { Context, Effect, Layer } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import { announce } from '../live/events.ts'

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

/**
 * Whoever keeps some of it. It is read with a query and nothing else, so it
 * is there before any service is: for the page that shows it as for work done
 * with nobody watching.
 */
export interface BasisKeeper {
  /** everything that is this question's, in the order it is to be read */
  readonly of: (
    tenantId: string,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<readonly BasisText[], QueryFailed, Orm>
}

export const BasisKeepers = ExtensionPoint.make<BasisKeeper>('@qualy/plugin-assessment/basis', {
  phase: 'prepare',
})

/** what a question is judged by, whichever plugin keeps it */
export class BasisCatalog extends Context.Service<BasisCatalog, BasisKeeper>()(
  '@qualy/plugin-assessment/BasisCatalog',
) {
  /** the keepers, asked one after another, in the order of their plugins */
  static readonly of_ = (keepers: readonly BasisKeeper[]) =>
    BasisCatalog.of({
      of: (tenantId, batchId, itemId) =>
        Effect.map(
          Effect.forEach(keepers, (keeper) => keeper.of(tenantId, batchId, itemId)),
          (texts) => texts.flat(),
        ),
    })
}

/** something a round is judged by reads differently now, or is new or gone */
export interface BasisChange {
  readonly tenantId: string
  readonly batchId: string
  /** the question it is of; null where it is of every question of the round */
  readonly itemId: string | null
}

export type BasisFollower = (change: BasisChange) => Effect.Effect<void, QueryFailed, Orm>

export const BasisFollowers = ExtensionPoint.make<BasisFollower>(
  '@qualy/plugin-assessment/basis-followers',
  { phase: 'prepare' },
)

/** tells whoever worked by it, one after another, in the caller's transaction */
export class BasisChanges extends Context.Service<BasisChanges, { readonly tell: BasisFollower }>()(
  '@qualy/plugin-assessment/BasisChanges',
) {
  static readonly of_ = (followers: readonly BasisFollower[]) =>
    BasisChanges.of({
      tell: (change) => Effect.forEach(followers, (follow) => follow(change), { discard: true }),
    })
}

/** what a keeper says beside the write that changes what it keeps */
export const basisChanged = Effect.fn('Assessment.basisChanged')(function* (change: BasisChange) {
  yield* (yield* BasisChanges).tell(change)
  yield* announce(change.tenantId, change.batchId, [{ kind: 'basis-changed' }])
})

export const Basis = {
  /** declares that this plugin keeps something questions are judged by */
  keep: (keeper: BasisKeeper): PluginFeature => Plugin.contribute(BasisKeepers, keeper),
  /** declares that this plugin has something to do whenever that changes */
  follow: (follower: BasisFollower): PluginFeature => Plugin.contribute(BasisFollowers, follower),

  provider: Plugin.provideExtension(BasisKeepers, {
    compile: (contributions) =>
      Layer.succeed(BasisCatalog, BasisCatalog.of_(contributions.map(({ value }) => value))),
  }),
  followerProvider: Plugin.provideExtension(BasisFollowers, {
    compile: (contributions) =>
      Layer.succeed(BasisChanges, BasisChanges.of_(contributions.map(({ value }) => value))),
  }),
}
