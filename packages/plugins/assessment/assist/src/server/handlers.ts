import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { CreateItemInput, ItemView } from '@qualy/plugin-assessment/plugin'
import { assistApiGroup } from '../api.ts'
import { ItemProposalService } from './service.ts'
import { FormulaAssistService } from './formula-service.ts'

const local = Api.local(assistApiGroup)

const itemDto = (item: ItemView) => ({
  id: item.id,
  batchId: item.batchId,
  itemType: item.itemType,
  title: item.title,
  scoreGroupId: item.scoreGroupId,
  maxEntries: item.maxEntries,
  sortOrder: item.sortOrder,
  status: item.status,
  voidReason: item.voidReason,
  currentRevision:
    item.currentRevision === null
      ? null
      : {
          id: item.currentRevision.id,
          revisionNo: item.currentRevision.revisionNo,
          entryChannels: item.currentRevision.entryChannels,
          formConfig: item.currentRevision.formConfig,
          scoringConfig: item.currentRevision.scoringConfig,
          reviewPolicy: item.currentRevision.reviewPolicy,
          displayConfig: item.currentRevision.displayConfig,
          reason: item.currentRevision.reason,
          createdAt: new Date(item.currentRevision.createdAt).toISOString(),
        },
  createdAt: new Date(item.createdAt).toISOString(),
})

const toCreateItemInput = (payload: {
  readonly itemType: string
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries?: number | null | undefined
  readonly sortOrder?: number | undefined
  readonly config: {
    readonly entryChannels: readonly ('participant' | 'administrative')[]
    readonly formConfig: unknown
    readonly scoringConfig: unknown
    readonly reviewPolicy: unknown
    readonly displayConfig?: unknown
  }
}): CreateItemInput => ({
  itemType: payload.itemType,
  title: payload.title,
  scoreGroupId: payload.scoreGroupId,
  maxEntries: payload.maxEntries ?? null,
  ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
  config: {
    entryChannels: payload.config.entryChannels,
    formConfig: payload.config.formConfig,
    scoringConfig: payload.config.scoringConfig,
    reviewPolicy: payload.config.reviewPolicy,
    ...(payload.config.displayConfig !== undefined
      ? { displayConfig: payload.config.displayConfig }
      : {}),
  },
})

export const assistApiHandlers = HttpApiBuilder.group(local, 'assist', (handlers) =>
  handlers
    .handle(
      'listItemProposals',
      Effect.fn('assist.listItemProposals.handler')(function* ({ params, query }) {
        return yield* (yield* ItemProposalService).overview(
          yield* CurrentUser,
          params.batchId,
          query,
        )
      }),
    )
    .handle(
      'startItemProposal',
      Effect.fn('assist.startItemProposal.handler')(function* ({ params, payload }) {
        return yield* (yield* ItemProposalService).start(
          yield* CurrentUser,
          params.batchId,
          payload,
        )
      }),
    )
    .handle(
      'getItemProposal',
      Effect.fn('assist.getItemProposal.handler')(function* ({ params }) {
        return yield* (yield* ItemProposalService).run(yield* CurrentUser, params.runId)
      }),
    )
    .handle(
      'reviseItemCandidate',
      Effect.fn('assist.reviseItemCandidate.handler')(function* ({ params, payload }) {
        return yield* (yield* ItemProposalService).revise(
          yield* CurrentUser,
          params.candidateId,
          payload,
        )
      }),
    )
    .handle(
      'getItemCandidate',
      Effect.fn('assist.getItemCandidate.handler')(function* ({ params }) {
        return yield* (yield* ItemProposalService).candidate(yield* CurrentUser, params.candidateId)
      }),
    )
    .handle(
      'getItemProvenance',
      Effect.fn('assist.getItemProvenance.handler')(function* ({ params }) {
        return yield* (yield* ItemProposalService).provenance(
          yield* CurrentUser,
          params.batchId,
          params.itemId,
        )
      }),
    )
    .handle(
      'adoptItemCandidate',
      Effect.fn('assist.adoptItemCandidate.handler')(function* ({ params, payload }) {
        const result = yield* (yield* ItemProposalService).adopt(
          yield* CurrentUser,
          params.candidateId,
          {
            revision: payload.revision,
            idempotencyKey: payload.idempotencyKey,
            item: payload.item === undefined ? undefined : toCreateItemInput(payload.item),
            policyDecisions: payload.policyDecisions,
          },
        )
        return {
          itemId: result.itemId,
          itemRevisionId: result.itemRevisionId,
          itemState: result.itemState,
          item: result.item === null ? null : itemDto(result.item),
        }
      }),
    )
    .handle(
      'listFormulaCandidates',
      Effect.fn('assist.listFormulaCandidates.handler')(function* ({ params, query }) {
        return yield* (yield* FormulaAssistService).overview(
          yield* CurrentUser,
          params.functionId,
          query,
        )
      }),
    )
    .handle(
      'startFormulaCandidate',
      Effect.fn('assist.startFormulaCandidate.handler')(function* ({ params, payload }) {
        return yield* (yield* FormulaAssistService).start(
          yield* CurrentUser,
          params.functionId,
          payload,
        )
      }),
    )
    .handle(
      'getFormulaCandidate',
      Effect.fn('assist.getFormulaCandidate.handler')(function* ({ params }) {
        return yield* (yield* FormulaAssistService).run(yield* CurrentUser, params.runId)
      }),
    )
    .handle(
      'listFormulaConversations',
      Effect.fn('assist.listFormulaConversations.handler')(function* ({ params, query }) {
        return yield* (yield* FormulaAssistService).conversations(
          yield* CurrentUser,
          params.functionId,
          query,
        )
      }),
    )
    .handle(
      'getFormulaConversation',
      Effect.fn('assist.getFormulaConversation.handler')(function* ({ params }) {
        return yield* (yield* FormulaAssistService).conversation(
          yield* CurrentUser,
          params.conversationId,
        )
      }),
    ),
)
