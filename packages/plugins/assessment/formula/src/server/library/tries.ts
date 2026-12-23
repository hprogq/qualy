import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { SOURCE_LIMIT } from '@qualy/sandbox-rpc'
import type { NormalizedAtomicSchema, NormalizedInputSchema } from '@qualy/value-schema'
import { MAX_EVALUATION_CASES } from '../../evaluation-limits.ts'
import { FormulaSourceTooLarge, FormulaTestsTooLarge } from '../errors.ts'
import type { Authority } from './authority.ts'
import type { Compiler, PreparedFormula } from './compiler.ts'
import type { EvaluationCaseInput, Evaluator } from './evaluator.ts'
import { TESTS_LIMIT, testsTooLarge } from './limits.ts'

/** what a draft source compiles to, for screens: identity + contract */
export interface DraftPreview {
  readonly sourceSha256: string
  readonly contractSha256: string
  readonly inputSchema: NormalizedInputSchema
  readonly outputSchema: NormalizedAtomicSchema
}

const previewOf = (prepared: PreparedFormula): DraftPreview => ({
  sourceSha256: prepared.sourceSha256,
  contractSha256: prepared.contractSha256,
  inputSchema: prepared.inputSchema,
  outputSchema: prepared.outputSchema,
})

/** a source tried without keeping anything of it */
export const makeTries = (
  { requireAuthor, authoringRow }: Authority,
  { evaluateCases }: Evaluator,
  { prepare, dropTestFailure }: Compiler,
) => {
  // the language bridge's whole database need: the same gate every write
  // uses, projected down to the draft source
  const managedDraft = (tenantId: string, functionId: string, as: Principal) =>
    authoringRow(tenantId, functionId, as).pipe(
      Effect.map((row) => ({ draftSourceTs: row.draftSourceTs })),
    )

  // preview and try-runs speak about the CURRENT editor buffer, never the
  // persisted draft: they are side-effect-free authoring tools, gated by
  // the same manage semantics as every write, publishable by nothing
  const previewDraft = Effect.fn('FormulaLibrary.previewDraft')(function* (
    tenantId: string,
    functionId: string,
    sourceTs: string,
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    const prepared = yield* dropTestFailure(prepare(sourceTs))
    return previewOf(prepared)
  })

  const evaluateDraft = Effect.fn('FormulaLibrary.evaluateDraft')(function* (
    tenantId: string,
    functionId: string,
    sourceTs: string,
    cases: readonly EvaluationCaseInput[],
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    const prepared = yield* dropTestFailure(prepare(sourceTs))
    const evaluated = yield* evaluateCases(prepared, cases)
    return { ...previewOf(prepared), results: evaluated.results }
  })

  // a candidate is the editor buffer of nobody's formula: the try-run above
  // without the row, and with the ceilings a caller that never passed
  // through the api has not met yet
  const evaluateCandidate = Effect.fn('FormulaLibrary.evaluateCandidate')(function* (
    sourceTs: string,
    cases: readonly EvaluationCaseInput[],
    as: Principal,
  ) {
    yield* requireAuthor(as)
    if (cases.length > MAX_EVALUATION_CASES)
      return yield* Effect.die(
        new Error(`a candidate arrived with ${cases.length} cases, past ${MAX_EVALUATION_CASES}`),
      )
    if (Buffer.byteLength(sourceTs, 'utf8') > SOURCE_LIMIT)
      return yield* new FormulaSourceTooLarge({ limit: SOURCE_LIMIT })
    if (testsTooLarge(cases)) return yield* new FormulaTestsTooLarge({ limit: TESTS_LIMIT })
    const prepared = yield* dropTestFailure(prepare(sourceTs))
    const evaluated = yield* evaluateCases(prepared, cases)
    return { ...previewOf(prepared), results: evaluated.results }
  })

  return { managedDraft, previewDraft, evaluateDraft, evaluateCandidate }
}
