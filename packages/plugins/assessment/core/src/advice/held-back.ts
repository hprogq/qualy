import { Context, Effect, Layer } from 'effect'
import { type Contributed, ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'

// People whose claims are kept from being worked on by a model.
//
// A participant may say no to that for the whole of a round. Whoever asked
// them keeps the answer; whoever is about to hand a claim to a model asks
// here whose it must not be. What is known of them without their claims - who
// they are, where they stand and what they came to - is not held back.

/** the people of a round who said no, by their user ids */
export type HoldingBack = (tenantId: string, batchId: string) => Effect.Effect<ReadonlySet<string>>

export interface HeldBackRegistration<R = never> {
  readonly bind: Effect.Effect<HoldingBack, never, R>
}

export const HeldBackPoint = ExtensionPoint.make<HeldBackRegistration<unknown>>(
  '@qualy/plugin-assessment/held-back',
  { phase: 'runtime' },
)

/** everybody any plugin knows to have said no */
export class HeldBack extends Context.Service<HeldBack, HoldingBack>()(
  '@qualy/plugin-assessment/HeldBack',
) {}

export const bindHeldBack = <R>(contributions: readonly Contributed<HeldBackRegistration<R>>[]) =>
  Effect.map(
    Effect.forEach(contributions, ({ value }) => value.bind),
    (all): HoldingBack =>
      (tenantId, batchId) =>
        Effect.map(
          Effect.forEach(all, (one) => one(tenantId, batchId)),
          (sets) => new Set(sets.flatMap((set) => [...set])),
        ),
  )

export const HoldBack = {
  /** declares that this plugin knows of people whose claims no model may have */
  claims: <R>(registration: HeldBackRegistration<R>): PluginFeature =>
    Plugin.contribute(HeldBackPoint, registration),

  provider: Plugin.provideExtension(HeldBackPoint, {
    compile: (contributions) => Layer.effect(HeldBack, bindHeldBack(contributions)),
  }),
}
