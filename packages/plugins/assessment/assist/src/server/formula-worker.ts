import { Clock, Data, Duration, Effect, Schema } from 'effect'
import { QueryFailed, transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { Llm } from '@qualy/plugin-llm/server'
import { FormulaCandidates, type EvaluatedCase } from '@qualy/plugin-assessment-formula/plugin'
import { normalizeAtomicSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import type { Principal } from '@qualy/rbac-contract'
import { fixedContractOf, type CompileRefusalView } from '../formula-candidate.ts'
import {
  EditAnswer,
  KeptAnswer,
  ModelEdit,
  cleanQuestions,
  completeSource,
  readParameter,
  candidateCases,
  codeOf,
  contractChanges,
  editPrompt,
  examplesMoved,
  judgeEdit,
  kindsOf,
  repairProblems,
  repairChecks,
  sourceMoved,
  type CandidateCase,
  type ContractChange,
  type EditProblem,
  type EditTask,
  type EditVerdict,
  type OriginalCase,
} from '../formula-edit.ts'
import { FORMULA_CANDIDATE } from '../purposes.ts'
import { evaluateWithRetries } from './formula-flow.ts'
import { keepsContract, readRequest, replyOf, type StoredEdit } from './formula-request.ts'
import { changedLines } from '../line-diff.ts'
import {
  addStep,
  countSteps,
  finishRun,
  formulaRoundsOf,
  holdRun,
  inputOf,
  insertFormulaRound,
  renewLease,
  stepsOf,
  type RunRow,
} from './db.ts'

// A formula run, worked: ask for a candidate, try it through the formula
// plugin's own face, keep it, and ask again while something is left that a
// repair may fix - at most three answers per run, counted across every
// worker that holds it, so a run taken again after its worker was lost does
// not start its budget over. The lease is renewed while the work goes on,
// and every write checks it is still this worker's.
//
// What a round is never becomes anything by itself. Only its author puts a
// candidate into the editor, and saves it there.

/** how many answers one run may ask the model for */
export const FORMULA_MAX_GENERATIONS = 3
/** how long a run stays out of everybody else's hands; renewed while worked */
export const FORMULA_LEASE_MS = 5 * 60_000
const RENEW_EVERY_MS = FORMULA_LEASE_MS / 3
export const FORMULA_RUN_BUDGET_MICROS = 2_000_000n
/** room for a whole formula and what comes with it, within what the route's model allows */
const OUTPUT_TOKENS = 16_000
const RETENTION_DAYS = 30
const DAY = 86_400_000

/** a round as it is kept: what the candidate came to, and what a repair was to be told */
export type RoundRecord =
  | {
      readonly stage: 'refused'
      readonly refusal: CompileRefusalView
      readonly problems: readonly EditProblem[]
      readonly asked: boolean
    }
  | {
      readonly stage: 'compiled'
      readonly contract: { readonly input: object; readonly output: object }
      readonly contractChanges: readonly ContractChange[]
      readonly cases: readonly (CandidateCase & { readonly result: EvaluatedCase | null })[]
      readonly removed: readonly {
        readonly from: number
        readonly name: string
        readonly reason: string
      }[]
      /** cases the model added past what one evaluation runs, by name; absent on rounds kept before */
      readonly dropped?: readonly string[]
      readonly verdict: EditVerdict
      readonly problems: readonly EditProblem[]
      /** whether this round put the model's own disagreeing sums to it */
      readonly asked: boolean
    }

/** why a run stopped asking */
export type EditEnd = 'ready' | 'for-author' | 'budget' | 'no-progress' | 'infrastructure'

/** the lease was taken over or the run ended meanwhile: the worker lets it go */
class LeaseLost extends Data.TaggedError('LeaseLost')<{}> {}

type LlmFailure = Effect.Error<ReturnType<Llm['Service']['generateForPurpose']>>

/** a candidate tried: compiled once for its contract, then on its cases under that contract */
export const tryCandidate = Effect.fn('FormulaWorker.tryCandidate')(function* (
  request: StoredEdit,
  answer: EditAnswer,
  asked: boolean,
  as: Principal,
) {
  const source = answer.sourceTs
  const first = yield* evaluateWithRetries(source, [], as)
  if (first.outcome === 'unavailable') return { record: null, error: first.error }
  if (first.outcome === 'refused') {
    return {
      record: {
        stage: 'refused',
        refusal: first.refusal,
        problems: [{ kind: 'refused', refusal: first.refusal }],
        asked: false,
      } satisfies RoundRecord,
      error: null,
    }
  }
  const contract = { input: first.evaluation.inputSchema, output: first.evaluation.outputSchema }
  const kinds = kindsOf(contract.input)
  const cases = candidateCases(request.cases, answer, kinds)
  const inputChecks = answer.inputChecks.map((check) => {
    const { parameter, value } = check
    const field = Object.hasOwn(contract.input.properties, parameter)
      ? contract.input.properties[parameter]
      : undefined
    const parsed = readParameter(value, kinds[parameter])
    const accepted =
      field === undefined
        ? null
        : 'value' in parsed &&
          validateValue(normalizeAtomicSchema(field), parsed.value).length === 0
    return { ...check, accepted, passed: accepted === check.valid }
  })
  const second = yield* evaluateWithRetries(
    source,
    cases.cases.map((one) => ({
      input: one.input,
      ...(one.expected === null ? {} : { expected: one.expected }),
    })),
    as,
  )
  if (second.outcome === 'unavailable') return { record: null, error: second.error }
  if (second.outcome === 'refused') {
    return {
      record: {
        stage: 'refused',
        refusal: second.refusal,
        problems: [{ kind: 'refused', refusal: second.refusal }],
        asked: false,
      } satisfies RoundRecord,
      error: null,
    }
  }
  const results = second.evaluation.results
  // A check that would re-price or remove one of the author's cases is held
  // to that case as the author wrote it too: tried on the new code as it
  // was, so that taking an example away cannot be what makes the code right.
  const disputable =
    request.intent !== 'check'
      ? []
      : request.cases.flatMap((one, index) => {
          if (one.origin !== 'author' || one.expected === null || one.fits === false) return []
          const kept = cases.cases.find((candidate) => candidate.from === index)
          const moved =
            kept === undefined ||
            kept.change !== 'keep' ||
            kept.expected !== one.expected ||
            JSON.stringify(kept.input) !== JSON.stringify(one.input)
          return moved ? [{ name: one.name, input: one.input, expected: one.expected }] : []
        })
  let originals: OriginalCase[] = []
  if (disputable.length > 0) {
    const third = yield* evaluateWithRetries(
      source,
      disputable.map((one) => ({ input: one.input, expected: one.expected })),
      as,
    )
    if (third.outcome === 'unavailable') return { record: null, error: third.error }
    if (third.outcome === 'evaluated') {
      originals = disputable.map((one, index) => ({
        name: one.name,
        expected: one.expected,
        result: third.evaluation.results[index],
      }))
    }
  }
  const verdict = judgeEdit({
    intent: request.intent,
    asked: answer.asked,
    contractKept: keepsContract(request.fixed, fixedContractOf(second.evaluation)),
    changed: sourceMoved(request.source, source),
    examplesChanged: examplesMoved(request.cases, cases),
    cases,
    results,
    inputChecks,
    originals,
  })
  const problems = repairProblems(request.intent, verdict, asked, answer.asked)
  return {
    record: {
      stage: 'compiled',
      contract,
      contractChanges: contractChanges(request.contract, contract),
      cases: cases.cases.map((one, index) => ({ ...one, result: results[index] ?? null })),
      removed: cases.removed,
      ...(cases.dropped === undefined ? {} : { dropped: cases.dropped }),
      verdict,
      problems,
      asked: problems.some(
        (one) => one.kind === 'model-cases-disagree' || one.kind === 'input-checks',
      ),
    } satisfies RoundRecord,
    error: null,
  }
})

const decodeKept = Schema.decodeUnknownOption(KeptAnswer)

/** what a round came to, as one string: two that are the same did nothing new */
const progressOf = (
  answer: Pick<EditAnswer, 'sourceTs' | 'caseChanges' | 'newCases'>,
  record: RoundRecord,
) => JSON.stringify([codeOf(answer.sourceTs), answer.caseChanges, answer.newCases, record.problems])

/** the most changes so far a request carries, in characters; the rest is left out */
const CHANGES_MOST = 12_000

/** the task a request asks of the model */
export const taskOf = (request: StoredEdit): EditTask => {
  const base = request.conversationBase
  const changes =
    base === undefined || base === null || base.trim() === ''
      ? null
      : changedLines(base, request.source)
  return {
    intent: request.intent,
    // a request kept before turns were: its earlier instructions, as turns
    history:
      request.history ??
      (request.earlier ?? []).map((instruction) => ({ instruction, replies: [] })),
    decisions: request.decisions ?? [],
    changes:
      changes === null || changes.length <= CHANGES_MOST
        ? changes
        : `${changes.slice(0, CHANGES_MOST)}\n…`,
    instruction: request.instruction,
    rule: request.rule,
    replies: request.replies.map(replyOf),
    source: request.source,
    cases: request.cases,
    before: request.before,
  }
}

export const makeFormulaWorker = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const llm = yield* Llm
  const candidates = yield* FormulaCandidates

  // a database that cannot answer is not a refusal anybody decided
  const usable = <A, E, R>(effect: Effect.Effect<A, E | QueryFailed, R | Orm>) =>
    Effect.catchIf(
      withDb(effect),
      (error): error is QueryFailed => error instanceof QueryFailed,
      Effect.die,
    )
  const tried = (...args: Parameters<typeof tryCandidate>) =>
    tryCandidate(...args).pipe(Effect.provideService(FormulaCandidates, candidates))

  /** one claimed formula run, round after round, under a lease kept alive meanwhile */
  return (run: RunRow) =>
    Effect.gen(function* () {
      const functionId = run.functionId
      if (functionId === null) return yield* Effect.die(new Error(`run ${run.id} has no formula`))
      const nowDate = Effect.map(Clock.currentTimeMillis, (now) => new Date(now))
      /** a write made only while the lease is still this worker's */
      const held = <A, E, R>(write: Effect.Effect<A, E, R>) =>
        Effect.gen(function* () {
          const now = yield* nowDate
          const kept = yield* usable(
            transaction(
              Effect.gen(function* () {
                if (
                  !(yield* holdRun({ runId: run.id, leaseGeneration: run.leaseGeneration, now }))
                ) {
                  return false
                }
                yield* write
                return true
              }),
            ),
          )
          if (!kept) return yield* new LeaseLost()
        })
      const step = (code: string) =>
        Effect.flatMap(nowDate, (at) =>
          held(addStep({ tenantId: run.tenantId, runId: run.id, code, at })),
        )
      const finishing = (status: 'succeeded' | 'failed' | 'cancelled', errorCode: string | null) =>
        Effect.flatMap(nowDate, (now) =>
          finishRun({
            runId: run.id,
            leaseGeneration: run.leaseGeneration,
            now,
            status,
            errorCode,
            expiresAt: new Date(now.getTime() + RETENTION_DAYS * DAY),
          }),
        )
      const finish = (status: 'succeeded' | 'failed' | 'cancelled', errorCode: string | null) =>
        usable(finishing(status, errorCode))
      /**
       * Why the run stopped, and the run stopped, in one transaction: a
       * worker lost between the two would leave a run that says it stopped
       * and is taken again - and asks the model again.
       */
      const close = (
        code: string,
        status: 'succeeded' | 'failed' | 'cancelled',
        errorCode: string | null,
      ) =>
        Effect.gen(function* () {
          const at = yield* nowDate
          yield* held(
            Effect.gen(function* () {
              yield* addStep({ tenantId: run.tenantId, runId: run.id, code, at })
              yield* finishing(status, errorCode)
            }),
          )
        })
      /** a run ended by the infrastructure with nothing to show failed; any other ended */
      const endStatus = (reason: string, rounds: number) =>
        reason === 'infrastructure' && rounds === 0 ? ('failed' as const) : ('succeeded' as const)
      const end = (reason: EditEnd, rounds: number, error: string | null = null) =>
        close(`end-${reason}`, endStatus(reason, rounds), error)
      /** a model that gave no answer: the run stops, and says why */
      const noAnswer = (failure: LlmFailure, kept: boolean) =>
        Effect.gen(function* () {
          const cancelled =
            failure._tag === 'LLM_RESULT_DISCARDED' ||
            (failure._tag === 'LLM_REFUSED' &&
              ['tenant-disabled', 'superseded', 'needs-confirmation'].includes(failure.reason))
          const code =
            failure._tag === 'LLM_REFUSED'
              ? failure.reason
              : failure._tag === 'LLM_PROVIDER_FAILED'
                ? failure.kind
                : failure._tag === 'LLM_OUTPUT_INVALID'
                  ? 'output-invalid'
                  : 'discarded'
          // a run that had a candidate before this answer failed keeps it, and says it was interrupted
          return yield* close(
            cancelled ? 'cancelled' : kept ? 'end-interrupted' : 'no-answer',
            cancelled ? 'cancelled' : kept ? 'succeeded' : 'failed',
            code,
          )
        })
      /** whether the formula may still be worked on for its author: theirs, and not archived */
      const stillWorkable = (as: Principal) =>
        Effect.gen(function* () {
          const still = yield* Effect.result(candidates.readDraft(functionId, as))
          if (still._tag === 'Failure') return 'access-lost' as const
          if (still.success.archived) return 'archived' as const
          return null
        })

      const work = Effect.gen(function* () {
        const input = yield* usable(inputOf(run.id))
        const request = input?.text == null ? undefined : readRequest(input.text)
        if (request === undefined || request.version !== 'edit-1') {
          return yield* finish('cancelled', 'input-missing')
        }
        // the requester's authority, asked again before anything is sent
        const as: Principal = {
          tenantId: run.tenantId,
          userId: run.createdByUserId,
          sessionId: 'assist-worker',
        }
        // what an earlier holder already decided stands: a run that says it
        // stopped is finished, never asked again
        const recorded = (yield* usable(stepsOf([run.id]))).map((one) => one.code)
        const stopped = recorded.findLast(
          (code) => code.startsWith('end-') || code === 'no-answer' || code === 'cancelled',
        )
        if (stopped !== undefined) {
          const rounds = (yield* usable(formulaRoundsOf(run.tenantId, { runId: run.id }))).length
          return yield* finish(
            stopped === 'cancelled'
              ? 'cancelled'
              : stopped === 'no-answer'
                ? rounds > 0
                  ? 'succeeded'
                  : 'failed'
                : endStatus(stopped.slice(4), rounds),
            null,
          )
        }
        const unworkable = yield* stillWorkable(as)
        if (unworkable !== null) return yield* close('cancelled', 'cancelled', unworkable)
        const route = yield* withDb(
          llm.availability({
            tenantId: run.tenantId,
            purpose: FORMULA_CANDIDATE,
            dataClass: 'tenant_content',
          }),
        )
        const maxOutputTokens = Math.min(
          OUTPUT_TOKENS,
          route.state === 'ready' ? route.maxOutputTokens : OUTPUT_TOKENS,
        )
        const task = taskOf(request)
        // what an earlier holder kept, and how many answers it already asked for
        const kept = yield* usable(formulaRoundsOf(run.tenantId, { runId: run.id }))
        let generated = yield* usable(countSteps(run.id, 'generate'))
        let rounds = kept.length
        let retryFull = recorded.includes('retry-full')
        let last:
          | {
              source: string
              problems: readonly EditProblem[]
              answer?: Pick<EditAnswer, 'caseChanges' | 'newCases'> & {
                readonly inputChecks?: EditAnswer['inputChecks'] | undefined
              }
              /** what it came to, to tell the next answer that does nothing new */
              print?: string
            }
          | undefined
        let asked = kept.some((row) => (row.verdict as RoundRecord | null)?.asked === true)
        const lastKept = kept.at(-1)
        if (lastKept !== undefined) {
          const record = lastKept.verdict as RoundRecord | null
          if (record === null) return yield* end('infrastructure', rounds, lastKept.evaluationError)
          if (record.problems.length === 0) {
            return yield* end(
              record.stage === 'compiled' && record.verdict.ready ? 'ready' : 'for-author',
              rounds,
            )
          }
          const keptAnswer = decodeKept(lastKept.answer)
          last =
            keptAnswer._tag === 'Some'
              ? {
                  source: lastKept.source,
                  problems: record.problems,
                  answer: keptAnswer.value,
                  print: progressOf(keptAnswer.value, record),
                }
              : { source: lastKept.source, problems: record.problems }
        }
        for (;;) {
          if (generated >= FORMULA_MAX_GENERATIONS) return yield* end('budget', rounds)
          // archived, or no longer theirs, since the last answer: nothing more is sent
          if (generated > 0) {
            const unworkable = yield* stillWorkable(as)
            if (unworkable !== null) return yield* close('cancelled', 'cancelled', unworkable)
          }
          const base = last?.source ?? task.source
          const fullOnly =
            retryFull || (task.intent === 'create' && last === undefined) || base.trim() === ''
          yield* step('generate')
          generated++
          const answered = yield* withDb(
            llm.generateForPurpose({
              tenantId: run.tenantId,
              purpose: FORMULA_CANDIDATE,
              dataClass: 'tenant_content',
              generation: run.llmGeneration,
              schema: ModelEdit,
              objectName: 'formula_edit',
              prompt: editPrompt(task, last, fullOnly),
              maxOutputTokens,
              run: { ref: `assist-run:${run.id}`, budgetMicros: FORMULA_RUN_BUDGET_MICROS },
            }),
          ).pipe(Effect.result)
          // A bad anchor or an undecodable response gets one full-source
          // fallback within the same persistent call and cost budgets. Never
          // try a partial result or send a provider failure back to the model.
          if (answered._tag === 'Failure' && answered.failure._tag !== 'LLM_OUTPUT_INVALID')
            return yield* noAnswer(answered.failure, rounds > 0)
          const response = answered._tag === 'Success' ? answered.success.value : null
          const sourceTs = response === null ? null : completeSource(base, response, fullOnly)
          if (response === null || sourceTs === null) {
            if (!fullOnly && generated < FORMULA_MAX_GENERATIONS) {
              yield* step('retry-full')
              retryFull = true
              continue
            }
            return yield* close(
              rounds > 0 ? 'end-interrupted' : 'no-answer',
              rounds > 0 ? 'succeeded' : 'failed',
              'output-invalid',
            )
          }
          const answer: EditAnswer = {
            ...response,
            sourceTs,
            pending: cleanQuestions(response.pending),
            inputChecks: repairChecks(last?.answer?.inputChecks, response.inputChecks),
          }
          const outcome = yield* tried(request, answer, asked, as)
          rounds++
          const at = yield* nowDate
          yield* held(
            insertFormulaRound({
              tenantId: run.tenantId,
              runId: run.id,
              generation: rounds,
              source: answer.sourceTs,
              answer: Schema.encodeSync(EditAnswer)(answer),
              verdict: outcome.record,
              evaluationError: outcome.error,
              at,
            }),
          )
          const record = outcome.record
          if (record === null) return yield* end('infrastructure', rounds, outcome.error)
          if (record.problems.length === 0) {
            return yield* end(
              record.stage === 'compiled' && record.verdict.ready ? 'ready' : 'for-author',
              rounds,
            )
          }
          // The same code, the same cases and the same problems back: the next
          // request would be this one again. A round that moved the cases, or
          // whose problems changed, has done something and may go on.
          const print = progressOf(answer, record)
          if (last?.print === print) return yield* end('no-progress', rounds)
          last = { source: answer.sourceTs, problems: record.problems, answer, print }
          asked ||= record.asked
        }
      })

      // the lease is renewed while the work goes on; losing it stops the work
      const heartbeat = Effect.gen(function* () {
        for (;;) {
          yield* Effect.sleep(Duration.millis(RENEW_EVERY_MS))
          const now = yield* nowDate
          const kept = yield* usable(
            renewLease({
              runId: run.id,
              leaseGeneration: run.leaseGeneration,
              now,
              leaseMs: FORMULA_LEASE_MS,
            }),
          )
          if (!kept) return yield* new LeaseLost()
        }
      })
      yield* Effect.raceFirst(work, heartbeat).pipe(
        Effect.catchTag('LeaseLost', () =>
          Effect.logInfo(`assist run ${run.id}: lease lost, left to its new holder`),
        ),
      )
    })
})
