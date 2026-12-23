/**
 * The test-assembly surface of this plugin, for suites in downstream
 * plugins that must drive a REAL assessment service - creating items,
 * auditing stored plans, reading frozen arithmetic - without this package
 * widening its production API. Explicit re-exports only, and never a
 * production import: the repository's testkit gate holds that line.
 */

export { Assessment, serviceLayer, type PhaseSpecInput } from './server/index.ts'
export { frozenCalculatorOf } from './scoring/plan.ts'
export { fixedScoring } from './scoring/configuration.ts'
export { readScoringPlan } from './scoring/read-plan.ts'
export { auditStoredPlans } from './scoring/stored-plans.ts'
export { builtinAggregators, builtinCalculators, scaledAmount } from './scoring/builtins.ts'
export { constantDriver } from './item/constant.ts'
export { scoringRuntimeProvider } from './scoring/runtime-provider.ts'
export { scoringAuthoringPolicyProvider } from './scoring/authoring-policy-provider.ts'
