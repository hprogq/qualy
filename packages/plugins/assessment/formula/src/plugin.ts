import { Context } from 'effect'
import type { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { BadRequest } from '@qualy/api-kit/schema'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type {
  FormulaDraftConflict,
  FormulaDetailsConflict,
  FormulaFunctionArchived,
  FormulaSourceTooLarge,
  FormulaAuthoringBusy,
  FormulaFunctionNotFound,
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

// The caller must prove creation and each intervening automatic write
// with its own receipts. The library checks the saved history under lock.
// null means that the author must review the proposal instead.
export type AdvanceDraft = (
  input: {
    functionId: string
    baseRevision: number
    source: string
    tests: readonly DraftTest[]
    ref: string
  },
  as: Principal,
) => Effect.Effect<
  { functionId: string; draftRevision: number; name: string } | null,
  | AccessDenied
  | FormulaFunctionNotFound
  | FormulaFunctionArchived
  | FormulaDraftConflict
  | FormulaDetailsConflict
  | FormulaSourceTooLarge
  | FormulaTestsTooLarge
  | FormulaAuthoringBusy
>

/**
 * Formulas proposed by somebody other than the editor, put through the same
 * compiler and the same evaluator the editor's own try-run goes through.
 *
 * `evaluate` compiles a source, proves its
 * contract and runs the cases given, exactly as a draft tried from the
 * workbench is - and keeps nothing: no function is created, no draft is
 * written, and what it answers cannot be published.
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
 * `readDraft` is the editor's own read of an author's formula, asked of
 * the principal passed in: somebody else's formula reads as absent. A
 * neighbour may create a new private draft only at the author's request.
 * Only a private draft still on its original chain of automatic revisions
 * may advance without a new review in the author's editor.
 */
export class FormulaCandidates extends Context.Service<
  FormulaCandidates,
  {
    readonly search: (
      query: string,
      page: number,
      as: Principal,
    ) => Effect.Effect<
      {
        items: readonly {
          id: string
          name: string
          description: string | null
          status: string
          draftRevision: number
          latestVersionNo: number | null
        }[]
        page: number
        pageSize: number
        total: number
      },
      AccessDenied | BadRequest
    >
    readonly advanceDraft: AdvanceDraft
    readonly createDraft: (
      input: { name: string; source: string; tests: readonly DraftTest[] },
      as: Principal,
    ) => Effect.Effect<
      { functionId: string; draftRevision: number; name: string },
      AccessDenied | FormulaSourceTooLarge | FormulaTestsTooLarge | FormulaAuthoringBusy
    >
    readonly evaluate: (
      sourceTs: string,
      cases: readonly EvaluationCaseInput[],
      as: Principal,
    ) => Effect.Effect<
      DraftPreview & { readonly results: readonly EvaluatedCase[] },
      AccessDenied | DraftRefusal | FormulaTestsTooLarge | FormulaAuthoringBusy
    >
    /**
     * Saves over the revision a change was made from, and over no other: with
     * anything saved since, nothing happens. Whoever calls has the author's
     * word for it, and `ref` says in the draft's history where it came from.
     */
    readonly saveDraft: (
      input: {
        functionId: string
        baseRevision: number
        source: string
        tests: readonly DraftTest[]
        ref: string
      },
      as: Principal,
    ) => Effect.Effect<
      { functionId: string; draftRevision: number; name: string },
      | AccessDenied
      | FormulaFunctionNotFound
      | FormulaFunctionArchived
      | FormulaDraftConflict
      | FormulaDetailsConflict
      | FormulaSourceTooLarge
      | FormulaTestsTooLarge
      | FormulaAuthoringBusy
    >
    /**
     * Whether the author saved this very source as that revision, from what
     * `ref` names; `edited` when they settled its examples otherwise.
     */
    readonly savedFrom: (
      functionId: string,
      revision: number,
      ref: string,
      source: string,
      as: Principal,
    ) => Effect.Effect<{ readonly edited: boolean } | null>
    readonly readDraft: (
      functionId: string,
      as: Principal,
    ) => Effect.Effect<SavedDraft, AccessDenied | FormulaFunctionNotFound>
  }
>()('@qualy/plugin-assessment-formula/Candidates') {}
