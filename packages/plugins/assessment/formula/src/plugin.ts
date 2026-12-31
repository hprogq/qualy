import { Context, type Effect } from 'effect'
import type { BadRequest } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaContent } from './content.ts'
import type { ExampleOutcome, FormulaExample } from './examples.ts'
import type { FormulaProblem } from './language/index.ts'
import type { FormulaLanguageDeclaration } from './language/plugin.ts'
import type { FormulaNotOffered } from './server/binding-catalog.ts'
import type {
  FormulaAuthoringBusy,
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaExamplesTooLarge,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaLanguageMissing,
  FormulaParametersInvalid,
  FormulaSourceTooLarge,
} from './server/errors.ts'
import type { FormulaLibrary } from './server/library.ts'
import type { GivenContent, GivenText } from './server/library/content.ts'
import type { TriedExample } from './server/library/proving.ts'

export { EXAMPLES_LIMIT } from './limits.ts'
export type { FormulaContent } from './content.ts'
export { passes } from './examples.ts'
export type { ExampleOutcome, ExampleReport, FormulaExample } from './examples.ts'
export type { FormulaProblem } from './language/index.ts'
export type { FormulaLanguageDeclaration } from './language/plugin.ts'
export type { GivenContent, GivenText } from './server/library/content.ts'
export type { TriedExample } from './server/library/proving.ts'
// the refusals of the face below, for a caller that tells them apart or
// stands one in for a test
export {
  FormulaAuthoringBusy,
  FormulaCompileUnavailable,
  FormulaExamplesTooLarge,
  FormulaFunctionNotFound,
  FormulaLanguageMissing,
  FormulaParametersInvalid,
  FormulaSourceFaulty,
  FormulaSourceTooLarge,
} from './server/errors.ts'
export { FormulaNotOffered, type NotOfferedReason } from './server/binding-catalog.ts'

// What this plugin lets another one do with a formula that is in nobody's
// library yet, with the draft of one that is, and with a published version
// somebody wants to score a question by.

/** an author's own formula as its draft was last saved */
export interface SavedDraft extends FormulaContent {
  readonly functionId: string
  readonly name: string
  readonly archived: boolean
  readonly draftRevision: number
  /** the newest published version's parameters, or null when none was published */
  readonly latestVersion: {
    readonly versionNo: number
    readonly parameters: NormalizedInputSchema
  } | null
}

/** a published version, as what a question is scored by */
export interface ScoringFormula {
  readonly functionId: string
  readonly name: string
  /** what its author says of how it calculates */
  readonly description: string | null
  readonly versionNo: number
  /** what it has to be told about a record */
  readonly parameters: NormalizedInputSchema
  /** what the scoring of a question says to be scored by it, for its caller to pass on unread */
  readonly calculator: { readonly ref: string; readonly config: unknown }
}

/** a formula compiled and tried, and kept nowhere */
export interface TriedFormula {
  readonly parameters: NormalizedInputSchema
  /** what its compiler has to say of a source it did take */
  readonly problems: readonly FormulaProblem[]
  /** what became of each example, in their order */
  readonly outcomes: readonly ExampleOutcome[]
}

/** a text as the author saved it over another state of the draft */
export interface SavedText {
  readonly parameters: NormalizedInputSchema
  readonly examples: readonly FormulaExample[]
  /** the state it was saved over; null where that is no longer kept */
  readonly before: {
    /** its text was this one already, so that the save was about its examples */
    readonly same: boolean
    readonly examples: readonly FormulaExample[]
  } | null
}

export interface WrittenDraft {
  readonly functionId: string
  readonly draftRevision: number
  readonly name: string
}

export type ContentRefusal =
  | FormulaSourceTooLarge
  | FormulaParametersInvalid
  | FormulaExamplesTooLarge
  /** it carries characters nothing can be kept with */
  | BadRequest

/** a draft worked out as it would be published, and what makes it so */
export type Publication = Effect.Success<ReturnType<FormulaLibrary['Service']['publication']>>
/** every reason a draft is not published */
export type PublishRefusal = Effect.Error<ReturnType<FormulaLibrary['Service']['publication']>>

/**
 * Formulas proposed by somebody other than the editor, put through the same
 * compiler and the same examples the library publishes by.
 *
 * `evaluate` compiles a formula and runs the examples given, exactly as a
 * draft about to be published is - and keeps nothing: no function is created,
 * no draft is written, and what it answers cannot be published.
 *
 * Whoever proposes the formula decides nothing about it. The authoring
 * capability is asked of the principal passed in, on every call, and the run
 * is counted against that person's own allowance: a plugin calling on
 * somebody's behalf gets no lane of its own into the compiler or the sandbox.
 *
 * `readDraft` is the editor's own read of an author's formula, asked of
 * the principal passed in: somebody else's formula reads as absent. A
 * neighbour creates a draft, saves over one, or publishes it only once its
 * author has agreed to exactly what is written.
 */
export class FormulaCandidates extends Context.Service<
  FormulaCandidates,
  {
    /** what a formula can be written in, each with all there is to know to write one */
    readonly languages: readonly FormulaLanguageDeclaration[]
    readonly search: (
      query: string,
      page: number,
      as: Principal,
    ) => Effect.Effect<
      {
        readonly items: readonly {
          readonly id: string
          readonly name: string
          readonly description: string | null
          readonly status: string
          readonly draftRevision: number
          readonly latestVersionNo: number | null
        }[]
        readonly page: number
        readonly pageSize: number
        readonly total: number
      },
      AccessDenied
    >
    readonly createDraft: (
      given: GivenContent & { readonly name: string },
      as: Principal,
    ) => Effect.Effect<
      WrittenDraft,
      AccessDenied | ContentRefusal | FormulaLanguageMissing | FormulaAuthoringBusy
    >
    readonly evaluate: (
      given: GivenText & {
        readonly language: string
        readonly examples: readonly TriedExample[]
      },
      as: Principal,
    ) => Effect.Effect<
      TriedFormula,
      BadRequest | Effect.Error<ReturnType<FormulaLibrary['Service']['evaluate']>>
    >
    /**
     * Saves over the revision a change was made from, and over no other: with
     * anything saved since, nothing happens. Whoever calls has the author's
     * word for it; the draft's history has a save of theirs like any other.
     */
    readonly saveDraft: (
      given: Omit<GivenContent, 'language'> & {
        readonly functionId: string
        readonly baseRevision: number
      },
      as: Principal,
    ) => Effect.Effect<
      WrittenDraft,
      | AccessDenied
      | ContentRefusal
      | FormulaFunctionNotFound
      | FormulaFunctionArchived
      | FormulaDraftConflict
      | FormulaDetailsConflict
      | FormulaAuthoringBusy
    >
    /**
     * What the author's next save after that revision holds, if its text is
     * this one, however it came to be; null where it is another or there is
     * none. A text said without its parameters is only looked at for its source.
     */
    readonly savedOver: (
      functionId: string,
      baseRevision: number,
      text: { readonly source: string; readonly parameters?: unknown },
      as: Principal,
    ) => Effect.Effect<SavedText | null>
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
      input: {
        readonly functionId: string
        readonly revision: number
        readonly name: string
        readonly notes: string | null
      },
      as: Principal,
    ) => Effect.Effect<Publication, PublishRefusal>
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
