import { Context } from 'effect'
import type { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { BadRequest } from '@qualy/api-kit/schema'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaNotOffered } from './server/binding-catalog.ts'
import type {
  FormulaDraftConflict,
  FormulaDetailsConflict,
  FormulaFunctionArchived,
  FormulaSourceTooLarge,
  FormulaAuthoringBusy,
  FormulaFunctionNotFound,
  FormulaTestsTooLarge,
} from './server/errors.ts'
import type { CompileRefusal, DraftRefusal } from './server/library/compiler.ts'
import type { EvaluatedCase, EvaluationCaseInput } from './server/library/evaluator.ts'
import type { Publication, PublishRefusal } from './server/library/publication.ts'
import type { DraftPreview } from './server/library/tries.ts'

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
export { FormulaNotOffered, type NotOfferedReason } from './server/binding-catalog.ts'
export type {
  CompileRefusal,
  DraftPreview,
  DraftRefusal,
  EvaluatedCase,
  EvaluationCaseInput,
  Publication,
  PublishRefusal,
}

// What this plugin lets another one do with a formula that is in nobody's
// library yet, with the draft of one that is, and with a published version
// somebody wants to score a question by.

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

/** a published version, as what a question is scored by */
export interface ScoringFormula {
  readonly functionId: string
  readonly name: string
  readonly versionNo: number
  /** what it has to be told about a record */
  readonly inputSchema: NormalizedInputSchema
  /** what the scoring of a question says to be scored by it, for its caller to pass on unread */
  readonly calculator: { readonly ref: string; readonly config: unknown }
}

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
 * neighbour creates a draft, saves over one, or publishes it only once its
 * author has agreed to exactly what is written.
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
    /**
     * The draft as it would be published: compiled, its examples run, every
     * reason against it given, and nothing written. Its `write` is what makes
     * it so, and an official version cannot be taken back.
     */
    readonly publication: (
      input: { functionId: string; revision: number; name: string; notes: string | null },
      as: Principal,
    ) => Effect.Effect<Publication, PublishRefusal | CompileRefusal | FormulaAuthoringBusy>
    /**
     * What an author may point a question at by one of their formulas: the
     * version of that number, or the newest. Asks for no authoring
     * capability, as binding does not: whether somebody may set up a question
     * is the round's to say.
     */
    readonly bindable: (
      functionId: string,
      versionNo: number | undefined,
      as: Principal,
    ) => Effect.Effect<ScoringFormula, FormulaNotOffered>
    /**
     * The formula a question is scored by, whoever wrote it and whatever
     * became of it since; null for one that is scored another way. `own` says
     * whether this person could point a question at it afresh.
     */
    readonly bound: (
      calculator: { readonly ref: string; readonly config: unknown },
      as: Principal,
    ) => Effect.Effect<(ScoringFormula & { readonly own: boolean }) | null>
  }
>()('@qualy/plugin-assessment-formula/Candidates') {}
