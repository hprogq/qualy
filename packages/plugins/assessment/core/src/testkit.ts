/**
 * The test-assembly surface of this plugin, for suites in downstream
 * plugins that must drive a REAL assessment service - creating items,
 * auditing stored plans, reading frozen arithmetic - without this package
 * widening its production API. Never a production import: the repository's
 * testkit gate holds that line.
 */

import { assembledLayer } from '@qualy/api-kit/assembled'
import type { Contributed } from '@qualy/plugin-kit'
import { memoryBackend, storageOver, type MemoryBackend } from '@qualy/plugin-storage/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Clock, Effect, Layer } from 'effect'
import { effectiveState } from './phase/engine/queue.ts'
import { arrangementOf, toSnapshots } from './phase/plan.ts'
import { type AdviserRegistration, Advisers, bindAdvisers } from './advice/advice.ts'
import { Arrivals, type MaterialFollower } from './advice/arrivals.ts'
import {
  BasisCatalog,
  BasisChanges,
  type BasisFinder,
  BasisFinders,
  type BasisFollower,
  type BasisKeeper,
} from './advice/basis.ts'
import { claimsLayer } from './advice/reading.ts'
import {
  bindQuestionPartWriters,
  type QuestionPartKeeper,
  QuestionParts,
  QuestionPartWriters,
  type QuestionPartWriterRegistration,
} from './item/parts.ts'
import { bindQuestionNews, QuestionNews, type QuestionNewsRegistration } from './item/news.ts'
import {
  ItemTypeCatalog,
  KeptRoundCatalog,
  type KeptRoundsRegistration,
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
import { bindKeptRounds } from './statistics/kept.ts'
import { Assessment, serviceLayer } from './server/index.ts'

export { Assessment } from './server/index.ts'
export { roundHistoryLayer } from './history/service.ts'
export { scoringUsesLayer } from './server/scoring-uses.ts'
export { type PhaseSpecInput } from './phase/plan.ts'
export { frozenCalculatorOf } from './scoring/plan.ts'
export { fixedScoring } from './scoring/configuration.ts'
export { readScoringPlan } from './scoring/read-plan.ts'
export { auditStoredPlans } from './scoring/stored-plans.ts'
export { scaledAmount } from './scoring/builtins.ts'
export { constantDriver } from './item/constant.ts'
export { PRESET_REASONS } from './review/reasons.ts'

/** one phase given a time or relieved of it, with whatever else has not begun left as it is */
export const schedulePhase = (
  tenantId: string,
  batchId: string,
  phaseId: string,
  plannedEntryAt: number | null,
  as: Principal,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const plan = yield* assessment.getPlan(tenantId, batchId, as)
    const begun = effectiveState(toSnapshots(plan), yield* Clock.currentTimeMillis).index + 1
    return yield* assessment.arrangePhases(
      tenantId,
      batchId,
      {
        phases: plan.slice(begun).map((phase) => ({
          id: phase.id,
          plannedEntryAt: phase.id === phaseId ? plannedEntryAt : phase.plannedEntryAt,
        })),
        expected: arrangementOf(plan),
      },
      as,
    )
  })

const byKey = <K extends string, T extends { readonly [key in K]: string }>(
  key: K,
  all: readonly T[],
): ReadonlyMap<string, T> => new Map(all.map((one) => [one[key], one]))

/**
 * The assessment service over what another plugin adds to it, put together
 * the way the host does. The suite brings the rest: rbac, audit, a database
 * with every table, and whatever its calculators ask for.
 */
export const assessmentTestLayer = <
  C = never,
  P = never,
  K = never,
  A = never,
  W = never,
  N = never,
>({
  itemTypes,
  calculators = [],
  policies = [],
  kept = [],
  followers = [],
  basis = [],
  basisFinders = [],
  basisFollowers = [],
  advisers = [],
  parts = [],
  partWriters = [],
  news = [],
  files = memoryBackend(),
}: {
  readonly itemTypes: readonly ItemTypeDriver[]
  /** besides the ones this plugin has */
  readonly calculators?: readonly CalculatorRegistration<C>[]
  readonly policies?: readonly ScoringAuthoringPolicyRegistration<P>[]
  /** whoever keeps copies of the rounds */
  readonly kept?: readonly KeptRoundsRegistration<K>[]
  /** whoever is told of material as it comes */
  readonly followers?: readonly MaterialFollower[]
  readonly basis?: readonly BasisKeeper[]
  /** whoever looks the words of a claim up */
  readonly basisFinders?: readonly BasisFinder[]
  /** whoever is told when that changes */
  readonly basisFollowers?: readonly BasisFollower[]
  readonly advisers?: readonly AdviserRegistration<A>[]
  /** whoever keeps something of a question, and whoever takes it with the question */
  readonly parts?: readonly QuestionPartKeeper[]
  readonly partWriters?: readonly QuestionPartWriterRegistration<W>[]
  /** whoever knows of newer versions of what questions go by */
  readonly news?: readonly QuestionNewsRegistration<N>[]
  /** where uploads are kept, for a suite that has to put something in them */
  readonly files?: MemoryBackend
}) => {
  const contributed = <T>(values: readonly T[]): readonly Contributed<T>[] =>
    values.map((value) => ({ pluginId: '@qualy/plugin-under-test', value }))
  const installed: readonly CalculatorRegistration<C>[] = [...builtinCalculators, ...calculators]
  return Layer.effect(Advisers, bindAdvisers(contributed(advisers))).pipe(
    Layer.provideMerge(Layer.merge(serviceLayer, claimsLayer)),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.effect(ScoringRuntimeCatalog, bindScoringRuntimes(contributed(installed))),
        Layer.effect(ScoringAuthoringPolicyCatalog, bindAuthoringPolicies(contributed(policies))),
        Layer.effect(KeptRoundCatalog, bindKeptRounds(contributed(kept))),
        Layer.effect(QuestionPartWriters, bindQuestionPartWriters(contributed(partWriters))),
        Layer.effect(QuestionNews, bindQuestionNews(contributed(news))),
      ),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(ItemTypeCatalog, byKey('id', itemTypes)),
        Layer.succeed(ScoringDefinitionCatalog, {
          calculators: byKey('ref', installed),
          aggregators: byKey('ref', builtinAggregators),
        }),
        storageOver(files),
        assembledLayer,
        Layer.succeed(Arrivals, Arrivals.of_(followers)),
        Layer.succeed(BasisCatalog, BasisCatalog.of_(basis)),
        Layer.succeed(BasisFinders, BasisFinders.of_(basisFinders)),
        Layer.succeed(BasisChanges, BasisChanges.of_(basisFollowers)),
        Layer.succeed(QuestionParts, QuestionParts.of_(parts)),
      ),
    ),
  )
}
