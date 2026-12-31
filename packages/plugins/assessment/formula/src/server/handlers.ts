import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/local'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { UserPlacement } from '@qualy/auth-contract'
import { CurrentUser } from '@qualy/auth-contract/session'
import {
  AssessmentConfigurationAccess,
  AssessmentScoringAuthoringAccess,
} from '@qualy/plugin-assessment/plugin'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { formulaApiGroup } from '../api.ts'
import { emptyContent } from '../content.ts'
import { FORMULA_REF, RUNTIME_REF_KIND } from '../scoring/formula-calculator.ts'
import { BindableFormulaCatalog, type BindableFormulaVersion } from './binding-catalog.ts'
import { isoInstant } from './instant.ts'
import { LanguageTools } from './languages.ts'
import { FormulaLibrary } from './library.ts'
import { readText } from './library/content.ts'
import { FormulaTemplateLibrary } from './template-library.ts'

/** one batch's options are their own query: a cursor from another round's
 *  page describes a position in a different list */
const bindingFingerprint = (batchId: string) => `assessment-formula-binding-options:${batchId}`

const bindingOptionDto = (version: BindableFormulaVersion) => ({
  ...version,
  publishedAt: isoInstant(version.publishedAt),
})

/** anything that says when it was published, as it goes over the wire */
const publishedDto = <T extends { readonly publishedAt: Date }>(row: T) => ({
  ...row,
  publishedAt: isoInstant(row.publishedAt),
})

/** where a reader of templates stands, which is what decides what reaches them */
const viewerOf = Effect.fnUntraced(function* (principal: Principal) {
  const placement = yield* UserPlacement
  const stands = yield* placement.primaryNode(principal.tenantId, principal.userId)
  return { userId: principal.userId, nodeId: stands?.nodeId ?? null }
})

const local = Api.local(formulaApiGroup)

export const formulaApiHandlers = HttpApiBuilder.group(local, 'assessmentFormula', (handlers) =>
  handlers
    .handle(
      'listFormulaFunctions',
      Effect.fn('assessmentFormula.list.handler')(function* ({ query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listFunctions(query, principal)
      }),
    )
    .handle(
      'listFormulaBindingOptions',
      Effect.fn('assessmentFormula.bindingOptions.handler')(function* ({ params, query }) {
        const principal = yield* CurrentUser
        const access = yield* AssessmentConfigurationAccess
        const authoring = yield* AssessmentScoringAuthoringAccess
        const catalog = yield* BindableFormulaCatalog
        const { tenantId, userId } = principal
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
        const reference = bound?.ref === FORMULA_REF ? bound.frozen.runtimeRef : undefined
        const current =
          reference?.kind === RUNTIME_REF_KIND
            ? yield* catalog.currentBinding(tenantId, reference.id, userId)
            : null

        const fingerprint = bindingFingerprint(params.batchId)
        const cursor = readQueryCursor(query.cursor, fingerprint, ['text', 'text', 'uuid'])
        if (cursor === null) return yield* cursorUnusable()
        const { items, last, more } = yield* catalog.listForBatch(tenantId, userId, {
          limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
          after: cursor && {
            functionName: cursor[0]!,
            versionNo: Number(cursor[1]),
            versionId: cursor[2]!,
          },
        })
        return {
          items: items.map(bindingOptionDto),
          nextCursor:
            more && last !== null
              ? encodeQueryCursor(fingerprint, [
                  last.functionName,
                  String(last.versionNo),
                  last.versionId,
                ])
              : null,
          current: current && {
            ...bindingOptionDto(current.version),
            bindableForNew: current.bindableForNew,
          },
        }
      }),
    )
    .handle(
      'listRoundFormulas',
      Effect.fn('assessmentFormula.roundFormulas.handler')(function* ({ params }) {
        const principal = yield* CurrentUser
        const access = yield* AssessmentConfigurationAccess
        const catalog = yield* BindableFormulaCatalog
        const { tenantId, userId } = principal
        yield* access.requireManage(tenantId, params.batchId, principal)
        const bound = yield* catalog.boundIn(tenantId, params.batchId, userId)
        return { questions: bound.map(publishedDto) }
      }),
    )
    .handle(
      'createFormulaFunction',
      Effect.fn('assessmentFormula.create.handler')(function* ({ payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        const { name, description, language } = payload
        return {
          function: yield* library.createFunction(
            { name, description, content: emptyContent(language) },
            principal,
          ),
        }
      }),
    )
    .handle(
      'askFormulaLanguage',
      Effect.fn('assessmentFormula.askLanguage.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const tools = yield* LanguageTools
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        const formula = yield* readText(payload)
        return yield* tools.ask(params.language, {
          formula,
          as: principal,
          question: payload.question,
        })
      }),
    )
    .handle(
      'tryFormula',
      Effect.fn('assessmentFormula.try.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.trial({ language: params.language, ...payload }, principal)
      }),
    )
    .handle(
      'listFormulaVersions',
      Effect.fn('assessmentFormula.listVersions.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listVersions(params.functionId, query, principal)
      }),
    )
    .handle(
      'getFormulaFunction',
      Effect.fn('assessmentFormula.get.handler')(function* ({ params }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.getFunction(params.functionId, principal)
      }),
    )
    .handle(
      'updateFormulaDraft',
      Effect.fn('assessmentFormula.updateDraft.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return { function: yield* library.updateDraft(params.functionId, payload, principal) }
      }),
    )
    .handle(
      'setFormulaFunctionStatus',
      Effect.fn('assessmentFormula.setStatus.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return { function: yield* library.setStatus(params.functionId, payload.status, principal) }
      }),
    )
    .handle(
      'deleteFormulaFunction',
      Effect.fn('assessmentFormula.deleteFunction.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.deleteFunction(
          params.functionId,
          Number(query.expectedDraftRevision),
          principal,
        )
      }),
    )
    .handle(
      'publishFormulaVersion',
      Effect.fn('assessmentFormula.publish.handler')(function* ({ params, payload }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return { version: yield* library.publish(params.functionId, payload, principal) }
      }),
    )
    .handle(
      'listFormulaHistory',
      Effect.fn('assessmentFormula.listHistory.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listHistory(params.functionId, query, principal)
      }),
    )
    .handle(
      'listFormulaUses',
      Effect.fn('assessmentFormula.listUses.handler')(function* ({ params, query }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return yield* library.listUses(params.functionId, query, principal)
      }),
    )
    .handle(
      'getFormulaDraftRevision',
      Effect.fn('assessmentFormula.getRevision.handler')(function* ({ params }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return {
          revision: yield* library.getDraftRevision(
            params.functionId,
            Number(params.revisionNo),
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
        return { function: yield* library.restoreDraft(params.functionId, payload, principal) }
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
          search: query.search,
          limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
        })
      }),
    )
    .handle(
      'listFormulaTemplates',
      Effect.fn('assessmentFormula.listTemplates.handler')(function* ({ query }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        // the capability gate first: a template's only product action is to
        // become one of your own formulas, so somebody who may not write
        // them has nothing to do here
        yield* library.requireAuthor(principal)
        const page = yield* templates.listTemplates(
          principal.tenantId,
          yield* viewerOf(principal),
          {
            page: pageNumber(query.page),
            limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
            search: query.search,
          },
        )
        return { ...page, items: page.items.map(publishedDto) }
      }),
    )
    .handle(
      'getFormulaTemplate',
      Effect.fn('assessmentFormula.getTemplate.handler')(function* ({ params }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        const template = yield* templates.getTemplate(
          principal.tenantId,
          params.versionId,
          yield* viewerOf(principal),
        )
        return { template: publishedDto(template) }
      }),
    )
    .handle(
      'listFormulaTemplateVersions',
      Effect.fn('assessmentFormula.templateVersions.handler')(function* ({ params, query }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        const page = yield* templates.listVersions(
          principal.tenantId,
          params.versionId,
          yield* viewerOf(principal),
          { page: pageNumber(query.page), limit: pageSize(query.limit, DEFAULT_PAGE_SIZE) },
        )
        return { ...page, items: page.items.map(publishedDto) }
      }),
    )
    .handle(
      'listFormulaTemplateCopies',
      Effect.fn('assessmentFormula.templateCopies.handler')(function* ({ params, query }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        return yield* templates.listCopies(
          principal.tenantId,
          params.versionId,
          yield* viewerOf(principal),
          { page: pageNumber(query.page), limit: pageSize(query.limit, DEFAULT_PAGE_SIZE) },
        )
      }),
    )
    .handle(
      'copyFormulaTemplate',
      Effect.fn('assessmentFormula.copyTemplate.handler')(function* ({ params, payload }) {
        const templates = yield* FormulaTemplateLibrary
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        yield* library.requireAuthor(principal)
        yield* library.chargeDraftWrite(principal)
        const withDb = yield* withDatabase
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const { functionId } = yield* templates.copyTemplate(
                principal.tenantId,
                params.versionId,
                principal,
                payload,
              )
              // Keep the copy's tenant lock through its response projection.
              // A revocation must not turn a committed copy into a failed
              // response. The new row and its author's authority are held here.
              const detail = yield* library.getFunction(functionId, principal).pipe(Effect.orDie)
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
        return yield* templates.getSharing(
          principal.tenantId,
          params.functionId,
          Number(params.versionNo),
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
        return yield* templates.replaceSharing(
          principal.tenantId,
          params.functionId,
          Number(params.versionNo),
          payload,
          principal,
        )
      }),
    )
    .handle(
      'getFormulaVersion',
      Effect.fn('assessmentFormula.getVersion.handler')(function* ({ params }) {
        const library = yield* FormulaLibrary
        const principal = yield* CurrentUser
        return {
          version: yield* library.getVersion(
            params.functionId,
            Number(params.versionNo),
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
        return {
          version: yield* library.updateVersionInfo(
            params.functionId,
            Number(params.versionNo),
            payload,
            principal,
          ),
        }
      }),
    ),
)
