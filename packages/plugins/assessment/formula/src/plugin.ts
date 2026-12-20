import { Context } from 'effect'
import type { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type {
  FormulaAuthoringBusy,
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaSourceTooLarge,
  FormulaTestsTooLarge,
} from './server/errors.ts'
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
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaExecutionLimitExceeded,
  FormulaSourceRefused,
  FormulaSourceTooLarge,
  FormulaTestsTooLarge,
  FormulaTypecheckFailed,
} from './server/errors.ts'
export type { DraftPreview, DraftRefusal, EvaluatedCase, EvaluationCaseInput }

// What this plugin lets another one do with a formula that is in nobody's
// library yet, and with the draft of one that is.

/** one saved test of a draft: a named input and the amount it must come to */
export interface DraftTest {
  readonly name: string
  readonly input: unknown
  readonly expected: string
}

/** an author's own formula as its draft was last saved */
export interface SavedDraft {
  readonly functionId: string
  readonly name: string
  readonly archived: boolean
  readonly draftRevision: number
  readonly draftSourceTs: string
  readonly draftTests: readonly DraftTest[]
  /** the newest published version's contract, or null when none was published */
  readonly latestVersion: {
    readonly versionNo: number
    readonly contractSha256: string
    readonly inputSchema: DraftPreview['inputSchema']
    readonly outputSchema: DraftPreview['outputSchema']
  } | null
}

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
 *
 * `readDraft` and `saveDraft` are the editor's own read and save of an
 * author's formula, asked of the principal passed in: somebody else's
 * formula reads as absent, and a save names the draft revision it was made
 * from, so it never writes over one saved since. What is saved stays a
 * draft; publishing is the author's, in the editor.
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
    readonly readDraft: (
      functionId: string,
      as: Principal,
    ) => Effect.Effect<SavedDraft, AccessDenied | FormulaFunctionNotFound>
    readonly saveDraft: (
      functionId: string,
      save: {
        readonly expectedDraftRevision: number
        readonly sourceTs: string
        /** the draft's tests, when they are to be replaced too */
        readonly tests?: readonly DraftTest[] | undefined
      },
      as: Principal,
    ) => Effect.Effect<
      { readonly draftRevision: number },
      | AccessDenied
      | FormulaFunctionNotFound
      | FormulaFunctionArchived
      | FormulaDraftConflict
      | FormulaDetailsConflict
      | FormulaSourceTooLarge
      | FormulaTestsTooLarge
      | FormulaAuthoringBusy
    >
  }
>()('@qualy/plugin-assessment-formula/Candidates') {}
