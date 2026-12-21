import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import { assistApiGroup } from '../api.ts'
import { ItemProposalService } from './service.ts'
import { FormulaAssistService } from './formula-service.ts'

const local = Api.local(assistApiGroup)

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
      'adoptItemCandidate',
      Effect.fn('assist.adoptItemCandidate.handler')(function* ({ params, payload }) {
        return yield* (yield* ItemProposalService).adopt(
          yield* CurrentUser,
          params.candidateId,
          payload,
        )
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
