/**
 * The test-assembly surface of this plugin, for suites in downstream
 * plugins that must drive a REAL assessment service - creating items,
 * auditing stored plans, reading frozen arithmetic - without this package
 * widening its production API. Never a production import: the repository's
 * testkit gate holds that line.
 */

import { assembledLayer } from '@qualy/api-kit/assembled'
import type { Contributed } from '@qualy/plugin-kit'
import { memoryBackend, storageOver } from '@qualy/plugin-storage/testkit'
import { Layer } from 'effect'
import {
  ItemTypeCatalog,
  ScoringAuthoringPolicyCatalog,
  ScoringDefinitionCatalog,
  ScoringRuntimeCatalog,
  type CalculatorRegistration,
  type ItemTypeDriver,
  type ScoringAuthoringPolicyRegistration,
} from './plugin.ts'
import { bindAuthoringPolicies } from './scoring/authoring-policy-provider.ts'
import { builtinAggregators, builtinCalculators } from './scoring/builtins.ts'
import { bindScoringRuntimes } from './scoring/runtime-provider.ts'
import { serviceLayer } from './server/index.ts'

export { Assessment, serviceLayer, type PhaseSpecInput } from './server/index.ts'
export { frozenCalculatorOf } from './scoring/plan.ts'
export { fixedScoring } from './scoring/configuration.ts'
export { readScoringPlan } from './scoring/read-plan.ts'
export { auditStoredPlans } from './scoring/stored-plans.ts'
export { builtinAggregators, builtinCalculators, scaledAmount } from './scoring/builtins.ts'
export { constantDriver } from './item/constant.ts'
export { scoringRuntimeProvider } from './scoring/runtime-provider.ts'
export { scoringAuthoringPolicyProvider } from './scoring/authoring-policy-provider.ts'

const byKey = <K extends string, T extends { readonly [key in K]: string }>(
  key: K,
  all: readonly T[],
): ReadonlyMap<string, T> => new Map(all.map((one) => [one[key], one]))

/**
 * The assessment service over what another plugin adds to it, put together
 * the way the host does. The suite brings the rest: rbac, audit, a database
 * with every table, and whatever its calculators ask for.
 */
export const assessmentTestLayer = <C = never, P = never>({
  itemTypes,
  calculators = [],
  policies = [],
}: {
  readonly itemTypes: readonly ItemTypeDriver[]
  /** besides the ones this plugin has */
  readonly calculators?: readonly CalculatorRegistration<C>[]
  readonly policies?: readonly ScoringAuthoringPolicyRegistration<P>[]
}) => {
  const contributed = <T>(values: readonly T[]): readonly Contributed<T>[] =>
    values.map((value) => ({ pluginId: '@qualy/plugin-under-test', value }))
  const installed: readonly CalculatorRegistration<C>[] = [...builtinCalculators, ...calculators]
  return serviceLayer.pipe(
    Layer.provideMerge(
      Layer.merge(
        Layer.effect(ScoringRuntimeCatalog, bindScoringRuntimes(contributed(installed))),
        Layer.effect(ScoringAuthoringPolicyCatalog, bindAuthoringPolicies(contributed(policies))),
      ),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(ItemTypeCatalog, byKey('id', itemTypes)),
        Layer.succeed(ScoringDefinitionCatalog, {
          calculators: byKey('ref', installed),
          aggregators: byKey('ref', builtinAggregators),
        }),
        storageOver(memoryBackend()),
        assembledLayer,
      ),
    ),
  )
}
