import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import {
  BadRequest,
  boundedText,
  expectedVersion,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  positiveIntParam,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { LanguageAnswer, LanguageQuestion } from '@qualy/sandbox/language'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { EXAMPLES_LIMIT, SOURCE_LIMIT } from './limits.ts'
import {
  FormulaAuthoringBusy,
  FormulaCompileUnavailable,
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaDraftRevisionNotFound,
  FormulaExamplesFailed,
  FormulaExamplesTooLarge,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaFunctionPublished,
  FormulaHelpUnavailable,
  FormulaLanguageMissing,
  FormulaParametersInvalid,
  FormulaReleaseNameTaken,
  FormulaSharingConflict,
  FormulaSourceFaulty,
  FormulaSourceTooLarge,
  FormulaTemplateNotFound,
  FormulaVersionInfoConflict,
  FormulaVersionNotFound,
  FormulaVersionUnchanged,
} from './server/errors.ts'
import type { FormulaChanges } from './changes.ts'
import { exampleOutcome, exampleReport, formulaProblems } from './wire.ts'

/**
 * Every identifier this contract names addresses a uuid column.
 *
 * Accepting any short string meant a malformed one travelled all the way to
 * PostgreSQL, which refuses it as a syntax error - a defect, answered 500,
 * for what is simply a request naming something that cannot exist.
 */
const id = uuidInput

/** a formula as somebody writes it; its bytes are counted again where it is kept */
const sourceText = boundedText(SOURCE_LIMIT)

/**
 * Parameters as they arrive are anything at all: what is wrong with them is an
 * answer of its own, which says where. As they leave they are what the library
 * keeps, and it keeps no others.
 */
const givenParameters = Schema.Unknown
const parametersView = Schema.Unknown as unknown as Schema.Codec<NormalizedInputSchema>

const languageId = Schema.String.check(Schema.isMaxLength(32))

/** one authored example: named input, expected canonical amount */
const formulaExample = Schema.Struct({
  name: trimmedName(100),
  input: Schema.Unknown,
  expected: boundedText(63),
})
const formulaExamples = Schema.Array(formulaExample).check(Schema.isMaxLength(EXAMPLES_LIMIT))

/** a formula whole, wherever it is kept */
const contentView = Schema.Struct({
  /** the id of what it is written in; whether this release still has it is another matter */
  language: Schema.String,
  source: Schema.String,
  parameters: parametersView,
  examples: Schema.Array(
    Schema.Struct({ name: Schema.String, input: Schema.Unknown, expected: Schema.String }),
  ),
})

const functionView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  /** the author, and the only person who may edit it */
  authorUserId: Schema.String,
  status: Schema.Literals(['active', 'archived']),
  draftRevision: Schema.Number,
  /** what the name and the description are at; every rewrite of them carries
   *  the one it read, so two windows cannot overwrite each other */
  detailsRevision: Schema.Number,
  latestVersionNo: Schema.NullOr(Schema.Number),
  /** what the latest publication was called; null before any */
  latestReleaseName: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
})

const functionDetail = Schema.Struct({ ...functionView.fields, draft: contentView })

/** a formula among the others of its author */
const listedFunction = Schema.Struct({
  ...functionView.fields,
  parameters: parametersView,
  /** how the draft stands against what was last published */
  standing: Schema.Literals(['unpublished', 'ahead', 'same']),
  uses: Schema.Struct({
    /** the questions scored by any of its versions */
    count: Schema.Number,
    /** what the first of them are called, in the rounds this reader may open */
    names: Schema.Array(Schema.String),
  }),
})
export type ListedFormula = typeof listedFunction.Type

/** a formula with the draft it is at, as its author's page reads it */
export type FormulaDetail = typeof functionDetail.Type

const versionView = Schema.Struct({
  versionId: Schema.String,
  /** the internal order of publication; a screen shows the name */
  versionNo: Schema.Number,
  releaseName: Schema.String,
  releaseNotes: Schema.NullOr(Schema.String),
  /** what the name and the notes were when read; every rewrite of them
   *  carries the one it read, so two windows cannot overwrite each other */
  metadataRevision: Schema.Number,
  publishedBy: Schema.String,
  /** null when the publisher's row is gone; a version does not depend on it */
  publishedByName: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
  /** how many units it is offered to; only where a screen lists versions */
  sharedCount: Schema.optional(Schema.Number),
  /** and how many questions are scored by it */
  usedCount: Schema.optional(Schema.Number),
})
export type FormulaVersionView = typeof versionView.Type

/**
 * One published version of one function, as its address names it. The number
 * is held to the int4 column it is looked up in: `/versions/3000000000` was a
 * database error, answered 500.
 */
const versionParams = Schema.Struct({ functionId: id, versionNo: positiveIntParam })

const versionDetail = Schema.Struct({
  ...versionView.fields,
  ...contentView.fields,
  contentSha256: Schema.String,
  /**
   * What it was compiled to, in base64: the very program that scores by this
   * version, for a page to try it with.
   */
  program: Schema.String,
  programSha256: Schema.String,
  /** what compiled it, in the words of the language it is written in */
  toolchain: Schema.Record(Schema.String, Schema.String),
  exampleReport: Schema.Array(exampleReport),
  /** when the name or the notes were last rewritten, and by whom; null
   *  while they still read as the publisher first wrote them */
  metadataUpdatedAt: Schema.NullOr(Schema.String),
  metadataUpdatedBy: Schema.NullOr(Schema.String),
  metadataUpdatedByName: Schema.NullOr(Schema.String),
})

/** a published version whole, as the page that shows it reads it */
export type FormulaVersionDetail = typeof versionDetail.Type

/** where a draft revision came from, as a screen needs to say it */
const revisionOrigin = Schema.Literals([
  'created',
  'saved',
  'restored-from-version',
  'restored-from-draft',
  'copied-from-template',
])

/** one saved state of the draft, as the history list shows it */
const draftRevisionView = Schema.Struct({
  revisionNo: Schema.Number,
  origin: revisionOrigin,
  savedBy: Schema.String,
  savedByName: Schema.NullOr(Schema.String),
  savedAt: Schema.String,
  /** the publication of this function it was restored from */
  sourceVersion: Schema.NullOr(
    Schema.Struct({ versionNo: Schema.Number, releaseName: Schema.String }),
  ),
  /** the revision of this function it was restored from */
  sourceDraftRevisionNo: Schema.NullOr(Schema.Number),
})

const tally = Schema.Struct({
  added: Schema.Number,
  changed: Schema.Number,
  removed: Schema.Number,
})
const changesView = Schema.Struct({
  code: Schema.Number,
  parameters: tally,
  parametersMoved: Schema.Boolean,
  examples: tally,
}) satisfies Schema.Schema<FormulaChanges>

/** one saved state in the history of a formula, with what was published from it */
const historyEntry = Schema.Struct({
  ...draftRevisionView.fields,
  /** against the state before it; null for the first there is */
  changes: Schema.NullOr(changesView),
  versions: Schema.Array(versionView),
})
export type FormulaHistoryEntry = typeof historyEntry.Type

/** a question scored by one of the versions, in a round this reader may open */
const useView = Schema.Struct({
  versionNo: Schema.Number,
  releaseName: Schema.String,
  batch: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    status: Schema.Literals(['draft', 'active', 'archived']),
  }),
  item: Schema.Struct({ id: Schema.String, title: Schema.String }),
})
export type FormulaUse = typeof useView.Type

const draftRevisionDetail = Schema.Struct({ ...draftRevisionView.fields, ...contentView.fields })
export type FormulaRevisionDetail = typeof draftRevisionDetail.Type

/** one template as a library row shows it: never the program, never the source */
const templateSummary = Schema.Struct({
  versionId: Schema.String,
  functionId: Schema.String,
  functionName: Schema.String,
  description: Schema.NullOr(Schema.String),
  versionNo: Schema.Number,
  releaseName: Schema.String,
  publishedAt: Schema.String,
  authorUserId: Schema.String,
  /** null when the author's row is gone; a template does not depend on it */
  authorName: Schema.NullOr(Schema.String),
  parameters: parametersView,
  sourceStatus: Schema.Literals(['active', 'archived']),
})

/**
 * One template as its own page shows it.
 *
 * The source and the examples ride along, and the program does not.
 * Somebody who may see this may copy it, and a copy hands them the source
 * anyway - so showing it grants no reach they did not already have, while a
 * page that showed only the summary would leave a reader deciding whether to
 * copy something they cannot look at.
 */
const templateDetail = Schema.Struct({
  ...templateSummary.fields,
  ...contentView.fields,
  releaseNotes: Schema.NullOr(Schema.String),
  /** the newest version of it this reader is offered, which may be another */
  newestVersionNo: Schema.Number,
  /** how many of its versions they are offered */
  versionCount: Schema.Number,
  /** how many formulas of theirs were started from it, whichever version */
  copyCount: Schema.Number,
})
export type FormulaTemplate = typeof templateSummary.Type
export type FormulaTemplateDetail = typeof templateDetail.Type

/** one version of a formula somebody offers */
const templateVersion = Schema.Struct({
  versionId: Schema.String,
  versionNo: Schema.Number,
  releaseName: Schema.String,
  releaseNotes: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
})
export type FormulaTemplateVersion = typeof templateVersion.Type

/** a formula of the reader's own that was started from it */
const templateCopy = Schema.Struct({
  functionId: Schema.String,
  name: Schema.String,
  status: Schema.Literals(['active', 'archived']),
  /** the version it was started from, whether or not it is still offered */
  versionNo: Schema.Number,
  releaseName: Schema.String,
})
export type FormulaTemplateCopy = typeof templateCopy.Type

/** a published version's audience, and what it looked like when read */
const versionSharing = Schema.Struct({
  scopes: Schema.Array(Schema.Struct({ orgNodeId: Schema.String, name: Schema.String })),
  token: Schema.String,
})

/** one published version as a chooser shows it */
const bindingOptionView = Schema.Struct({
  versionId: Schema.String,
  functionId: Schema.String,
  functionName: Schema.String,
  /** what the author wrote under the name; the question editor shows it */
  functionDescription: Schema.NullOr(Schema.String),
  versionNo: Schema.Number,
  releaseName: Schema.String,
  /** what the author said this publication changed */
  releaseNotes: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
  /** what it has to be told about a record; its titles are read in the reader's locale */
  parameters: parametersView,
})

const boundFormulaView = Schema.Struct({
  itemId: Schema.String,
  versionId: Schema.String,
  functionId: Schema.String,
  functionName: Schema.String,
  functionDescription: Schema.NullOr(Schema.String),
  versionNo: Schema.Number,
  releaseName: Schema.String,
  releaseNotes: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
  /** the newest version, where that is a later one the reader may have the question go by */
  later: Schema.NullOr(
    Schema.Struct({
      versionId: Schema.String,
      versionNo: Schema.Number,
      releaseName: Schema.String,
    }),
  ),
})

export const formulaApiGroup = HttpApiGroup.make('assessmentFormula')
  .add(
    HttpApiEndpoint.get('listFormulaFunctions', '/assessment/formula-functions', {
      query: Schema.Struct({
        ...numberedPageQuery,
        search: Schema.optional(boundedText(200)),
        /** only the ones in use, or only the ones put away; both unless it says */
        status: Schema.optional(Schema.Literals(['active', 'archived'])),
      }),
      success: numberedPageOf(listedFunction),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    /**
     * The formula versions this batch may newly bind, and what it is bound
     * to today.
     *
     * Two different questions, so two fields. The page answers current
     * POLICY - is this version one of the caller's own, and is its function
     * live - and says nothing about whether the version can still be run by
     * this build; that is the runtime store's answer, and finally the
     * save's. The current binding is history rather than an option: a
     * question keeps showing what it is bound to however its function or
     * owner has changed, and the server derives it from the question's own
     * frozen plan rather than taking a version id from the caller.
     */
    HttpApiEndpoint.get(
      'listFormulaBindingOptions',
      '/assessment/batches/:batchId/formula-binding-options',
      {
        params: Schema.Struct({ batchId: id }),
        query: Schema.Struct({ ...pageQuery, itemId: Schema.optional(id) }),
        success: Schema.Struct({
          items: Schema.Array(bindingOptionView),
          nextCursor: Schema.NullOr(Schema.String),
          current: Schema.NullOr(
            Schema.Struct({
              ...bindingOptionView.fields,
              /** whether the same version could still be bound afresh - a
               *  policy snapshot, never a promise that it will run */
              bindableForNew: Schema.Boolean,
            }),
          ),
        }),
        error: [BadRequest, AccessDenied, BatchNotFound],
      },
    ).middleware(Authenticated),
  )
  .add(
    // what the questions of a round are scored by, each formula by its name
    HttpApiEndpoint.get('listRoundFormulas', '/assessment/batches/:batchId/formulas', {
      params: Schema.Struct({ batchId: id }),
      success: Schema.Struct({ questions: Schema.Array(boundFormulaView) }),
      error: [AccessDenied, BatchNotFound],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('createFormulaFunction', '/assessment/formula-functions', {
      payload: Schema.Struct({
        name: trimmedName(255),
        description: Schema.optional(boundedText(2000)),
        /** what it is going to be written in, which it stays for good */
        language: languageId,
      }),
      success: Schema.Struct({ function: functionDetail }),
      error: [FormulaLanguageMissing, FormulaAuthoringBusy, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // Help with a text while somebody writes it, saved or not: what may come
    // next, what a word means, where it comes from. It is asked of the
    // language and of no formula in particular, and an answer is only ever a
    // help: what the compiler says of a text is worked out on the page.
    HttpApiEndpoint.post(
      'askFormulaLanguage',
      '/assessment/formula-languages/:language/questions',
      {
        params: Schema.Struct({ language: languageId }),
        payload: Schema.Struct({
          source: sourceText,
          parameters: givenParameters,
          question: LanguageQuestion,
        }),
        success: LanguageAnswer,
        error: [
          FormulaSourceTooLarge,
          FormulaParametersInvalid,
          FormulaLanguageMissing,
          FormulaHelpUnavailable,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    // A text compiled and run on what it is told, and nothing of it kept. A
    // page does this by itself with the very same compiler; it is asked for
    // where the browser runs no programs, or the compiler could not be had.
    HttpApiEndpoint.post('tryFormula', '/assessment/formula-languages/:language/trials', {
      params: Schema.Struct({ language: languageId }),
      payload: Schema.Struct({
        source: sourceText,
        parameters: givenParameters,
        examples: Schema.Array(
          Schema.Struct({
            input: Schema.Unknown,
            expected: Schema.optionalKey(boundedText(63)),
          }),
        ).check(Schema.isMaxLength(EXAMPLES_LIMIT)),
      }),
      success: Schema.Struct({
        problems: formulaProblems,
        /** what became of each, in their order; null where the source is no formula */
        outcomes: Schema.NullOr(Schema.Array(exampleOutcome)),
      }),
      error: [
        FormulaSourceTooLarge,
        FormulaParametersInvalid,
        FormulaExamplesTooLarge,
        FormulaLanguageMissing,
        FormulaCompileUnavailable,
        FormulaAuthoringBusy,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getFormulaFunction', '/assessment/formula-functions/:functionId', {
      params: Schema.Struct({ functionId: id }),
      success: Schema.Struct({
        function: functionDetail,
        versionCount: Schema.Number,
        /**
         * Where this draft was forked from, if it was.
         *
         * On the response rather than inside `functionDetail`, which every
         * write path also answers with: provenance is a projection of how
         * this function came to exist, not part of the mutable row, and
         * putting it there would make a rename carry it too. Read without
         * asking whether the source is still a template - withdrawing an
         * offer must not disturb somebody's own copy.
         */
        copiedFrom: Schema.NullOr(
          Schema.Struct({
            versionId: Schema.String,
            versionNo: Schema.Number,
            functionName: Schema.String,
            releaseName: Schema.String,
          }),
        ),
      }),
      error: [FormulaFunctionNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.patch('updateFormulaDraft', '/assessment/formula-functions/:functionId', {
      params: Schema.Struct({ functionId: id }),
      payload: Schema.Struct({
        expectedDraftRevision: expectedVersion,
        /** required alongside a name or a description: they are their own
         *  fact, with their own token, and the draft's says nothing about them */
        expectedDetailsRevision: Schema.optional(expectedVersion),
        name: Schema.optional(trimmedName(255)),
        description: Schema.optional(Schema.NullOr(boundedText(2000))),
        /** the whole of what is written, in the language it is written in already */
        draft: Schema.optional(
          Schema.Struct({
            source: sourceText,
            parameters: givenParameters,
            examples: formulaExamples,
          }),
        ),
      }),
      success: Schema.Struct({ function: functionDetail }),
      error: [
        FormulaFunctionNotFound,
        FormulaFunctionArchived,
        FormulaDraftConflict,
        FormulaDetailsConflict,
        FormulaSourceTooLarge,
        FormulaParametersInvalid,
        FormulaExamplesTooLarge,
        FormulaAuthoringBusy,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get(
      'listFormulaVersions',
      '/assessment/formula-functions/:functionId/versions',
      {
        params: Schema.Struct({ functionId: id }),
        query: Schema.Struct({ ...numberedPageQuery }),
        success: numberedPageOf(versionView),
        error: [FormulaFunctionNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    // what became of it, newest first: every saved state that is kept, what
    // it changed in the one before, and what was published from it
    HttpApiEndpoint.get('listFormulaHistory', '/assessment/formula-functions/:functionId/history', {
      params: Schema.Struct({ functionId: id }),
      query: Schema.Struct(pageQuery),
      success: pageOf(historyEntry),
      error: [BadRequest, FormulaFunctionNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // the questions scored by it, or by one of its versions
    HttpApiEndpoint.get('listFormulaUses', '/assessment/formula-functions/:functionId/uses', {
      params: Schema.Struct({ functionId: id }),
      query: Schema.Struct({ ...numberedPageQuery, versionNo: Schema.optional(positiveIntParam) }),
      success: Schema.Struct({
        ...numberedPageOf(useView).fields,
        /** how many more there are, in rounds this reader may not open */
        elsewhere: Schema.Number,
      }),
      error: [FormulaFunctionNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get(
      'getFormulaDraftRevision',
      '/assessment/formula-functions/:functionId/draft/revisions/:revisionNo',
      {
        params: Schema.Struct({ functionId: id, revisionNo: positiveIntParam }),
        success: Schema.Struct({ revision: draftRevisionDetail }),
        error: [FormulaFunctionNotFound, FormulaDraftRevisionNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    // Replacing the draft with an earlier state - a publication's or a saved
    // revision's. The server reads the source it restores, so the revision
    // it appends names where it came from truthfully; the earlier state is
    // untouched, and the history grows rather than rewinds.
    HttpApiEndpoint.post(
      'restoreFormulaDraft',
      '/assessment/formula-functions/:functionId/draft/restores',
      {
        params: Schema.Struct({ functionId: id }),
        payload: Schema.Struct({
          expectedDraftRevision: expectedVersion,
          from: Schema.Union([
            Schema.Struct({
              kind: Schema.Literal('published-version'),
              versionNo: expectedVersion,
            }),
            Schema.Struct({
              kind: Schema.Literal('draft-revision'),
              revisionNo: expectedVersion,
            }),
          ]),
        }),
        success: Schema.Struct({ function: functionDetail }),
        error: [
          FormulaFunctionNotFound,
          FormulaFunctionArchived,
          FormulaDraftConflict,
          FormulaVersionNotFound,
          FormulaDraftRevisionNotFound,
          FormulaAuthoringBusy,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    // A formula nobody has published is the author's own draft and nothing
    // else, so it can be taken away; one with a publication is archived. The
    // revision it was looked at is a precondition like every other write's:
    // this is the one act that takes the draft and its whole history away, so
    // it must not be able to do that to work the caller never saw
    HttpApiEndpoint.delete('deleteFormulaFunction', '/assessment/formula-functions/:functionId', {
      params: Schema.Struct({ functionId: id }),
      query: Schema.Struct({ expectedDraftRevision: positiveIntParam }),
      success: Schema.Struct({ deleted: Schema.Boolean }),
      error: [
        FormulaFunctionNotFound,
        FormulaFunctionPublished,
        FormulaDraftConflict,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put(
      'setFormulaFunctionStatus',
      '/assessment/formula-functions/:functionId/status',
      {
        params: Schema.Struct({ functionId: id }),
        payload: Schema.Struct({ status: Schema.Literals(['active', 'archived']) }),
        success: Schema.Struct({ function: functionDetail }),
        error: [FormulaFunctionNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    // publishing IS creating a version: the draft is compiled, proven and
    // frozen in one request, and the row that comes back is immutable
    HttpApiEndpoint.post(
      'publishFormulaVersion',
      '/assessment/formula-functions/:functionId/versions',
      {
        params: Schema.Struct({ functionId: id }),
        payload: Schema.Struct({
          expectedDraftRevision: expectedVersion,
          /** what to call the publication; it can be rewritten afterwards,
           *  and what it scores cannot */
          releaseName: trimmedName(100),
          releaseNotes: Schema.optional(boundedText(1000)),
        }),
        success: Schema.Struct({ version: versionDetail }),
        error: [
          FormulaFunctionNotFound,
          FormulaFunctionArchived,
          FormulaDraftConflict,
          FormulaReleaseNameTaken,
          FormulaVersionUnchanged,
          FormulaParametersInvalid,
          FormulaSourceFaulty,
          FormulaExamplesFailed,
          FormulaLanguageMissing,
          FormulaCompileUnavailable,
          FormulaAuthoringBusy,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get(
      'getFormulaVersion',
      '/assessment/formula-functions/:functionId/versions/:versionNo',
      {
        params: versionParams,
        success: Schema.Struct({ version: versionDetail }),
        error: [FormulaFunctionNotFound, FormulaVersionNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    /**
     * Rewriting what a publication is CALLED, and nothing else.
     *
     * The two fields this patches are a label on the record rather than part
     * of it: what was written and what it was compiled to stay exactly as
     * they were proven, and so do the version's number, its instant and its
     * publisher. Nothing new is published, and the answer is the same
     * version, relabelled.
     */
    HttpApiEndpoint.patch(
      'updateFormulaVersionInfo',
      '/assessment/formula-functions/:functionId/versions/:versionNo',
      {
        params: versionParams,
        payload: Schema.Struct({
          /** the label as this screen read it; a stale one is refused */
          expectedMetadataRevision: expectedVersion,
          releaseName: trimmedName(100),
          releaseNotes: Schema.NullOr(boundedText(1000)),
        }),
        success: Schema.Struct({ version: versionDetail }),
        error: [
          FormulaFunctionNotFound,
          FormulaVersionNotFound,
          FormulaReleaseNameTaken,
          FormulaVersionInfoConflict,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    // the units this author may offer a formula to. Empty rather than
    // refused when they hold no sharing permission: the editor still shows
    // what is already offered, and still lets them take it back
    HttpApiEndpoint.get('listFormulaShareOptions', '/assessment/formula-share-options', {
      query: Schema.Struct({
        search: Schema.optional(Schema.String),
        limit: Schema.optional(Schema.String),
      }),
      success: Schema.Struct({
        nodes: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            name: Schema.String,
            depth: Schema.Number,
            /** what it hangs from, so a picker can draw the tree it belongs to */
            parentId: Schema.NullOr(Schema.String),
          }),
        ),
        truncated: Schema.Boolean,
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // the formulas other authors have offered to where this reader stands,
    // each by its newest version. Never their own: those are already in
    // their own library
    HttpApiEndpoint.get('listFormulaTemplates', '/assessment/formula-templates', {
      query: Schema.Struct({ ...numberedPageQuery, search: Schema.optional(boundedText(200)) }),
      success: numberedPageOf(templateSummary),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // one template, judged discoverable again rather than trusted from the
    // listing: a version somebody can name but not discover is not a
    // template to them, and any other answer tells them it exists
    HttpApiEndpoint.get('getFormulaTemplate', '/assessment/formula-templates/:versionId', {
      params: Schema.Struct({ versionId: id }),
      success: Schema.Struct({ template: templateDetail }),
      error: [FormulaTemplateNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // the versions of that formula they are offered, the newest first
    HttpApiEndpoint.get(
      'listFormulaTemplateVersions',
      '/assessment/formula-templates/:versionId/versions',
      {
        params: Schema.Struct({ versionId: id }),
        query: Schema.Struct({ ...numberedPageQuery }),
        success: numberedPageOf(templateVersion),
        error: [FormulaTemplateNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    // what this reader started from it, from whichever version
    HttpApiEndpoint.get(
      'listFormulaTemplateCopies',
      '/assessment/formula-templates/:versionId/copies',
      {
        params: Schema.Struct({ versionId: id }),
        query: Schema.Struct({ ...numberedPageQuery }),
        success: numberedPageOf(templateCopy),
        error: [FormulaTemplateNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    // forking a template into a draft of your own. A copy, not a
    // subscription: nothing about the source reaches it afterwards
    HttpApiEndpoint.post('copyFormulaTemplate', '/assessment/formula-templates/:versionId/copies', {
      params: Schema.Struct({ versionId: id }),
      payload: Schema.Struct({
        name: trimmedName(255),
        description: Schema.optional(boundedText(2000)),
      }),
      success: Schema.Struct({ function: functionDetail }),
      error: [FormulaTemplateNotFound, FormulaAuthoringBusy, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // who this published version has been offered to. The token is what the
    // audience looked like when it was read, so two screens editing the
    // same one cannot take turns silently overwriting each other
    HttpApiEndpoint.get(
      'getFormulaVersionSharing',
      '/assessment/formula-functions/:functionId/versions/:versionNo/sharing',
      {
        params: versionParams,
        success: versionSharing,
        error: [FormulaFunctionNotFound, FormulaVersionNotFound, AccessDenied],
      },
    ).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put(
      'replaceFormulaVersionSharing',
      '/assessment/formula-functions/:functionId/versions/:versionNo/sharing',
      {
        params: versionParams,
        payload: Schema.Struct({
          expectedToken: Schema.String,
          // Bounded because the audience is walked, not just stored: every
          // pair is compared for containment and every unit newly named is
          // asked about, inside the transaction holding the version row. The
          // body's own ceiling is some fifty thousand ids, which is a
          // question no request should be able to ask.
          orgNodeIds: Schema.Array(id).check(Schema.isMaxLength(200)),
        }),
        success: versionSharing,
        error: [
          FormulaFunctionNotFound,
          FormulaVersionNotFound,
          FormulaSharingConflict,
          AccessDenied,
          BadRequest,
        ],
      },
    ).middleware(Authenticated),
  )
