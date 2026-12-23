import { Context, Effect, Layer, Schema } from 'effect'
import { decodePluginConfig } from '@qualy/plugin-kit/config'
import { Yuan, yuanToMicros } from '@qualy/plugin-llm/server'

// How far the assistant goes on by itself after a message, before it says where
// things stand and leaves it to the person. That is a matter of what a
// deployment wants to spend, so it is the deployment's to say.

export const AssistantManifestConfig = Schema.Struct({
  turn: Schema.optional(
    Schema.Struct({
      /** how often it may ask a model in one turn */
      steps: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
      /**
       * What one turn may come to, in yuan at list price. A request is let
       * through against the most it could cost, a token for every byte, which
       * is 1.6 yuan for the longest conversation: much less than twice that
       * ends such a conversation after its first steps.
       */
      budget: Schema.optional(
        Yuan.check(
          Schema.makeFilter((amount) => yuanToMicros(amount) > 0n, { expected: 'more than 0' }),
        ),
      ),
    }),
  ),
})

export class AssistantConfig extends Context.Service<
  AssistantConfig,
  { readonly turn: { readonly steps: number; readonly budgetMicros: bigint } }
>()('@qualy/plugin-assistant/AssistantConfig') {}

export const config = (manifest: unknown): Layer.Layer<AssistantConfig, Schema.SchemaError> =>
  Layer.effect(
    AssistantConfig,
    Effect.map(decodePluginConfig(AssistantManifestConfig, manifest), ({ turn = {} }) => ({
      turn: { steps: turn.steps ?? 32, budgetMicros: yuanToMicros(turn.budget ?? '3') },
    })),
  )
