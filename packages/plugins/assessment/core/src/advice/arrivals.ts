import { Context, Effect, Layer } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'

// Material coming before the reviewers, told to whoever prepares for it.
//
// Told inside the transaction that brings it, so whoever follows can write
// down what there is to do with the claim itself: both are there or neither
// is. It says that something came and why, and nothing of what: by the time
// it is looked at, the claim may read differently.

export interface MaterialArrival {
  readonly tenantId: string
  readonly batchId: string
  readonly entryId: string
  /** whose claim it is */
  readonly subjectUserId: string
  /** the round it came in, which stays open when this is told */
  readonly instanceId: string
  readonly because:
    /** a claim was handed in */
    | 'filed'
    /** a conclusion is contested, by its participant or for them */
    | 'contested'
    /** the round goes on under a newer version of its question */
    | 'rerouted'
    /** what a reviewer asked for has come */
    | 'added'
    /** a reviewer passed it on with a word to whoever judges next */
    | 'remarked'
}

export type MaterialFollower = (arrival: MaterialArrival) => Effect.Effect<void, QueryFailed, Orm>

export const MaterialFollowers = ExtensionPoint.make<MaterialFollower>(
  '@qualy/plugin-assessment/material-followers',
  { phase: 'prepare' },
)

/** tells every follower, one after another, in the caller's transaction */
export class Arrivals extends Context.Service<Arrivals, { readonly tell: MaterialFollower }>()(
  '@qualy/plugin-assessment/Arrivals',
) {
  static readonly of_ = (followers: readonly MaterialFollower[]) =>
    Arrivals.of({
      tell: (arrival) =>
        Effect.forEach(followers, (follow) => follow(arrival), { discard: true }).pipe(
          Effect.withSpan('Assessment.arrived', { attributes: { because: arrival.because } }),
        ),
    })
}

export const Material = {
  /** declares that this plugin has something to do whenever material arrives */
  follow: (follower: MaterialFollower): PluginFeature =>
    Plugin.contribute(MaterialFollowers, follower),

  provider: Plugin.provideExtension(MaterialFollowers, {
    compile: (contributions) =>
      Layer.succeed(Arrivals, Arrivals.of_(contributions.map(({ value }) => value))),
  }),
}
