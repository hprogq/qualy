import { createHash } from 'node:crypto'
import { Clock, Context, Effect, Queue, Schema } from 'effect'
import { QueryFailed, transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { Llm } from '@qualy/plugin-llm/server'
import {
  FormulaCandidates,
  FormulaCompileUnavailable,
  type EvaluatedCase,
  type FormulaAuthoringBusy,
  type FormulaFunctionNotFound,
} from '@qualy/plugin-assessment-formula/plugin'
import type { FormulaEditorExampleProposal } from '@qualy/plugin-assessment-formula/surfaces'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize, type BadRequest } from '@qualy/api-kit/schema'
import {
  AssistFormulaInputInvalid,
  AssistFormulaRoundNotFound,
  AssistRunNotFound,
  AssistUnavailable,
} from '../errors.ts'
import { FormulaAnswer, type CompileRefusalView } from '../formula-candidate.ts'
import {
  EDIT_PROMPT_VERSION,
  KeptAnswer,
  proposalExamples,
  undecidedExamples,
  type CandidateCase,
  type ContractChange,
  type EditProblem,
  type EditVerdict,
  type ExcludedRuleView,
  type Intent,
  type PendingQuestion,
  type WorkCase,
} from '../formula-edit.ts'
import { FORMULA_CANDIDATE } from '../purposes.ts'
import {
  encodeStored,
  prepareEdit,
  readRequest,
  replyOf,
  type ConversationSoFar,
  type EditStart,
  type PriorRound,
  type Reply,
  type StoredEdit,
} from './formula-request.ts'
import { makeFormulaWorker, type RoundRecord } from './formula-worker.ts'
import {
  addStep,
  conversationsOf,
  formulaRoundsOf,
  inputOf,
  insertInput,
  insertRun,
  runOf,
  runsOf,
  runsOfConversations,
  stepsOf,
  type FormulaRoundRow,
  type RunRow,
} from './db.ts'

// A formula checked, changed or written for its author, from the request to
// the candidates a worker leaves for them to read.
//
// A request works from what the author has in the editor - saved or not -
// or from a candidate of an earlier run, and says what it is for. A worker
// then asks, tries and keeps rounds (./formula-worker.ts). Nothing here
// writes a formula: the author puts a candidate into the editor and saves
// it there, as any other edit.
//
// Everything here belongs to one person. A run is seen and listed only by
// whoever started it, and only while they may still author that formula;
// somebody else's rights over a batch or the whole tenant reach none of it.

const PAGE_QUERY = 'assist-formula-runs'
const CONVERSATION_QUERY = 'assist-formula-conversations'

export interface FormulaRunView {
  readonly id: string
  readonly functionId: string
  /** the exchange it goes on: the id of the run that began it */
  readonly conversation: string
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  readonly intent: Intent
  readonly instruction: string | null
  /** the round this run goes on from, if it does */
  readonly from: string | null
  readonly createdAt: string
  readonly finishedAt: string | null
  readonly errorCode: string | null
  readonly steps: readonly { readonly code: string; readonly at: string }[]
}

export interface FormulaRoundView {
  readonly id: string
  readonly generation: number
  readonly source: string
  /** the model's own account of the candidate; for reading only */
  readonly summary: string | null
  readonly stage: 'refused' | 'compiled' | 'unavailable' | 'legacy'
  readonly refusal: CompileRefusalView | null
  readonly contractChanges: readonly ContractChange[]
  readonly cases: readonly (CandidateCase & { readonly result: EvaluatedCase | null })[]
  readonly removed: readonly {
    readonly from: number
    readonly name: string
    readonly reason: string
  }[]
  readonly verdict: EditVerdict | null
  /** what the next request was to be told about this candidate */
  readonly problems: readonly EditProblem[]
  readonly pending: readonly PendingQuestion[]
  readonly excluded: readonly ExcludedRuleView[]
  readonly evaluationError: string | null
  /**
   * What the candidate would have become of the examples the editor held
   * when the exchange began. Null where it cannot be put up for review:
   * it did not compile, or was kept before a case said which example it was.
   */
  readonly examples: readonly FormulaEditorExampleProposal[] | null
  /** whether it keeps the parameters it was made from; null where it did not compile, or there were none to keep */
  readonly contractKept: boolean | null
  /** what its contract was held to; null where there was nothing */
  readonly contractBasis: 'source' | 'published' | null
  /** what the request asked for, as the model read it; null for a round kept before it said */
  readonly asked: 'rule' | 'examples' | 'question' | null
  /** cases the model added past what one evaluation runs */
  readonly dropped: readonly string[]
}

export interface FormulaRunDetail {
  readonly run: FormulaRunView
  readonly request: {
    readonly intent: Intent
    readonly instruction: string | null
    readonly rule: string | null
    readonly replies: readonly Reply[]
    readonly source: string
    readonly cases: readonly WorkCase[]
    readonly before: readonly (EvaluatedCase | null)[]
    /** what the editor held when the chain began; null for a run kept in an older shape */
    readonly editorBase: StoredEdit['editorBase'] | null
  }
  readonly rounds: readonly FormulaRoundView[]
}

export type FormulaAvailability =
  | { readonly state: 'ready' }
  | { readonly state: 'tenant-disabled' | 'needs-confirmation' | 'unconfigured' }

/** one exchange as a list shows it: when it was last added to, how it began, where it stands */
export interface FormulaConversationView {
  readonly id: string
  readonly lastAt: string
  readonly runs: number
  readonly first: FormulaRunView
  readonly latest: FormulaRunView
}

/** how many runs one exchange may hold: a long one is begun again rather than sent whole */
export const CONVERSATION_MOST = 20

export class FormulaAssistService extends Context.Service<
  FormulaAssistService,
  {
    readonly overview: (
      as: Principal,
      functionId: string,
      page: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    ) => Effect.Effect<
      {
        readonly availability: FormulaAvailability
        readonly items: readonly FormulaRunView[]
        readonly nextCursor: string | null
      },
      AccessDenied | FormulaFunctionNotFound | BadRequest
    >
    readonly start: (
      as: Principal,
      functionId: string,
      start: EditStart,
    ) => Effect.Effect<
      FormulaRunView,
      | AccessDenied
      | FormulaFunctionNotFound
      | AssistUnavailable
      | AssistFormulaInputInvalid
      | AssistFormulaRoundNotFound
      | FormulaAuthoringBusy
      | FormulaCompileUnavailable
    >
    readonly run: (
      as: Principal,
      runId: string,
    ) => Effect.Effect<FormulaRunDetail, AssistRunNotFound | AccessDenied>
    readonly conversations: (
      as: Principal,
      functionId: string,
      page: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    ) => Effect.Effect<
      {
        readonly availability: FormulaAvailability
        readonly items: readonly FormulaConversationView[]
        readonly nextCursor: string | null
      },
      AccessDenied | FormulaFunctionNotFound | BadRequest
    >
    readonly conversation: (
      as: Principal,
      conversationId: string,
    ) => Effect.Effect<
      { readonly runs: readonly FormulaRunDetail[] },
      AssistRunNotFound | AccessDenied
    >
  }
>()('@qualy/plugin-assessment-assist/FormulaAssistService') {}

const iso = (at: Date) => at.toISOString()
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const decodeEdit = Schema.decodeUnknownOption(KeptAnswer)
const decodeLegacy = Schema.decodeUnknownOption(FormulaAnswer)

const runView = (
  row: RunRow,
  request: ReturnType<typeof readRequest>,
  steps: readonly { code: string; at: unknown }[],
): FormulaRunView => ({
  id: row.id,
  functionId: row.functionId!,
  conversation: row.conversationId,
  status: row.status as FormulaRunView['status'],
  intent: request?.intent ?? 'check',
  instruction: request?.instruction ?? null,
  from: request?.version === 'edit-1' ? request.from : null,
  createdAt: iso(row.createdAt),
  finishedAt: row.finishedAt === null ? null : iso(row.finishedAt),
  errorCode: row.errorCode,
  steps: steps.map((step) => ({ code: step.code, at: iso(new Date(step.at as Date)) })),
})

/** a kept round as its reader sees it; a round kept in an older shape shows its source */
const roundView = (
  row: FormulaRoundRow,
  request: ReturnType<typeof readRequest>,
): FormulaRoundView => {
  const edit = decodeEdit(row.answer)
  const legacy = edit._tag === 'None' ? decodeLegacy(row.answer) : undefined
  // a question kept before it carried the ways it could go has none to offer
  const asked = (
    pending: readonly (Omit<PendingQuestion, 'options'> & {
      readonly options?: readonly string[] | undefined
    })[],
  ): PendingQuestion[] => pending.map((one) => ({ ...one, options: one.options ?? [] }))
  const words =
    edit._tag === 'Some'
      ? {
          summary: edit.value.summary,
          pending: asked(edit.value.pending),
          excluded: edit.value.excluded,
          asked: edit.value.asked ?? null,
        }
      : legacy?._tag === 'Some'
        ? {
            summary: null,
            pending: asked(legacy.value.pending),
            excluded: legacy.value.excluded,
            asked: null,
          }
        : { summary: null, pending: [], excluded: [], asked: null }
  const record = row.verdict as RoundRecord | null
  const compiled = record !== null && 'stage' in record && record.stage === 'compiled'
  const empty = {
    refusal: null,
    contractChanges: [],
    cases: [],
    removed: [],
    verdict: null,
    problems: [],
  }
  const shaped =
    record === null
      ? { stage: 'unavailable' as const, ...empty }
      : !('stage' in record)
        ? { stage: 'legacy' as const, ...empty }
        : record.stage === 'refused'
          ? {
              ...empty,
              stage: 'refused' as const,
              refusal: record.refusal,
              problems: record.problems,
            }
          : {
              stage: 'compiled' as const,
              refusal: null,
              contractChanges: record.contractChanges,
              cases: record.cases,
              removed: record.removed,
              verdict: record.verdict,
              problems: record.problems,
            }
  return {
    id: row.id,
    generation: row.generation,
    source: row.source,
    ...words,
    ...shaped,
    evaluationError: row.evaluationError,
    examples:
      compiled && request?.version === 'edit-1'
        ? proposalExamples(request.editorBase.tests, request.cases, record)
        : null,
    contractKept: compiled ? record.verdict.contractKept : null,
    contractBasis:
      compiled && request?.version === 'edit-1' && record.verdict.contractKept !== null
        ? (request.contractFrom ?? 'source')
        : null,
    dropped: compiled ? (record.dropped ?? []) : [],
  }
}

export const makeFormulaAssist = Effect.fn('FormulaAssist.make')(function* (
  /** what a request puts the worker to work with */
  wake: Queue.Queue<void>,
) {
  const withDb = yield* withDatabase
  const llm = yield* Llm
  const candidates = yield* FormulaCandidates
  const process = yield* makeFormulaWorker

  // a database that cannot answer is not a refusal anybody decided
  const usable = <A, E, R>(effect: Effect.Effect<A, E | QueryFailed, R | Orm>) =>
    Effect.catchIf(
      withDb(effect),
      (error): error is QueryFailed => error instanceof QueryFailed,
      Effect.die,
    )

  const availabilityOf = (tenantId: string) =>
    withDb(llm.availability({ tenantId, purpose: FORMULA_CANDIDATE, dataClass: 'tenant_content' }))

  const requestOf = (runId: string) =>
    Effect.map(usable(inputOf(runId)), (input) =>
      input?.kind === 'formula' && input.text != null ? readRequest(input.text) : undefined,
    )

  /** the run, if `as` started it, may still author its formula, and it is visible now */
  const ownRun = (as: Principal, runId: string) =>
    Effect.gen(function* () {
      const row = yield* usable(runOf(as.tenantId, runId))
      if (
        row === undefined ||
        row.purpose !== FORMULA_CANDIDATE ||
        row.functionId === null ||
        row.createdByUserId !== as.userId
      ) {
        return yield* new AssistRunNotFound()
      }
      // the formula is still theirs to author; anybody else reads it as absent
      yield* candidates
        .readDraft(row.functionId, as)
        .pipe(
          Effect.catchTag('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND', () =>
            Effect.fail(new AssistRunNotFound()),
          ),
        )
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready' || now.generation !== row.llmGeneration) {
        return yield* new AssistRunNotFound()
      }
      return row
    })

  const overview: FormulaAssistService['Service']['overview'] = (as, functionId, page) =>
    Effect.gen(function* () {
      yield* candidates.readDraft(functionId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') {
        return { availability: { state: now.state }, items: [], nextCursor: null }
      }
      const size = pageSize(page.limit, 20)
      const after = readQueryCursor(page.cursor, PAGE_QUERY, ['timestamp', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const rows = yield* usable(
        runsOf({
          tenantId: as.tenantId,
          scope: { functionId, createdByUserId: as.userId },
          generation: now.generation,
          after: after as readonly [string, string] | undefined,
          limit: size,
        }),
      )
      const kept = rows.slice(0, size)
      const steps = yield* usable(stepsOf(kept.map((row) => row.id)))
      const views: FormulaRunView[] = []
      for (const row of kept) {
        const request = yield* requestOf(row.id)
        // a run with nothing left to read is not offered: opening it would find nothing
        if (request === undefined) continue
        views.push(
          runView(
            row,
            request,
            steps.filter((step) => step.runId === row.id),
          ),
        )
      }
      const last = kept.at(-1)
      return {
        availability: { state: 'ready' },
        items: views,
        nextCursor:
          rows.length > size && last !== undefined
            ? encodeQueryCursor(PAGE_QUERY, [iso(last.createdAt), last.id])
            : null,
      }
    })

  /** the round a request goes on from: one of the author's own, on this formula */
  const priorRound = (as: Principal, functionId: string, roundId: string) =>
    Effect.gen(function* () {
      const [row] = yield* usable(formulaRoundsOf(as.tenantId, { roundId }))
      if (row === undefined) return yield* new AssistFormulaRoundNotFound()
      const run = yield* ownRun(as, row.runId).pipe(
        Effect.catchTag('ASSIST_RUN_NOT_FOUND', () =>
          Effect.fail(new AssistFormulaRoundNotFound()),
        ),
      )
      const request = yield* requestOf(run.id)
      if (run.functionId !== functionId || request?.version !== 'edit-1') {
        return yield* new AssistFormulaRoundNotFound()
      }
      const record = row.verdict as RoundRecord | null
      const compiled = record !== null && 'stage' in record && record.stage === 'compiled'
      const undecided = undecidedExamples(request.cases, compiled ? record : null)
      // kept before a case said which example it was: there is nothing to go on from
      if (undecided === null) return yield* new AssistFormulaRoundNotFound()
      return {
        source: row.source,
        undecided,
        request,
        conversation: run.conversationId,
      } satisfies PriorRound
    })

  /** the runs of an exchange of the author's own on this formula, oldest first, if it is one */
  const ownConversation = (as: Principal, functionId: string, conversationId: string) =>
    Effect.gen(function* () {
      // an exchange is its first run's: who may read that may go on with it
      const first = yield* ownRun(as, conversationId).pipe(
        Effect.catchTag('ASSIST_RUN_NOT_FOUND', () =>
          Effect.fail(new AssistFormulaRoundNotFound()),
        ),
      )
      if (first.functionId !== functionId || first.conversationId !== first.id) {
        return yield* new AssistFormulaRoundNotFound()
      }
      const runs = yield* usable(
        runsOfConversations({
          tenantId: as.tenantId,
          conversations: [conversationId],
          limit: CONVERSATION_MOST,
        }),
      )
      return runs.filter((run) => run.createdByUserId === as.userId)
    })

  /** an exchange as a request goes on with it: its turns, what was decided, where it began */
  const soFar = (runs: readonly RunRow[]) =>
    Effect.gen(function* () {
      const requests: StoredEdit[] = []
      for (const run of runs) {
        const one = yield* requestOf(run.id)
        if (one?.version === 'edit-1') requests.push(one)
      }
      const first = requests[0]
      if (first === undefined) return null
      return {
        history: requests.map((one) => ({
          instruction: one.instruction,
          replies: one.replies.map(replyOf),
        })),
        decisions: requests.flatMap((one) => one.replies.map(replyOf)),
        base: first.conversationBase ?? first.editorBase.source,
        rule: requests.findLast((one) => one.rule !== null)?.rule ?? null,
      } satisfies ConversationSoFar
    })

  /**
   * The author's answers, each read against the question it answers: one a
   * candidate of this exchange asked, with a handling that question offered.
   */
  const answersOf = (
    as: Principal,
    runs: readonly RunRow[],
    replies: NonNullable<EditStart['replies']>,
  ) =>
    Effect.gen(function* () {
      const read: Reply[] = []
      for (const one of replies) {
        const [roundId, at] = one.question.split(':')
        const index = Number(at)
        const [round] =
          roundId === undefined || !/^[0-9a-f-]{36}$/i.test(roundId)
            ? []
            : yield* usable(formulaRoundsOf(as.tenantId, { roundId }))
        const asked =
          round === undefined || !runs.some((run) => run.id === round.runId)
            ? undefined
            : decodeEdit(round.answer).pipe((kept) =>
                kept._tag === 'Some' ? kept.value.pending[index] : undefined,
              )
        const choice = one.choice?.trim() || null
        if (
          asked === undefined ||
          !Number.isInteger(index) ||
          (choice !== null && !(asked.options ?? []).includes(choice))
        ) {
          return yield* new AssistFormulaInputInvalid({ reason: 'reply-invalid' })
        }
        const note = one.note?.trim() ?? ''
        const kept = one.keep === true && choice === null
        // a question picked nothing of and said nothing about is not answered
        if (!kept && choice === null && note === '') continue
        read.push({
          question: one.question,
          about: asked.about,
          detail: asked.detail,
          choice,
          kept,
          note,
        })
      }
      return read
    })

  const start: FormulaAssistService['Service']['start'] = (as, functionId, request) =>
    Effect.gen(function* () {
      const draft = yield* candidates.readDraft(functionId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') return yield* new AssistUnavailable({ state: now.state })
      if (draft.archived) return yield* new AssistFormulaInputInvalid({ reason: 'archived' })
      const prior =
        request.base.kind === 'round'
          ? yield* priorRound(as, functionId, request.base.roundId)
          : null
      // The exchange it goes on: the candidate's own, or the one a request
      // from the editor names. Its earlier turns go with it, so that what
      // the author asked and answered there is not asked again.
      const conversationId = prior?.conversation ?? request.conversation ?? null
      const runs =
        conversationId === null ? [] : yield* ownConversation(as, functionId, conversationId)
      if (runs.length >= CONVERSATION_MOST) {
        return yield* new AssistFormulaInputInvalid({ reason: 'conversation-too-long' })
      }
      const replies = yield* answersOf(as, runs, request.replies ?? [])
      const conversation = conversationId === null ? null : yield* soFar(runs)
      const stored = yield* prepareEdit({
        as,
        start: request,
        latest: draft.latestVersion,
        prior,
        replies,
        conversation,
      }).pipe(
        Effect.provideService(FormulaCandidates, candidates),
        Effect.catchTag('FormulaUnavailableNow', () =>
          Effect.fail(new FormulaCompileUnavailable()),
        ),
      )
      const text = encodeStored(stored)
      const at = new Date(yield* Clock.currentTimeMillis)
      const run = yield* usable(
        transaction(
          Effect.gen(function* () {
            const row = yield* insertRun({
              tenantId: as.tenantId,
              scope: {
                functionId,
                baseDraftRevision: stored.editorBase.draftRevision,
                conversationId: conversationId ?? undefined,
              },
              purpose: FORMULA_CANDIDATE,
              promptVersion: EDIT_PROMPT_VERSION,
              llmGeneration: now.generation,
              createdByUserId: as.userId,
              at,
            })
            yield* insertInput({
              runId: row.id,
              tenantId: as.tenantId,
              kind: 'formula',
              text,
              mediaType: null,
              bytes: null,
              digest: sha256(text),
              size: Buffer.byteLength(text, 'utf8'),
            })
            yield* addStep({ tenantId: as.tenantId, runId: row.id, code: 'queued', at })
            return row
          }),
        ),
      )
      yield* Queue.offer(wake, undefined)
      return runView(run, stored, [{ code: 'queued', at }])
    })

  const runDetail: FormulaAssistService['Service']['run'] = (as, runId) =>
    Effect.gen(function* () {
      const row = yield* ownRun(as, runId)
      const request = yield* requestOf(row.id)
      if (request === undefined) return yield* new AssistRunNotFound()
      const steps = yield* usable(stepsOf([row.id]))
      const rounds = yield* usable(formulaRoundsOf(as.tenantId, { runId: row.id }))
      return {
        run: runView(row, request, steps),
        request:
          request.version === 'edit-1'
            ? {
                intent: request.intent,
                instruction: request.instruction,
                rule: request.rule,
                replies: request.replies.map(replyOf),
                source: request.source,
                cases: request.cases,
                before: request.before,
                editorBase: request.editorBase,
              }
            : {
                intent: request.intent,
                instruction: request.instruction,
                rule: request.rule,
                replies: [],
                source: request.source,
                cases: [],
                before: [],
                editorBase: null,
              },
        rounds: rounds.map((round) => roundView(round, request)),
      }
    })

  const conversations: FormulaAssistService['Service']['conversations'] = (as, functionId, page) =>
    Effect.gen(function* () {
      yield* candidates.readDraft(functionId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') {
        return { availability: { state: now.state }, items: [], nextCursor: null }
      }
      const size = pageSize(page.limit, 20)
      const after = readQueryCursor(page.cursor, CONVERSATION_QUERY, ['timestamp', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const rows = yield* usable(
        conversationsOf({
          tenantId: as.tenantId,
          functionId,
          createdByUserId: as.userId,
          generation: now.generation,
          after: after as readonly [string, string] | undefined,
          limit: size,
        }),
      )
      const kept = rows.slice(0, size)
      const runs = yield* usable(
        runsOfConversations({
          tenantId: as.tenantId,
          conversations: kept.map((one) => one.conversation),
          limit: CONVERSATION_MOST,
        }),
      )
      const steps = yield* usable(stepsOf(runs.map((row) => row.id)))
      const items: FormulaConversationView[] = []
      for (const one of kept) {
        const mine = runs.filter((run) => run.conversationId === one.conversation)
        const first = mine[0]
        const latest = mine.at(-1)
        if (first === undefined || latest === undefined) continue
        const view = (row: RunRow) =>
          Effect.map(requestOf(row.id), (request) =>
            request === undefined
              ? undefined
              : runView(
                  row,
                  request,
                  steps.filter((step) => step.runId === row.id),
                ),
          )
        const firstView = yield* view(first)
        const latestView = yield* view(latest)
        // an exchange with nothing left to read is not offered: opening it would find nothing
        if (firstView === undefined || latestView === undefined) continue
        items.push({
          id: one.conversation,
          lastAt: iso(one.lastAt),
          runs: mine.length,
          first: firstView,
          latest: latestView,
        })
      }
      const last = kept.at(-1)
      return {
        availability: { state: 'ready' },
        items,
        nextCursor:
          rows.length > size && last !== undefined
            ? encodeQueryCursor(CONVERSATION_QUERY, [iso(last.lastAt), last.conversation])
            : null,
      }
    })

  const conversationDetail: FormulaAssistService['Service']['conversation'] = (
    as,
    conversationId,
  ) =>
    Effect.gen(function* () {
      // whoever may read the run that began it may read the exchange
      const first = yield* ownRun(as, conversationId)
      if (first.conversationId !== first.id) return yield* new AssistRunNotFound()
      const rows = yield* usable(
        runsOfConversations({
          tenantId: as.tenantId,
          conversations: [conversationId],
          limit: CONVERSATION_MOST,
        }),
      )
      const runs: FormulaRunDetail[] = []
      for (const row of rows) {
        if (row.createdByUserId !== as.userId || row.functionId !== first.functionId) continue
        const detail = yield* runDetail(as, row.id).pipe(
          Effect.catchTag('ASSIST_RUN_NOT_FOUND', () => Effect.succeed(undefined)),
        )
        if (detail !== undefined) runs.push(detail)
      }
      return { runs }
    })

  return {
    service: FormulaAssistService.of({
      overview,
      start,
      run: runDetail,
      conversations,
      conversation: conversationDetail,
    }),
    process,
  }
})
