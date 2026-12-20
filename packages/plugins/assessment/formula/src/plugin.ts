import { Context } from 'effect'
import type { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { FormulaAuthoringBusy, FormulaTestsTooLarge } from './server/errors.ts'
import type {
  DraftPreview,
  DraftRefusal,
  EvaluatedCase,
  EvaluationCaseInput,
} from './server/index.ts'

export { MAX_EVALUATION_CASES } from './evaluation-limits.ts'
// the refusals `evaluate` declares, for a caller that tells them apart or
// stands one in for a test
export {
  FormulaAuthoringBusy,
  FormulaBundleFailed,
  FormulaCompileUnavailable,
  FormulaContractInvalid,
  FormulaExecutionLimitExceeded,
  FormulaSourceRefused,
  FormulaSourceTooLarge,
  FormulaTestsTooLarge,
  FormulaTypecheckFailed,
} from './server/errors.ts'
export type { DraftPreview, DraftRefusal, EvaluatedCase, EvaluationCaseInput }

// What this plugin lets another one do with a formula that is in nobody's
// library yet.

/**
 * Formulas proposed by somebody other than the editor, put through the same
 * compiler and the same evaluator the editor's own try-run goes through.
 *
 * One act and nothing more. `evaluate` compiles a source, proves its
 * contract and runs the cases given, exactly as a draft tried from the
 * workbench is - and keeps nothing: no function is created, no draft is
 * written, and what it answers cannot be published. A candidate becomes a
 * formula only when its author saves it into their own library and
 * publishes it there, by the roads that already exist.
 *
 * Whoever proposes the source decides nothing about it. The authoring
 * capability is asked of the principal passed in, on every call, and the run
 * is counted against that person's own allowance: a plugin calling on
 * somebody's behalf gets no lane of its own into the compiler or the sandbox.
 *
 * A case without an expectation ran and proves nothing; only a case whose
 * `passed` is true was checked. More than `MAX_EVALUATION_CASES` cases is a
 * defect in the caller rather than a refusal: bound what is sent by it.
 */
export class FormulaCandidates extends Context.Service<
  FormulaCandidates,
  {
    readonly evaluate: (
      sourceTs: string,
      cases: readonly EvaluationCaseInput[],
      as: Principal,
    ) => Effect.Effect<
      DraftPreview & { readonly results: readonly EvaluatedCase[] },
      AccessDenied | DraftRefusal | FormulaTestsTooLarge | FormulaAuthoringBusy
    >
  }
>()('@qualy/plugin-assessment-formula/Candidates') {}
