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
  pageQuery,
  positiveIntParam,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import {
  FormulaAuthoringBusy,
  FormulaBundleFailed,
  FormulaContractInvalid,
  FormulaExecutionLimitExceeded,
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaDraftRevisionNotFound,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaFunctionPublished,
  FormulaSourceRefused,
  FormulaSharingConflict,
  FormulaSourceTooLarge,
  FormulaTemplateNotFound,
  FormulaTestFailed,
  FormulaTestsTooLarge,
  FormulaTypecheckFailed,
  FormulaCompileUnavailable,
  FormulaVersionInfoConflict,
  FormulaVersionNotFound,
  FormulaVersionUnchanged,
  FormulaVersionUnrunnable,
  FormulaReleaseNameTaken,
} from './server/errors.ts'
import { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { MAX_EVALUATION_CASES } from './evaluation-limits.ts'

/**
 * Every identifier this contract names addresses a uuid column.
 *
 * Accepting any short string meant a malformed one travelled all the way to
 * PostgreSQL, which refuses it as a syntax error - a defect, answered 500,
 * for what is simply a request naming something that cannot exist.
 */
const id = uuidInput

/** a formula source; the compile pipeline enforces the byte limit again */
const sourceText = Schema.String.check(Schema.isMaxLength(262_144))

/** one authored example: named input, expected canonical amount */
const formulaTest = Schema.Struct({
  name: trimmedName(100),
  input: Schema.Unknown,
  expected: Schema.String.check(Schema.isMaxLength(63)),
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
  /** what the latest publication was called; null before any, or when it
   *  predates named publications */
  latestReleaseName: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
})

const functionDetail = Schema.Struct({
  ...functionView.fields,
  draftSourceTs: Schema.String,
  draftTests: Schema.Array(formulaTest),
})

const versionView = Schema.Struct({
  versionId: Schema.String,
  /** the internal order of publication; a screen shows the name */
  versionNo: Schema.Number,
  releaseName: Schema.NullOr(Schema.String),
  releaseNotes: Schema.NullOr(Schema.String),
  /** what the name and the notes were when read; every rewrite of them
   *  carries the one it read, so two windows cannot overwrite each other */
  metadataRevision: Schema.Number,
  contractSha256: Schema.String,
  runtimeSha256: Schema.String,
  publishedBy: Schema.String,
  /** null when the publisher's row is gone; a version does not depend on it */
  publishedByName: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
  /** how many units it is offered to; only where a screen lists versions */
  sharedCount: Schema.optional(Schema.Number),
})

/**
 * One published version of one function, as its address names it. The number
 * is held to the int4 column it is looked up in: `/versions/3000000000` was a
 * database error, answered 500.
 */
const versionParams = Schema.Struct({ functionId: id, versionNo: positiveIntParam })

/** one case for an evaluator; the client id is an echo, not identity */
const evaluationCase = Schema.Struct({
  clientId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  input: Schema.Unknown,
  expected: Schema.optional(Schema.String.check(Schema.isMaxLength(63))),
})

/** the cases one evaluation runs, draft or published alike */
const evaluationCases = Schema.Array(evaluationCase).check(Schema.isMaxLength(MAX_EVALUATION_CASES))

const evaluatedCase = Schema.Struct({
  clientId: Schema.String,
  passed: Schema.optional(Schema.Boolean),
  expected: Schema.optional(Schema.String),
  actual: Schema.optional(Schema.String),
  problems: Schema.optional(Schema.Unknown),
  refusal: Schema.optional(Schema.String),
  defect: Schema.optional(Schema.String),
})

/** the draft contract identity a screen keys its freshness on */
const draftPreview = Schema.Struct({
  sourceSha256: Schema.String,
  contractSha256: Schema.String,
  inputSchema: Schema.Unknown,
  outputSchema: Schema.Unknown,
})

const versionDetail = Schema.Struct({
  ...versionView.fields,
  sourceTs: Schema.String,
  sourceSha256: Schema.String,
  inputSchema: Schema.Unknown,
  outputSchema: Schema.Unknown,
  typescriptVersion: Schema.String,
  esbuildVersion: Schema.String,
  formulaAbiVersion: Schema.Number,
  formulaRuntimeSha256: Schema.String,
  quickjsEngineVersion: Schema.String,
  valueSchemaProfileVersion: Schema.Number,
  regexProfileVersion: Schema.Number,
  sandboxAbiVersion: Schema.Number,
  sourcePolicyVersion: Schema.Number,
  sourcePolicyParserVersion: Schema.String,
  authoringBuildId: Schema.String,
  sandboxRuntimeBuildId: Schema.String,
  tests: Schema.Array(formulaTest),
  testReport: Schema.Unknown,
  /** when the name or the notes were last rewritten, and by whom; null
   *  while they still read as the publisher first wrote them */
  metadataUpdatedAt: Schema.NullOr(Schema.String),
  metadataUpdatedBy: Schema.NullOr(Schema.String),
  metadataUpdatedByName: Schema.NullOr(Schema.String),
})

/** where a draft revision came from, as a screen needs to say it */
const revisionOrigin = Schema.Literals([
  'created',
  'saved',
  'restored-from-version',
  'restored-from-draft',
  'copied-from-template',
  'migration',
])

/** one saved state of the draft, as the history list shows it */
const draftRevisionView = Schema.Struct({
  revisionNo: Schema.Number,
  origin: revisionOrigin,
  sourceSha256: Schema.String,
  savedBy: Schema.String,
  savedByName: Schema.NullOr(Schema.String),
  savedAt: Schema.String,
  /** the publication of this function it was restored from */
  sourceVersion: Schema.NullOr(
    Schema.Struct({ versionNo: Schema.Number, releaseName: Schema.NullOr(Schema.String) }),
  ),
  /** the revision of this function it was restored from */
  sourceDraftRevisionNo: Schema.NullOr(Schema.Number),
  /** a neighbour's candidate the save applied, and whether its author changed it first */
  candidate: Schema.NullOr(Schema.Struct({ ref: Schema.String, edited: Schema.Boolean })),
})

const draftRevisionDetail = Schema.Struct({
  ...draftRevisionView.fields,
  sourceTs: Schema.String,
  tests: Schema.Array(formulaTest),
})

/** one template as a library row shows it: never the artifact, never the source */
const templateSummary = Schema.Struct({
  versionId: Schema.String,
  functionId: Schema.String,
  functionName: Schema.String,
  description: Schema.NullOr(Schema.String),
  versionNo: Schema.Number,
  releaseName: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
  authorUserId: Schema.String,
  /** null when the author's row is gone; a template does not depend on it */
  authorName: Schema.NullOr(Schema.String),
  parameters: Schema.Array(Schema.String),
  sourceStatus: Schema.Literals(['active', 'archived']),
})

/**
 * One template as its own page shows it.
 *
 * The source and the examples ride along, and the artifact does not.
 * Somebody who may see this may copy it, and a copy hands them the source
 * anyway - so showing it grants no reach they did not already have, while a
 * page that showed only the summary would leave a reader deciding whether to
 * copy something they cannot look at.
 */
const templateDetail = Schema.Struct({
  ...templateSummary.fields,
  sourceTs: Schema.String,
  tests: Schema.Array(formulaTest),
  inputSchema: Schema.Unknown,
  outputSchema: Schema.Unknown,
})

/** a published version's audience, and what it looked like when read */
const versionSharing = Schema.Struct({
  scopes: Schema.Array(Schema.Struct({ orgNodeId: Schema.String, name: Schema.String })),
  token: Schema.String,
})

/** one published version as a chooser shows it; the schemas stay out - a
 *  picker names versions, and what a version's contract IS comes from the
 *  preview that compiles it */
const bindingOptionView = Schema.Struct({
  versionId: Schema.String,
  functionId: Schema.String,
  functionName: Schema.String,
  /** what the author wrote under the name; the question editor shows it */
  functionDescription: Schema.NullOr(Schema.String),
  versionNo: Schema.Number,
  releaseName: Schema.NullOr(Schema.String),
  /** what the author said this publication changed */
  releaseNotes: Schema.NullOr(Schema.String),
  publishedAt: Schema.String,
  /** the parameter names this version takes, for a one-line summary */
  parameters: Schema.Array(Schema.String),
  /** the contract those names come from: titles are read in the reader's locale */
  inputSchema: Schema.Unknown,
})

export const formulaApiGroup = HttpApiGroup.make('assessmentFormula')
  .add(
    HttpApiEndpoint.get('listFormulaFunctions', '/assessment/formula-functions', {
      query: Schema.Struct({ ...numberedPageQuery, search: Schema.optional(boundedText(200)) }),
      success: numberedPageOf(functionView),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    /**
     * The formula versions this batch may newly bind, and what it is bound
     * to today.
     *
     * Two different questions, so two fields. The page answers current
     * POLICY - is this version's function live, and does its owner cover
     * every anchor this round is run from - and says nothing about whether
     * the version can still be executed by this build; that is the runtime
     * store's answer, given when a candidate is previewed, and finally the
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
    HttpApiEndpoint.post('createFormulaFunction', '/assessment/formula-functions', {
      payload: Schema.Struct({
        name: trimmedName(255),
        description: Schema.optional(boundedText(2000)),
        draftSourceTs: Schema.optional(sourceText),
      }),
      success: Schema.Struct({ function: functionDetail }),
      error: [BadRequest, AccessDenied, FormulaSourceTooLarge, FormulaAuthoringBusy],
    }).middleware(Authenticated),
  )
  .add(
    // what the CURRENT editor buffer compiles to: contract + identities,
    // for the typed test form - a side-effect-free authoring tool
    HttpApiEndpoint.post(
      'previewFormulaDraft',
      '/assessment/formula-functions/:functionId/draft/preview',
      {
        params: Schema.Struct({ functionId: id }),
        payload: Schema.Struct({ sourceTs: sourceText }),
        success: draftPreview,
        error: [
          FormulaFunctionNotFound,
          FormulaSourceTooLarge,
          FormulaSourceRefused,
          FormulaTypecheckFailed,
          FormulaBundleFailed,
          FormulaExecutionLimitExceeded,
          FormulaContractInvalid,
          FormulaCompileUnavailable,
          FormulaAuthoringBusy,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    // run cases against the CURRENT editor buffer: the try-run (no
    // expectation), one regression test or the whole suite - one evaluator,
    // the same one publication uses, results ephemeral by design
    HttpApiEndpoint.post(
      'evaluateFormulaDraft',
      '/assessment/formula-functions/:functionId/draft/evaluation',
      {
        params: Schema.Struct({ functionId: id }),
        payload: Schema.Struct({
          sourceTs: sourceText,
          cases: evaluationCases,
        }),
        success: Schema.Struct({
          ...draftPreview.fields,
          cases: Schema.Array(evaluatedCase),
        }),
        error: [
          FormulaFunctionNotFound,
          FormulaSourceTooLarge,
          FormulaSourceRefused,
          FormulaTypecheckFailed,
          FormulaBundleFailed,
          FormulaExecutionLimitExceeded,
          FormulaContractInvalid,
          FormulaCompileUnavailable,
          FormulaAuthoringBusy,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    // the language-service websocket: the response IS an upgraded
    // connection, so the handler is raw - authentication and authorization
    // still belong to this endpoint like any other
    HttpApiEndpoint.get('formulaLsp', '/assessment/formula-functions/:functionId/lsp', {
      params: Schema.Struct({ functionId: id }),
      error: [FormulaFunctionNotFound, AccessDenied],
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
            releaseName: Schema.NullOr(Schema.String),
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
        draftSourceTs: Schema.optional(sourceText),
        draftTests: Schema.optional(Schema.Array(formulaTest).check(Schema.isMaxLength(50))),
        /** a candidate another plugin proposed and the author put into the editor */
        candidate: Schema.optional(
          Schema.Struct({
            ref: Schema.String.check(
              Schema.isMaxLength(128),
              Schema.isPattern(/^[a-z][a-z-]*:[0-9a-f-]{36}$/),
            ),
            edited: Schema.Boolean,
          }),
        ),
      }),
      success: Schema.Struct({ function: functionDetail }),
      error: [
        BadRequest,
        FormulaFunctionNotFound,
        FormulaFunctionArchived,
        FormulaDraftConflict,
        FormulaDetailsConflict,
        FormulaSourceTooLarge,
        FormulaTestsTooLarge,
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
    // every saved state of the draft, newest first: what the source and the
    // examples were at each save, restorable but never editable
    HttpApiEndpoint.get(
      'listFormulaDraftRevisions',
      '/assessment/formula-functions/:functionId/draft/revisions',
      {
        params: Schema.Struct({ functionId: id }),
        query: Schema.Struct({ ...numberedPageQuery }),
        success: numberedPageOf(draftRevisionView),
        error: [FormulaFunctionNotFound, AccessDenied, BadRequest],
      },
    ).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get(
      'getFormulaDraftRevision',
      '/assessment/formula-functions/:functionId/draft/revisions/:revisionNo',
      {
        params: Schema.Struct({ functionId: id, revisionNo: positiveIntParam }),
        success: Schema.Struct({ revision: draftRevisionDetail }),
        error: [FormulaFunctionNotFound, FormulaDraftRevisionNotFound, AccessDenied, BadRequest],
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
          BadRequest,
          FormulaFunctionNotFound,
          FormulaFunctionArchived,
          FormulaDraftConflict,
          FormulaVersionNotFound,
          FormulaDraftRevisionNotFound,
          FormulaSourceTooLarge,
          FormulaTestsTooLarge,
          FormulaAuthoringBusy,
          AccessDenied,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    // a formula nobody has published is the author's own draft and nothing
    // else, so it can be taken away; one with a publication is archived
    // deleting a formula nobody has published. The revision it was looked at
    // is a precondition like every other write's: this is the one act that
    // takes the draft and its whole history away, so it must not be able to
    // do that to work the caller never saw
    HttpApiEndpoint.delete('deleteFormulaFunction', '/assessment/formula-functions/:functionId', {
      params: Schema.Struct({ functionId: id }),
      query: Schema.Struct({ expectedDraftRevision: Schema.String }),
      success: Schema.Struct({ deleted: Schema.Boolean }),
      error: [
        BadRequest,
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
          BadRequest,
          FormulaFunctionNotFound,
          FormulaFunctionArchived,
          FormulaDraftConflict,
          FormulaReleaseNameTaken,
          FormulaVersionUnchanged,
          FormulaSourceTooLarge,
          FormulaSourceRefused,
          FormulaTypecheckFailed,
          FormulaBundleFailed,
          FormulaExecutionLimitExceeded,
          FormulaContractInvalid,
          FormulaTestFailed,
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
        error: [FormulaFunctionNotFound, FormulaVersionNotFound, AccessDenied, BadRequest],
      },
    ).middleware(Authenticated),
  )
  .add(
    /**
     * Rewriting what a publication is CALLED, and nothing else.
     *
     * The two fields this patches are a label on the record rather than part
     * of it: the source, the examples, the contract and the artifact stay
     * exactly as they were proven, and so do the version's number, its
     * instant and its publisher. Nothing new is published, and the answer is
     * the same version, relabelled.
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
          BadRequest,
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
    // run cases against what a publication FROZE: the stored artifact and
    // contract, verified on the way out and never recompiled, so the answer
    // is the version's own whatever today's compiler would make of its
    // source. Results are ephemeral, like the draft's
    HttpApiEndpoint.post(
      'evaluateFormulaVersion',
      '/assessment/formula-functions/:functionId/versions/:versionNo/evaluations',
      {
        params: versionParams,
        payload: Schema.Struct({ cases: evaluationCases }),
        success: Schema.Struct({
          contractSha256: Schema.String,
          inputSchema: Schema.Unknown,
          outputSchema: Schema.Unknown,
          cases: Schema.Array(evaluatedCase),
        }),
        error: [
          FormulaFunctionNotFound,
          FormulaVersionNotFound,
          FormulaVersionUnrunnable,
          FormulaCompileUnavailable,
          FormulaAuthoringBusy,
          AccessDenied,
          BadRequest,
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
    // published versions other authors have offered to where this reader
    // stands. Never their own: those are already in their own library
    HttpApiEndpoint.get('listFormulaTemplates', '/assessment/formula-templates', {
      query: Schema.Struct({ ...numberedPageQuery, search: Schema.optional(boundedText(200)) }),
      success: numberedPageOf(templateSummary),
      error: [BadRequest, AccessDenied],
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
    // forking a template into a draft of your own. A copy, not a
    // subscription: nothing about the source reaches it afterwards
    HttpApiEndpoint.post('copyFormulaTemplate', '/assessment/formula-templates/:versionId/copies', {
      params: Schema.Struct({ versionId: id }),
      payload: Schema.Struct({
        name: trimmedName(255),
        description: Schema.optional(boundedText(2000)),
      }),
      success: Schema.Struct({ function: functionDetail }),
      error: [
        FormulaTemplateNotFound,
        FormulaSourceTooLarge,
        FormulaAuthoringBusy,
        AccessDenied,
        BadRequest,
      ],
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
        error: [FormulaFunctionNotFound, FormulaVersionNotFound, AccessDenied, BadRequest],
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
