import { Effect, Layer } from 'effect'
import { UiContributions } from '@qualy/plugin-ui-registry/service'
import { FeatureCatalog, serviceIn } from '../plugin.ts'
import { LlmFeatures } from './features.ts'

/** what stands under the service's permission is shown to everybody where it is open to everybody */
export const openingLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const root = serviceIn(yield* FeatureCatalog)
    const { enters } = yield* LlmFeatures
    if (root) yield* (yield* UiContributions).admit(root.permission, enters)
  }),
)
