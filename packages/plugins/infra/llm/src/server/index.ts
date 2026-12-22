// The gateway's service surface: what a business plugin asks for a model
// through, and what it may be told instead.

export {
  Llm,
  type Availability,
  type GenerateObjectRequest,
  type GenerateObjectResult,
  type LlmService,
  type PurposeRequest,
} from './service.ts'
export { LlmConfig, yuanToMicros } from './config.ts'
export type { TokenUsage } from './cost.ts'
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
export { sensitiveIn, type Sensitive } from './sensitive.ts'
