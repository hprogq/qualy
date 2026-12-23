import { Context, Effect, Layer } from 'effect'
import type { BadRequest } from '@qualy/api-kit/schema'
import { withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { MAX_EVALUATION_CASES } from '../evaluation-limits.ts'
import {
  FormulaTestsTooLarge,
  type FormulaAuthoringBusy,
  type FormulaCompileUnavailable,
  type FormulaDetailsConflict,
  type FormulaDraftConflict,
  type FormulaDraftRevisionNotFound,
  type FormulaFunctionArchived,
  type FormulaFunctionNotFound,
  type FormulaFunctionPublished,
  type FormulaReleaseNameTaken,
  type FormulaSourceTooLarge,
  type FormulaVersionInfoConflict,
  type FormulaVersionNotFound,
  type FormulaVersionUnrunnable,
} from './errors.ts'
import { makeAllowance } from './library/allowance.ts'
import { makeAuthority } from './library/authority.ts'
import { makeCompiler, type CompileRefusal, type DraftRefusal } from './library/compiler.ts'
import { makeEvaluator, type EvaluatedCase, type EvaluationCaseInput } from './library/evaluator.ts'
import { makeFunctions } from './library/functions.ts'
import { makeHistory } from './library/history.ts'
import { TESTS_LIMIT, testsTooLarge } from './library/limits.ts'
import {
  makePublications,
  type PublishRefusal,
  type PublishRequest,
  type Publication,
} from './library/publication.ts'
import type {
  FormulaTestInput,
  RestoreSource,
  functionDetailDto,
  functionDto,
  revisionViewDto,
  versionDetailDto,
  versionViewDto,
} from './library/rows.ts'
import { makeTries, type DraftPreview } from './library/tries.ts'
import { makeVersions, type VersionEvaluation } from './library/versions.ts'
import { runtimeStoreLayer } from './runtime-store.ts'

// A person's own scoring formulas: the drafts they keep, how a draft is
// tried and what becomes of it once it is published. The parts live beside
// this file in library/, each with the rules it keeps; here is what the rest
// of the plugin may ask of them together.

interface FormulaLibraryShape {
  /**
   * Whether this person may write scoring formulas at all.
   *
   * On the library because it is the library's own capability, and the
   * template surface needs the same answer: a template's only product action
   * is becoming one of your own formulas, so somebody who may not write one
   * has nothing to do there.
   */
  readonly requireAuthor: (as: Principal) => Effect.Effect<void, AccessDenied>
  /**
   * Counts one draft write against this person's allowance.
   *
   * On the library because a copied template is a draft written too, and
   * the template surface must draw on the same allowance as every save.
   */
  readonly chargeDraftWrite: (as: Principal) => Effect.Effect<void, FormulaAuthoringBusy>
  readonly previewDraft: (
    tenantId: string,
    functionId: string,
    sourceTs: string,
    as: Principal,
  ) => Effect.Effect<
    DraftPreview,
    AccessDenied | FormulaFunctionNotFound | DraftRefusal | FormulaAuthoringBusy
  >
  readonly evaluateDraft: (
    tenantId: string,
    functionId: string,
    sourceTs: string,
    cases: readonly EvaluationCaseInput[],
    as: Principal,
  ) => Effect.Effect<
    DraftPreview & { readonly results: readonly EvaluatedCase[] },
    AccessDenied | FormulaFunctionNotFound | DraftRefusal | FormulaAuthoringBusy
  >
  /**
   * Tries a source nobody has kept.
   *
   * A candidate has no function row: nothing owns it, nothing reads it back
   * and nothing is written when it has run. It takes the two steps a draft's
   * try-run takes - one compile, one evaluator - under the same capability
   * and out of the same allowance, so a source that arrived from another
   * plugin is judged exactly as one typed into the editor, and costs the
   * person it is tried for the same share of the compiler and the sandbox.
   *
   * More cases than one evaluation runs is the caller's defect: the api
   * refuses such a request before it gets here, and a caller that is not
   * the api is held to the same number.
   */
  readonly evaluateCandidate: (
    sourceTs: string,
    cases: readonly EvaluationCaseInput[],
    as: Principal,
  ) => Effect.Effect<
    DraftPreview & { readonly results: readonly EvaluatedCase[] },
    AccessDenied | DraftRefusal | FormulaTestsTooLarge | FormulaAuthoringBusy
  >
  readonly managedDraft: (
    tenantId: string,
    functionId: string,
    as: Principal,
  ) => Effect.Effect<{ readonly draftSourceTs: string }, AccessDenied | FormulaFunctionNotFound>
  readonly listFunctions: (
    tenantId: string,
    page: { page?: string; limit?: string; search?: string },
    as: Principal,
  ) => Effect.Effect<
    {
      items: ReturnType<typeof functionDto>[]
      total: number
      page: number
      pageSize: number
    },
    AccessDenied | BadRequest
  >
  readonly createCandidateDraft: (
    input: { name: string; draftSourceTs: string; tests: readonly FormulaTestInput[] },
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof functionDetailDto>,
    AccessDenied | FormulaSourceTooLarge | FormulaAuthoringBusy | FormulaTestsTooLarge
  >
  readonly createFunction: (
    tenantId: string,
    input: { name: string; description?: string; draftSourceTs?: string },
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof functionDetailDto>,
    AccessDenied | FormulaSourceTooLarge | FormulaAuthoringBusy
  >
  readonly getFunction: (
    tenantId: string,
    functionId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      function: ReturnType<typeof functionDetailDto>
      versionCount: number
      /** where this draft was forked from, if it was */
      copiedFrom: {
        versionId: string
        versionNo: number
        functionName: string
        releaseName: string | null
      } | null
    },
    AccessDenied | FormulaFunctionNotFound
  >
  readonly updateDraft: (
    tenantId: string,
    functionId: string,
    patch: {
      expectedDraftRevision: number
      expectedDetailsRevision?: number
      name?: string
      description?: string | null
      draftSourceTs?: string
      draftTests?: readonly FormulaTestInput[]
      /** a neighbour's candidate this save applies, and whether the author changed it first */
      candidate?: { readonly ref: string; readonly edited: boolean }
    },
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof functionDetailDto>,
    | AccessDenied
    | FormulaFunctionNotFound
    | FormulaFunctionArchived
    | FormulaDraftConflict
    | FormulaDetailsConflict
    | FormulaSourceTooLarge
    | FormulaTestsTooLarge
    | FormulaAuthoringBusy
  >
  readonly setStatus: (
    tenantId: string,
    functionId: string,
    status: 'active' | 'archived',
    as: Principal,
  ) => Effect.Effect<ReturnType<typeof functionDetailDto>, AccessDenied | FormulaFunctionNotFound>
  readonly deleteFunction: (
    tenantId: string,
    functionId: string,
    expectedDraftRevision: number,
    as: Principal,
  ) => Effect.Effect<
    { readonly deleted: boolean },
    AccessDenied | FormulaFunctionNotFound | FormulaFunctionPublished | FormulaDraftConflict
  >
  readonly publish: (
    tenantId: string,
    functionId: string,
    request: PublishRequest,
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof versionDetailDto>,
    PublishRefusal | CompileRefusal | FormulaAuthoringBusy
  >
  /**
   * The same with a person in between: everything but the writing done, and
   * the writing given back to be run once they agree.
   */
  readonly publication: (
    tenantId: string,
    functionId: string,
    request: PublishRequest,
    as: Principal,
  ) => Effect.Effect<Publication, PublishRefusal | CompileRefusal | FormulaAuthoringBusy>
  readonly listVersions: (
    tenantId: string,
    functionId: string,
    page: { page?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<
    { items: ReturnType<typeof versionViewDto>[]; total: number; page: number; pageSize: number },
    AccessDenied | FormulaFunctionNotFound
  >
  readonly listDraftRevisions: (
    tenantId: string,
    functionId: string,
    page: { page?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<
    { items: ReturnType<typeof revisionViewDto>[]; total: number; page: number; pageSize: number },
    AccessDenied | FormulaFunctionNotFound | BadRequest
  >
  readonly getDraftRevision: (
    tenantId: string,
    functionId: string,
    revisionNo: number,
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof revisionViewDto> & {
      sourceTs: string
      tests: readonly FormulaTestInput[]
    },
    AccessDenied | FormulaFunctionNotFound | FormulaDraftRevisionNotFound
  >
  readonly restoreDraft: (
    tenantId: string,
    functionId: string,
    request: { readonly expectedDraftRevision: number; readonly from: RestoreSource },
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof functionDetailDto>,
    | AccessDenied
    | FormulaFunctionNotFound
    | FormulaFunctionArchived
    | FormulaDraftConflict
    | FormulaVersionNotFound
    | FormulaDraftRevisionNotFound
    | FormulaSourceTooLarge
    | FormulaTestsTooLarge
    | FormulaAuthoringBusy
  >
  readonly getVersion: (
    tenantId: string,
    functionId: string,
    versionNo: number,
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof versionDetailDto>,
    AccessDenied | FormulaFunctionNotFound | FormulaVersionNotFound
  >
  readonly updateVersionInfo: (
    tenantId: string,
    functionId: string,
    versionNo: number,
    request: {
      readonly expectedMetadataRevision: number
      readonly releaseName: string
      readonly releaseNotes: string | null
    },
    as: Principal,
  ) => Effect.Effect<
    ReturnType<typeof versionDetailDto>,
    | AccessDenied
    | FormulaFunctionNotFound
    | FormulaVersionNotFound
    | FormulaReleaseNameTaken
    | FormulaVersionInfoConflict
  >
  readonly evaluateVersion: (
    tenantId: string,
    functionId: string,
    versionNo: number,
    cases: readonly EvaluationCaseInput[],
    as: Principal,
  ) => Effect.Effect<
    VersionEvaluation,
    | AccessDenied
    | FormulaFunctionNotFound
    | FormulaVersionNotFound
    | FormulaVersionUnrunnable
    | FormulaCompileUnavailable
    | FormulaAuthoringBusy
  >
}

export class FormulaLibrary extends Context.Service<FormulaLibrary, FormulaLibraryShape>()(
  '@qualy/plugin-assessment-formula/FormulaLibrary',
) {}

const make = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const authority = yield* makeAuthority
  const allowance = yield* makeAllowance
  const evaluator = yield* makeEvaluator
  const compiler = yield* makeCompiler(evaluator)
  const { managedDraft, previewDraft, evaluateDraft, evaluateCandidate } = makeTries(
    authority,
    evaluator,
    compiler,
  )
  const { listFunctions, createFunction, getFunction, updateDraft, setStatus, deleteFunction } =
    yield* makeFunctions(authority, allowance)
  const { listDraftRevisions, getDraftRevision, restoreDraft } = yield* makeHistory(
    authority,
    allowance,
  )
  const { publication, publish } = yield* makePublications(authority, compiler)
  const { listVersions, updateVersionInfo, getVersion, evaluateVersion } = yield* makeVersions(
    authority,
    evaluator,
  )
  const { requireAuthor } = authority
  const { chargeDraftWrite, admitted, admittedPreview } = allowance

  // every method runs with the database provided once, here: the bodies
  // above stay plain Orm-requiring effects, and nothing leaks the requirement
  const service: FormulaLibraryShape = {
    requireAuthor,
    chargeDraftWrite,
    previewDraft: (tenantId, functionId, sourceTs, as) =>
      admittedPreview(as, withDb(previewDraft(tenantId, functionId, sourceTs, as))),
    evaluateDraft: (tenantId, functionId, sourceTs, cases, as) =>
      admitted(as, withDb(evaluateDraft(tenantId, functionId, sourceTs, cases, as))),
    evaluateCandidate: (sourceTs, cases, as) =>
      admitted(as, evaluateCandidate(sourceTs, cases, as)),
    managedDraft: (tenantId, functionId, as) => withDb(managedDraft(tenantId, functionId, as)),
    listFunctions: (tenantId, page, as) => withDb(listFunctions(tenantId, page, as)),
    createCandidateDraft: (input, as) =>
      testsTooLarge(input.tests) || input.tests.length > MAX_EVALUATION_CASES
        ? Effect.fail(new FormulaTestsTooLarge({ limit: TESTS_LIMIT }))
        : withDb(createFunction(as.tenantId, input, as, input.tests)),
    createFunction: (tenantId, input, as) => withDb(createFunction(tenantId, input, as)),
    getFunction: (tenantId, functionId, as) => withDb(getFunction(tenantId, functionId, as)),
    updateDraft: (tenantId, functionId, patch, as) =>
      withDb(updateDraft(tenantId, functionId, patch, as)),
    setStatus: (tenantId, functionId, status, as) =>
      withDb(setStatus(tenantId, functionId, status, as)),
    deleteFunction: (tenantId, functionId, expectedDraftRevision, as) =>
      withDb(deleteFunction(tenantId, functionId, expectedDraftRevision, as)),
    publish: (tenantId, functionId, request, as) =>
      admitted(as, withDb(publish(tenantId, functionId, request, as))),
    publication: (tenantId, functionId, request, as) =>
      admitted(as, withDb(publication(tenantId, functionId, request, as))),
    getVersion: (tenantId, functionId, versionNo, as) =>
      withDb(getVersion(tenantId, functionId, versionNo, as)),
    updateVersionInfo: (tenantId, functionId, versionNo, request, as) =>
      withDb(updateVersionInfo(tenantId, functionId, versionNo, request, as)),
    evaluateVersion: (tenantId, functionId, versionNo, cases, as) =>
      admitted(as, withDb(evaluateVersion(tenantId, functionId, versionNo, cases, as))),
    listVersions: (tenantId, functionId, page, as) =>
      withDb(listVersions(tenantId, functionId, page, as)),
    listDraftRevisions: (tenantId, functionId, page, as) =>
      withDb(listDraftRevisions(tenantId, functionId, page, as)),
    getDraftRevision: (tenantId, functionId, revisionNo, as) =>
      withDb(getDraftRevision(tenantId, functionId, revisionNo, as)),
    restoreDraft: (tenantId, functionId, request, as) =>
      withDb(restoreDraft(tenantId, functionId, request, as)),
  }
  return service
})

// the runtime store arrives with the library rather than beside it: trying
// a published version is authoring, gated here, and only the store may say
// what that version is
export const layer = Layer.effect(FormulaLibrary, make).pipe(Layer.provide(runtimeStoreLayer))
