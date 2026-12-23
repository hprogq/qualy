import { Effect, Option } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/local'
import { originMatches, publicOriginOf, trustedProxies } from '@qualy/api-kit/origin'
import { currentRequestContext, webSocketSession } from '@qualy/api-kit/request'
import { BadRequest, cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { UserPlacement } from '@qualy/auth-contract'
import { CurrentUser } from '@qualy/auth-contract/session'
import {
  AssessmentConfigurationAccess,
  AssessmentScoringAuthoringAccess,
} from '@qualy/plugin-assessment/plugin'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { formulaApiGroup } from '../api.ts'
import { BindableFormulaCatalog } from './binding-catalog.ts'
import { bindingOptionsResponse } from './binding-options.ts'
import { FormulaSettings } from './config.ts'
import { isoInstant } from './instant.ts'
import { FormulaLanguage } from './language.ts'
import { FormulaLibrary } from './library.ts'
import type { FormulaTestInput } from './library/rows.ts'
import { FormulaLspQuota, bridgeSocket, refuseSeat } from './lsp-bridge.ts'
import {
  FormulaTemplateLibrary,
  type TemplateDetail,
  type TemplateSummary,
} from './template-library.ts'

/** one batch's options are their own query: a cursor from another round's
 *  page describes a position in a different list */
const bindingFingerprint = (batchId: string) => `assessment-formula-binding-options:${batchId}`

const FORMULA_REF = 'formula@1'
const FORMULA_RUNTIME_KIND = 'formula-version'

/** one template as a library row shows it */
const templateSummaryDto = (row: TemplateSummary) => ({
  versionId: row.versionId,
  functionId: row.functionId,
  functionName: row.functionName,
  description: row.description,
  versionNo: Number(row.versionNo),
  releaseName: row.releaseName,
  publishedAt: isoInstant(row.publishedAt),
  authorUserId: row.authorUserId,
  authorName: row.authorName,
  parameters: row.parameters,
  sourceStatus: row.sourceStatus,
})

const templateDetailDto = (row: TemplateDetail) => ({
  ...templateSummaryDto(row),
  sourceTs: row.sourceTs,
  tests: row.tests as unknown as FormulaTestInput[],
  inputSchema: row.inputSchema,
  outputSchema: row.outputSchema,
})

const local = Api.local(formulaApiGroup)

export const formulaApiHandlers = HttpApiBuilder.group(local, 'assessmentFormula', (handlers) =>
  handlers
    .handle(
      'listFormulaFunctions',
      Effect.fn('assessmentFormula.list.handler')(function* ({ query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listFunctions(principal.tenantId, query, principal)
      }),
    )
    .handle(
      'listFormulaBindingOptions',
      Effect.fn('assessmentFormula.bindingOptions.handler')(function* ({ params, query }) {
        const principal = yield* CurrentUser
        const access = yield* AssessmentConfigurationAccess
        const authoring = yield* AssessmentScoringAuthoringAccess
        const catalog = yield* BindableFormulaCatalog
        const settings = yield* FormulaSettings
        const tenantId = principal.tenantId
        // the actor gate first, and this plugin's own permission has no say
        // in it: who may bind a formula to a question is the round's
        // administrator, not the formula library's
        yield* access.requireManage(tenantId, params.batchId, principal)

        // what the question is bound to TODAY comes from its frozen plan,
        // never from a version id the caller supplies: knowing a uuid must
        // not be a way to make the server display an arbitrary version
        const bound =
          query.itemId === undefined
            ? null
            : yield* authoring
                .currentCalculator(tenantId, params.batchId, query.itemId)
                .pipe(Effect.catchTag('ASSESSMENT_ITEM_NOT_FOUND', () => Effect.succeed(null)))
        const boundVersionId =
          bound !== null &&
          bound.ref === FORMULA_REF &&
          bound.frozen.runtimeRef?.kind === FORMULA_RUNTIME_KIND
            ? bound.frozen.runtimeRef.id
            : null
        const current =
          boundVersionId === null
            ? null
            : yield* catalog.currentBinding(tenantId, boundVersionId, principal.userId)

        // with the writer closed the catalog of what could be newly bound is
        // never opened - not paged, not even cursor-read: the page is history
        // only, and history has no cursor
        if (!settings.authoring) {
          return bindingOptionsResponse({ authoring: false, current, offered: null })
        }

        const size = pageSize(query.limit, DEFAULT_PAGE_SIZE)
        const cursor = readQueryCursor(query.cursor, bindingFingerprint(params.batchId), [
          'text',
          'text',
          'uuid',
        ])
        if (cursor === null) return yield* cursorUnusable()
        const after =
          cursor === undefined
            ? undefined
            : { functionName: cursor[0]!, versionNo: Number(cursor[1]), versionId: cursor[2]! }
        const page = yield* catalog.listForBatch(tenantId, principal.userId, {
          limit: size,
          after,
        })
        return bindingOptionsResponse({
          authoring: true,
          current,
          offered: {
            items: page.items,
            nextCursor:
              page.more && page.last !== null
                ? encodeQueryCursor(bindingFingerprint(params.batchId), [
                    page.last.functionName,
                    String(page.last.versionNo),
                    page.last.versionId,
                  ])
                : null,
          },
        })
      }),
    )
    .handle(
      'createFormulaFunction',
      Effect.fn('assessmentFormula.create.handler')(function* ({ payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const created = yield* library.createFunction(
          principal.tenantId,
          {
            name: payload.name,
            ...(payload.description === undefined ? {} : { description: payload.description }),
            ...(payload.draftSourceTs === undefined
              ? {}
              : { draftSourceTs: payload.draftSourceTs }),
          },
          principal,
        )
        return { function: created }
      }),
    )
    .handle(
      'listFormulaVersions',
      Effect.fn('assessmentFormula.listVersions.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listVersions(principal.tenantId, params.functionId, query, principal)
      }),
    )
    .handle(
      'getFormulaFunction',
      Effect.fn('assessmentFormula.get.handler')(function* ({ params }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.getFunction(principal.tenantId, params.functionId, principal)
      }),
    )
    .handle(
      'updateFormulaDraft',
      Effect.fn('assessmentFormula.updateDraft.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const updated = yield* library.updateDraft(
          principal.tenantId,
          params.functionId,
          {
            expectedDraftRevision: payload.expectedDraftRevision,
            ...(payload.expectedDetailsRevision === undefined
              ? {}
              : { expectedDetailsRevision: payload.expectedDetailsRevision }),
            ...(payload.name === undefined ? {} : { name: payload.name }),
            ...(payload.description === undefined ? {} : { description: payload.description }),
            ...(payload.draftSourceTs === undefined
              ? {}
              : { draftSourceTs: payload.draftSourceTs }),
            ...(payload.draftTests === undefined ? {} : { draftTests: payload.draftTests }),
            ...(payload.candidate === undefined ? {} : { candidate: payload.candidate }),
          },
          principal,
        )
        return { function: updated }
      }),
    )
    .handle(
      'setFormulaFunctionStatus',
      Effect.fn('assessmentFormula.setStatus.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const updated = yield* library.setStatus(
          principal.tenantId,
          params.functionId,
          payload.status,
          principal,
        )
        return { function: updated }
      }),
    )
    .handle(
      'deleteFormulaFunction',
      Effect.fn('assessmentFormula.deleteFunction.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const expected = Number(query.expectedDraftRevision)
        if (!Number.isSafeInteger(expected) || expected < 1)
          return yield* new BadRequest({
            message: 'the expected draft revision must be a positive integer',
          })
        return yield* library.deleteFunction(
          principal.tenantId,
          params.functionId,
          expected,
          principal,
        )
      }),
    )
    .handle(
      'publishFormulaVersion',
      Effect.fn('assessmentFormula.publish.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const version = yield* library.publish(
          principal.tenantId,
          params.functionId,
          {
            expectedDraftRevision: payload.expectedDraftRevision,
            releaseName: payload.releaseName,
            ...(payload.releaseNotes === undefined ? {} : { releaseNotes: payload.releaseNotes }),
          },
          principal,
        )
        return { version }
      }),
    )
    .handle(
      'listFormulaDraftRevisions',
      Effect.fn('assessmentFormula.listRevisions.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listDraftRevisions(
          principal.tenantId,
          params.functionId,
          query,
          principal,
        )
      }),
    )
    .handle(
      'getFormulaDraftRevision',
      Effect.fn('assessmentFormula.getRevision.handler')(function* ({ params }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const revisionNo = Number(params.revisionNo)
        if (!Number.isSafeInteger(revisionNo) || revisionNo < 1)
          return yield* new BadRequest({
            message: 'the revision number must be a positive integer',
          })
        return {
          revision: yield* library.getDraftRevision(
            principal.tenantId,
            params.functionId,
            revisionNo,
            principal,
          ),
        }
      }),
    )
    .handle(
      'restoreFormulaDraft',
      Effect.fn('assessmentFormula.restoreDraft.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const restored = yield* library.restoreDraft(
          principal.tenantId,
          params.functionId,
          { expectedDraftRevision: payload.expectedDraftRevision, from: payload.from },
          principal,
        )
        return { function: restored }
      }),
    )
    .handle(
      'listFormulaShareOptions',
      Effect.fn('assessmentFormula.shareOptions.handler')(function* ({ query }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        // the kit's helper, the way every other list in this plugin asks:
        // an unbounded limit let one request select the whole org tree
        return yield* templates.shareableNodes(principal.tenantId, principal, {
          ...(query.search === undefined ? {} : { search: query.search }),
          limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
        })
      }),
    )
    .handle(
      'listFormulaTemplates',
      Effect.fn('assessmentFormula.listTemplates.handler')(function* ({ query }) {
        const templates = yield* FormulaTemplateLibrary
        const placement = yield* UserPlacement
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const tenantId = principal.tenantId
        // the capability gate first: a template's only product action is to
        // become one of your own formulas, so somebody who may not write
        // them has nothing to do here
        yield* library.requireAuthor(principal)
        const stands = yield* placement.primaryNode(tenantId, principal.userId)
        const page = yield* templates.listTemplates(
          tenantId,
          { userId: principal.userId, nodeId: stands?.nodeId ?? null },
          {
            page: pageNumber(query.page),
            limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
            ...(query.search === undefined ? {} : { search: query.search }),
          },
        )
        return { ...page, items: page.items.map(templateSummaryDto) }
      }),
    )
    .handle(
      'getFormulaTemplate',
      Effect.fn('assessmentFormula.getTemplate.handler')(function* ({ params }) {
        const templates = yield* FormulaTemplateLibrary
        const placement = yield* UserPlacement
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        const stands = yield* placement.primaryNode(principal.tenantId, principal.userId)
        const template = yield* templates.getTemplate(principal.tenantId, params.versionId, {
          userId: principal.userId,
          nodeId: stands?.nodeId ?? null,
        })
        return { template: templateDetailDto(template) }
      }),
    )
    .handle(
      'copyFormulaTemplate',
      Effect.fn('assessmentFormula.copyTemplate.handler')(function* ({ params, payload }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const tenantId = principal.tenantId
        yield* library.requireAuthor(principal)
        yield* library.chargeDraftWrite(principal)
        const withDb = yield* withDatabase
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const created = yield* templates.copyTemplate(tenantId, params.versionId, principal, {
                name: payload.name,
                ...(payload.description === undefined ? {} : { description: payload.description }),
              })
              // Keep the copy's tenant lock through its response projection.
              // A revocation must not turn a committed copy into a failed
              // response. The new row and its author's authority are held here.
              const detail = yield* library
                .getFunction(tenantId, created.functionId, principal)
                .pipe(Effect.orDie)
              return { function: detail.function }
            }),
          ),
        )
      }),
    )
    .handle(
      'getFormulaVersionSharing',
      Effect.fn('assessmentFormula.getSharing.handler')(function* ({ params }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        // the whole authoring plane answers to this, and a capability that
        // can be revoked while every url still works is not a capability
        yield* library.requireAuthor(principal)
        const versionNo = Number(params.versionNo)
        if (!Number.isSafeInteger(versionNo) || versionNo < 1) {
          return yield* new BadRequest({ message: 'the version number is not usable here' })
        }
        return yield* templates.getSharing(
          principal.tenantId,
          params.functionId,
          versionNo,
          principal,
        )
      }),
    )
    .handle(
      'replaceFormulaVersionSharing',
      Effect.fn('assessmentFormula.replaceSharing.handler')(function* ({ params, payload }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        const versionNo = Number(params.versionNo)
        if (!Number.isSafeInteger(versionNo) || versionNo < 1) {
          return yield* new BadRequest({ message: 'the version number is not usable here' })
        }
        return yield* templates.replaceSharing(
          principal.tenantId,
          params.functionId,
          versionNo,
          { expectedToken: payload.expectedToken, orgNodeIds: payload.orgNodeIds },
          principal,
        )
      }),
    )
    .handle(
      'getFormulaVersion',
      Effect.fn('assessmentFormula.getVersion.handler')(function* ({ params }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const parsed = Number(params.versionNo)
        if (!Number.isSafeInteger(parsed) || parsed < 1)
          return yield* new BadRequest({
            message: 'the version number must be a positive integer',
          })
        return {
          version: yield* library.getVersion(
            principal.tenantId,
            params.functionId,
            parsed,
            principal,
          ),
        }
      }),
    )
    .handle(
      'updateFormulaVersionInfo',
      Effect.fn('assessmentFormula.updateVersionInfo.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const parsed = Number(params.versionNo)
        if (!Number.isSafeInteger(parsed) || parsed < 1)
          return yield* new BadRequest({
            message: 'the version number must be a positive integer',
          })
        return {
          version: yield* library.updateVersionInfo(
            principal.tenantId,
            params.functionId,
            parsed,
            {
              expectedMetadataRevision: payload.expectedMetadataRevision,
              releaseName: payload.releaseName,
              releaseNotes: payload.releaseNotes,
            },
            principal,
          ),
        }
      }),
    )
    .handle(
      'previewFormulaDraft',
      Effect.fn('assessmentFormula.previewDraft.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.previewDraft(
          principal.tenantId,
          params.functionId,
          payload.sourceTs,
          principal,
        )
      }),
    )
    .handle(
      'evaluateFormulaDraft',
      Effect.fn('assessmentFormula.evaluateDraft.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const evaluated = yield* library.evaluateDraft(
          principal.tenantId,
          params.functionId,
          payload.sourceTs,
          payload.cases.map((one) => ({
            input: one.input,
            ...(one.expected === undefined ? {} : { expected: one.expected }),
          })),
          principal,
        )
        return {
          sourceSha256: evaluated.sourceSha256,
          contractSha256: evaluated.contractSha256,
          inputSchema: evaluated.inputSchema,
          outputSchema: evaluated.outputSchema,
          cases: evaluated.results.map((row, index) => ({
            clientId: payload.cases[index]!.clientId,
            ...row,
          })),
        }
      }),
    )
    .handle(
      'evaluateFormulaVersion',
      Effect.fn('assessmentFormula.evaluateVersion.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const versionNo = Number(params.versionNo)
        if (!Number.isSafeInteger(versionNo) || versionNo < 1)
          return yield* new BadRequest({
            message: 'the version number must be a positive integer',
          })
        const evaluated = yield* library.evaluateVersion(
          principal.tenantId,
          params.functionId,
          versionNo,
          payload.cases.map((one) => ({
            input: one.input,
            ...(one.expected === undefined ? {} : { expected: one.expected }),
          })),
          principal,
        )
        return {
          contractSha256: evaluated.contractSha256,
          inputSchema: evaluated.inputSchema,
          outputSchema: evaluated.outputSchema,
          cases: evaluated.results.map((row, index) => ({
            clientId: payload.cases[index]!.clientId,
            ...row,
          })),
        }
      }),
    )
    .handleRaw(
      'formulaLsp',
      Effect.fnUntraced(function* ({ params }) {
        const request = yield* HttpServerRequest.HttpServerRequest

        // a browser-initiated WebSocket carries the ambient qualy_session
        // cookie regardless of the initiating page, so the ORIGIN header is
        // the whole cross-site defense: absent, non-http(s) or naming a
        // different origin means someone else's page is speaking. The origin
        // it is held against is the one the request context resolved through
        // the deployment's proxy policy; served bare, the socket and the
        // Host header
        const context = Option.getOrUndefined(yield* currentRequestContext)
        const publicOrigin =
          context === undefined ? publicOriginOf(request, trustedProxies([])) : context.publicOrigin
        if (!originMatches(request.headers['origin'], publicOrigin)) {
          return HttpServerResponse.empty({ status: 403 })
        }

        const principal = yield* CurrentUser
        const library = yield* FormulaLibrary
        const draft = yield* library.managedDraft(principal.tenantId, params.functionId, principal)

        // a few live language servers per person, tenant-scoped; one past
        // them is refused rather than an earlier one torn down. The refusal
        // is a completed upgrade closed with 4429, the only form a browser
        // can tell apart from an outage, and it opens no language session
        const quota = yield* FormulaLspQuota
        const admitted = yield* quota.acquire(`${principal.tenantId}:${principal.userId}`)
        return yield* webSocketSession(
          Effect.fnUntraced(function* (upgrade) {
            if (!admitted) {
              const refused = yield* upgrade.pipe(Effect.orElseSucceed(() => null))
              if (refused === null) return HttpServerResponse.empty({ status: 429 })
              yield* refuseSeat(refused)
              return HttpServerResponse.empty()
            }

            // open BEFORE upgrading: while this is still plain http, refusal can
            // still be a status code instead of an instantly-closed socket
            const language = yield* FormulaLanguage
            const session = yield* language.open(draft.draftSourceTs).pipe(
              Effect.catchTags({
                FormulaLanguageBusy: () =>
                  Effect.succeed(HttpServerResponse.empty({ status: 429 })),
                FormulaLanguageUnavailable: () =>
                  Effect.succeed(HttpServerResponse.empty({ status: 503 })),
              }),
            )
            if (HttpServerResponse.isHttpServerResponse(session)) return session

            const socket = yield* upgrade.pipe(Effect.orElseSucceed(() => null))
            if (socket === null) return HttpServerResponse.empty({ status: 400 })

            // the conversation runs untraced: a span per message, and the
            // event stream's span lasting the whole session, made each
            // editor one trace as long as the page stayed open
            yield* bridgeSocket(socket, session).pipe(Effect.withTracerEnabled(false))
            return HttpServerResponse.empty()
          }),
        )
      }),
    ),
)
