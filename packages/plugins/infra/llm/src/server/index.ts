// The gateway's service surface: what a business plugin asks for a model
// through, and what it may be told instead.

export {
  Llm,
  type Answered,
  type AskedFor,
  type Embedded,
  type EmbedRequest,
  type GenerateObjectRequest,
  type GenerateObjectResult,
  type GenerateTextRequest,
  type LlmService,
  type Ranked,
  type RankRequest,
} from './service.ts'
export { LlmConfig, type LlmSettings, Credits, creditMicros } from './config.ts'
export type { TokenUsage } from './cost.ts'
export { outcomeOf, type Outcome } from './outcomes.ts'
export {
  LlmOutputInvalid,
  LlmProviderFailed,
  LlmRefused,
  LlmResultDiscarded,
  type LlmError,
  type LlmFailureKind,
  type LlmRefusedReason,
} from '../errors.ts'
export type { DataClass } from '../profiles.ts'
export { LlmFeatures, type AbilityState } from './features.ts'
export { callsOf, type CallRecord } from './db.ts'
