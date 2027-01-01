import { Cause, Option } from 'effect'
import {
  LlmProviderFailed,
  LlmRefused,
  type LlmError,
  type LlmFailureKind,
  type LlmRefusedReason,
} from '@qualy/plugin-llm/server'
import type { Broken } from '../view.ts'
import type { Cut } from './prompt.ts'

// How a turn ends when its model did not end it (docs/architecture/assistant.md, 5).
//
// Cut short, there is still a model to close it, and that is all its reader
// sees. Broken off, there is none, and they are told as much of it as they can
// do something about. What it was exactly stays on record with the turn, for
// whoever runs this.

/** what ends the work of a turn and leaves a model that can still close it */
export const cutBy = (error: LlmError): Cut | undefined =>
  error instanceof LlmRefused && error.reason === 'run-budget'
    ? 'budget'
    : error instanceof LlmProviderFailed && error.kind === 'incomplete'
      ? 'unusable'
      : undefined

/** what broke a turn off, as it is put on record */
export const failureCode = (cause: Cause.Cause<unknown>): string => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause))
  if (error instanceof LlmRefused) return error.reason
  if (error instanceof LlmProviderFailed) return error.kind
  return error instanceof Error && '_tag' in error ? String(error._tag) : 'interrupted'
}

/** on record for a turn whose answer may not be kept: an ability in it was closed while it was written */
export const DISCARDED = 'LLM_RESULT_DISCARDED'
/** on record for a turn that waited for a permission which cannot be given any more */
export const LAPSED = 'capability-unavailable'
const TOLD: { readonly [code: string]: Broken } & Record<
  LlmRefusedReason | LlmFailureKind,
  Broken
> = {
  ASSISTANT_CONVERSATION_FULL: 'full',
  [LAPSED]: 'changed',
  [DISCARDED]: 'changed',
  'tenant-disabled': 'changed',
  'needs-confirmation': 'changed',
  'step-unconfirmed': 'changed',
  'no-basis': 'changed',
  unconfigured: 'unavailable',
  'not-permitted': 'unavailable',
  'tenant-budget': 'unavailable',
  'person-budget': 'spent',
  'call-budget': 'unavailable',
  'input-rejected': 'unavailable',
  rejected: 'unavailable',
  'run-budget': 'failed',
  busy: 'failed',
  'rate-limited': 'failed',
  'provider-error': 'failed',
  unreachable: 'failed',
  incomplete: 'failed',
}
/** on record for a turn whose model had the last word because there was no room for more */
export const ROOM: Cut = 'room'
/** what its reader is told; without a code they stopped it themselves */
export const brokenBy = (code: string | null): Broken =>
  code === null ? 'stopped' : (TOLD[code] ?? 'failed')
