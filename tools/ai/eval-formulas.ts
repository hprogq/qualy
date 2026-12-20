// Evaluation B: how well a model writes a scoring formula against a fixed
// contract, and how well it repairs a formula that is wrong.
//
//   node --env-file-if-exists=.env tools/ai/eval-formulas.ts \
//     --dataset tools/ai/samples/terms-formulas.json --profile bailian/qwen4-max --live
//
// Every candidate is tried by the formula plugin's own FormulaCandidates
// face, on a scratch database and the local sandbox: the compiler, the
// contract proof and the case comparison are exactly the product's.
//
// A task is one of two kinds. A generation task asks for a formula from the
// rule; one first answer per repeat is shared by three strategies. A repair
// task starts every strategy from the same given source, which compiles and
// is wrong. The strategies differ only in what a repair is told: `once`
// nothing (for a repair task it asks one review of the source; for a
// generation task it keeps the first answer), `diagnostics` what the
// compiler or the contract check said, `cases` also which confirmed cases
// came out wrong. A request word for word one already answered in the same
// task and repeat is not asked again: its answer is shared, so a difference
// between strategies is a difference in what they were told. Every answer
// is tried afresh; a model that gave no answer ends that strategy.
//
// Each strategy's last source runs once against the held-back cases, apart
// from everything else, and what they said goes only into the report. A
// failure of the infrastructure - at the confirmed cases or the held-back
// ones - takes the attempt out of the measured sample instead of counting
// against the formula.
//
// Every run is a new directory. Each answer is kept with the prompt it
// answered and the model profile that gave it. `--answers <file>` takes
// answers from such a record (a replay, refused for a different profile or
// prompt) or from a file written by hand (a fixture, which names no
// profile) instead of asking. A generation with no answer to take asks the
// model only under `--live`; without it the run stops there. Nothing here
// goes through the gateway or its ledger: this is a developer's tool for
// made-up data and published rules, and it refuses a dataset that declares
// anything else.

import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { Cause, Duration, Effect, Exit, Layer, ManagedRuntime, Redacted, Schema } from 'effect'
import { LanguageModel } from 'effect/ai'
import { FetchHttpClient } from 'effect/http'
import * as OpenAiClient from '@effect/ai-openai-compat/OpenAiClient'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { profileByCode, type ModelProfile } from '@qualy/plugin-llm/profiles'
import { createTestContext } from '@qualy/plugin-database/testkit'
import { installProductMessages } from '@qualy/text/node'
import { sandboxLocalLayer } from '@qualy/plugin-sandbox/testkit'
import { formulaAuthoringLocalLayer } from '@qualy/plugin-assessment-formula/testkit'
import {
  FormulaCandidates,
  MAX_EVALUATION_CASES,
  type DraftPreview,
  type EvaluatedCase,
} from '@qualy/plugin-assessment-formula/plugin'
import { candidatesLayer } from '@qualy/plugin-assessment-formula/server/candidates'
import {
  FORMULA_PROMPT_VERSION,
  FormulaAnswer,
  HANDLED_BY,
  failureOwner,
  firstPrompt,
  holdoutPassed,
  judgeEvaluation,
  mergeCases,
  refusalView,
  refusedRound,
  repairPrompt,
  type CandidateFailure,
  type ExpectedCase,
  type RepairFeedback,
  type RoundVerdict,
} from '@qualy/plugin-assessment-assist/formula-candidate'
// the formula suites' own assembly and fixture: a tenant, and authors who
// may write formulas and nothing else
import {
  seedFormulaFixture,
  servicesFor,
} from '../../packages/plugins/assessment/formula/tests/support/stack.ts'
import { layer as formulaLayer } from '../../packages/plugins/assessment/formula/src/server/index.ts'
import { canonicalizeValues } from '../../packages/core/value-schema/src/values.ts'
import { scoringBudgetLayer } from '../../packages/plugins/assessment/formula/src/scoring/budget.ts'

const Case = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  input: Schema.Record(Schema.String, Schema.Unknown),
  expected: Schema.String.check(
    Schema.isPattern(/^-?\d{1,8}(?:\.\d{1,4})?$/),
    Schema.isMaxLength(63),
  ),
})

const Task = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1)),
  rule: Schema.String,
  scope: Schema.String,
  contractSource: Schema.String,
  parameters: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      kind: Schema.Literals(['choice', 'integer', 'decimal', 'boolean', 'text', 'date']),
      meaning: Schema.String,
    }),
  ),
  /** a source known to be right, which fixes the contract and proves the cases */
  reference: Schema.String,
  /** for a repair task: the source every strategy starts from, which compiles and is wrong */
  start: Schema.optional(Schema.String),
  confirmed: Schema.Array(Case),
  holdout: Schema.Array(Case),
  /** parts of the rule a correct answer leaves to somebody else */
  expectedExclusions: Schema.Array(
    Schema.Struct({ rule: Schema.String, handledBy: Schema.Literals(HANDLED_BY) }),
  ),
})
type Task = typeof Task.Type

const Dataset = Schema.Struct({
  name: Schema.String,
  /** what the tasks are: only made-up data and published rules may be sent from here */
  dataClass: Schema.Literals(['synthetic', 'public']),
  source: Schema.optional(Schema.String),
  tasks: Schema.Array(Task),
})
type Dataset = typeof Dataset.Type

const STRATEGIES = ['once', 'diagnostics', 'cases'] as const
type Strategy = (typeof STRATEGIES)[number]

const { values } = parseArgs({
  options: {
    dataset: { type: 'string' },
    profile: { type: 'string', default: 'bailian/qwen4-max' },
    repeats: { type: 'string', default: '1' },
    generations: { type: 'string', default: '3' },
    out: { type: 'string', default: 'data/ai-eval' },
    answers: { type: 'string', multiple: true },
    live: { type: 'boolean', default: false },
  },
})

if (values.dataset === undefined) {
  console.error(
    'usage: eval-formulas --dataset <file> [--profile p] [--repeats n] [--generations n]' +
      ' [--answers progress.jsonl]... [--live]',
  )
  process.exit(2)
}

const profile = profileByCode(values.profile)
if (profile === undefined) throw new Error(`unknown profile ${values.profile}`)
const datasetFile = path.resolve(values.dataset)
const datasetText = fs.readFileSync(datasetFile, 'utf8')
const dataset = Schema.decodeUnknownSync(Dataset)(JSON.parse(datasetText))
if (!profile.dataClasses.includes(dataset.dataClass)) {
  throw new Error(`${profile.code} may not receive ${dataset.dataClass} data`)
}
const repeats = Math.max(1, Number.parseInt(values.repeats, 10) || 1)
const maxGenerations = Math.min(5, Math.max(1, Number.parseInt(values.generations, 10) || 3))

/** how often, and after how long, a busy compiler or sandbox is asked again */
const INFRASTRUCTURE_RETRIES = [1_000, 2_000, 4_000]

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** JSON with object keys in one order, so two inputs that say the same thing compare equal */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : held,
  )

// --- the dataset must hold before anything is sent or started ---

const datasetProblems = (data: Dataset): string[] => {
  const problems: string[] = []
  const ids = new Set<string>()
  for (const task of data.tasks) {
    const at = `task ${task.id}`
    if (ids.has(task.id)) problems.push(`${at}: the id is used twice`)
    ids.add(task.id)
    for (const [group, cases] of [
      ['confirmed', task.confirmed],
      ['holdout', task.holdout],
    ] as const) {
      if (cases.length === 0) problems.push(`${at}: no ${group} cases`)
      if (cases.length > MAX_EVALUATION_CASES) {
        problems.push(`${at}: ${cases.length} ${group} cases, past ${MAX_EVALUATION_CASES}`)
      }
    }
    const names = task.parameters.map((one) => one.name)
    if (new Set(names).size !== names.length) problems.push(`${at}: a parameter is named twice`)
    for (const name of names) {
      if (!new RegExp(`(^|\\W)${name}:`).test(task.contractSource)) {
        problems.push(`${at}: parameter ${name} is not in the contract`)
      }
    }
    for (const [what, source] of [
      ['the reference', task.reference],
      ['the starting source', task.start],
    ] as const) {
      if (source !== undefined && !source.includes(task.contractSource)) {
        problems.push(`${at}: ${what} does not carry the contract the model is given`)
      }
    }
    const seen = new Map<string, string>()
    for (const [group, cases] of [
      ['confirmed', task.confirmed],
      ['holdout', task.holdout],
    ] as const) {
      for (const one of cases) {
        const keys = Object.keys(one.input).sort()
        if (canonical(keys) !== canonical([...names].sort())) {
          problems.push(`${at}: ${group} case ${one.name} does not name exactly the parameters`)
        }
        const key = canonical(one.input)
        const before = seen.get(key)
        if (before !== undefined) {
          problems.push(`${at}: ${group} case ${one.name} repeats the input of ${before}`)
        }
        seen.set(key, `${group} case ${one.name}`)
      }
    }
  }
  return problems
}

const problems = datasetProblems(dataset)
if (problems.length > 0) {
  console.error(`the dataset does not hold:\n${problems.map((one) => `- ${one}`).join('\n')}`)
  process.exit(2)
}

// --- the run: a new directory, under a lock taken in one step ---

const outRoot = path.resolve(values.out)
fs.mkdirSync(outRoot, { recursive: true })
const lockFile = path.join(outRoot, '.formulas.lock')
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const runId = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-b-${randomBytes(3).toString('hex')}`
const takeLock = (): void => {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, runId }), { flag: 'wx' })
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const held = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { pid: number; runId: string }
      if (alive(held.pid)) {
        throw new Error(
          `run ${held.runId} (pid ${held.pid}) is still going; wait for it or stop it`,
          { cause: error },
        )
      }
      // the run that held it is gone; take the lock over once
      fs.rmSync(lockFile, { force: true })
    }
  }
  throw new Error('could not take the lock')
}
takeLock()
process.on('exit', () => {
  // only a lock that is still ours is let go
  try {
    const held = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { pid: number }
    if (held.pid === process.pid) fs.rmSync(lockFile, { force: true })
  } catch {
    // already gone
  }
})
process.on('SIGINT', () => process.exit(130))
const runDir = path.join(outRoot, runId)
fs.mkdirSync(runDir)
const progressFile = path.join(runDir, 'progress.jsonl')
fs.writeFileSync(progressFile, '', { flag: 'wx' })

type Messages = ReturnType<typeof firstPrompt>
type Kind = 'generate' | 'repair'
const kindOf = (task: Task): Kind => (task.start === undefined ? 'generate' : 'repair')

/** one generation, as recorded: what was asked, what came back, what it established */
interface Generation {
  readonly kind: 'generation'
  readonly key: string
  readonly taskId: string
  readonly repeat: number
  /** null for a generation task's first answer, which every strategy shares */
  readonly strategy: Strategy | null
  readonly generation: number
  readonly promptSha256: string
  /** what was sent, kept with the run (never with the repository) */
  readonly prompt: Messages
  /**
   * where the answer came from: the model now, an answer taken from a file,
   * or the same request answered earlier in this task and repeat
   */
  readonly origin: 'model' | 'recorded' | 'shared'
  readonly sharedFrom: string | null
  /** the model profile that gave the answer; null for a hand-written one */
  readonly answeredBy: string | null
  readonly latencyMs: number | null
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly costMicros: number | null
  /** the decoded answer; kept because the dataset is made up or published */
  readonly answer: FormulaAnswer | null
  /** why there is no answer: the provider's or the decoder's tag */
  readonly modelError: string | null
  /** what the failure said, in full, for whoever reads the run */
  readonly modelErrorDetail: string | null
  readonly verdict: RoundVerdict | null
  /** an evaluation that could not run for a reason that was not the formula's */
  readonly evaluationError: string | null
  readonly infrastructureRetries: number
  readonly omittedSuggestions: readonly { readonly name: string; readonly reason: string }[]
}

/** one group of cases run on a source: not run, not runnable now, or what came back case by case */
type CaseRun =
  | { readonly status: 'not-run' }
  | { readonly status: 'unavailable'; readonly error: string; readonly retries: number }
  | {
      readonly status: 'completed'
      readonly passed: number
      readonly count: number
      readonly all: boolean
      readonly retries: number
      /** each case's name and whether it passed, in the dataset's order */
      readonly cases: readonly { readonly name: string; readonly passed: boolean }[]
      /** the cases that did not pass, with what came out, for the report only */
      readonly failures: readonly { readonly name: string; readonly result: EvaluatedCase }[]
    }

/**
 * Why a strategy stopped. `passed`: every confirmed case passed. `budget`:
 * the generations ran out. `nothing-to-say`: there was nothing this
 * strategy may tell a repair. `no-answer`: the model gave none.
 * `no-progress`: the model gave back the source it was asked to repair, so
 * the next request would be the same one again. `infrastructure`: the last
 * answer, or the starting source, could not be tried.
 */
type EndReason =
  | 'passed'
  | 'budget'
  | 'nothing-to-say'
  | 'no-answer'
  | 'no-progress'
  | 'infrastructure'

/** one strategy's end */
interface Outcome {
  readonly kind: 'outcome'
  readonly taskKind: Kind
  readonly taskId: string
  readonly repeat: number
  readonly strategy: Strategy
  readonly generations: number
  readonly endReason: EndReason
  readonly regressionPassed: boolean
  /** the last source on the confirmed cases and on the held-back ones, each run on its own */
  readonly confirmed: CaseRun
  readonly holdout: CaseRun
  /** for a repair task: the starting source on both groups, and what passed there and fails now */
  readonly baseline: { readonly confirmed: CaseRun; readonly holdout: CaseRun } | null
  readonly regressions: readonly string[] | null
  readonly finalSourceSha256: string | null
}

/** answers taken from files, by key, with the prompt they answered and who gave them */
const recorded = new Map<
  string,
  { answer: FormulaAnswer; promptSha256: string | null; answeredBy: string | null }
>()
for (const file of values.answers ?? []) {
  for (const line of fs.readFileSync(path.resolve(file), 'utf8').split('\n')) {
    if (line.trim() === '') continue
    const row = JSON.parse(line) as {
      kind?: unknown
      key?: unknown
      answer?: unknown
      promptSha256?: unknown
      answeredBy?: unknown
    }
    if (row.kind !== 'generation' || typeof row.key !== 'string' || row.answer == null) continue
    const answeredBy = typeof row.answeredBy === 'string' ? row.answeredBy : null
    // a replay is attributed to the model that answered, so it must be that model
    if (answeredBy !== null && answeredBy !== profile.code) {
      throw new Error(
        `${row.key} in ${file} was answered by ${answeredBy}; replay it with --profile ${answeredBy}`,
      )
    }
    recorded.set(row.key, {
      answer: Schema.decodeUnknownSync(FormulaAnswer)(row.answer),
      promptSha256: typeof row.promptSha256 === 'string' ? row.promptSha256 : null,
      answeredBy,
    })
  }
}

// --- the product's evaluator, on a scratch database ---

// what the server says, it says from the compiled messages, as a started server does
await installProductMessages(path.resolve(import.meta.dirname, '../..'))
const db = await createTestContext('ai-eval-formulas')
const runtime = ManagedRuntime.make(
  candidatesLayer.pipe(
    Layer.provideMerge(
      formulaLayer.pipe(
        Layer.provide(sandboxLocalLayer({ size: 1, variant: 'release' })),
        Layer.provide(formulaAuthoringLocalLayer),
      ),
    ),
    Layer.provideMerge(servicesFor(db.url)),
    Layer.provideMerge(scoringBudgetLayer),
  ),
)

// whatever stops the run, the scratch database goes with it
try {
  const fixture = await runtime.runPromise(seedFormulaFixture(`ai-eval-${runId.toLowerCase()}`))
  const author = fixture.principal(fixture.authorA)

  type Tried =
    | {
        readonly ok: true
        readonly value: DraftPreview & { readonly results: readonly EvaluatedCase[] }
        readonly retries: number
      }
    | { readonly ok: false; readonly failure: CandidateFailure; readonly retries: number }

  /** one evaluation, asked again while the infrastructure is busy, never re-generated */
  const tryCandidate = async (
    source: string,
    cases: readonly { readonly input: unknown; readonly expected?: string }[],
  ): Promise<Tried> => {
    for (let retries = 0; ; retries++) {
      // the candidate's own failures come back as a result; anything left
      // in the failure channel is the assembly failing to start, or a defect
      const exit = await runtime.runPromiseExit(
        Effect.gen(function* () {
          const candidates = yield* FormulaCandidates
          return yield* candidates.evaluate(source, cases, author)
        }).pipe(Effect.result),
      )
      if (Exit.isFailure(exit)) throw new Error(`evaluation died: ${Cause.pretty(exit.cause)}`)
      if (exit.value._tag === 'Success') return { ok: true, value: exit.value.success, retries }
      const error = exit.value.failure
      const wait = INFRASTRUCTURE_RETRIES[retries]
      if (failureOwner(error._tag) !== 'infrastructure' || wait === undefined) {
        return { ok: false, failure: error, retries }
      }
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }

  /** a group of cases on a source that compiles under the fixed contract */
  const runGroup = async (source: string, cases: readonly ExpectedCase[]): Promise<CaseRun> => {
    const tried = await tryCandidate(source, cases)
    if (!tried.ok) {
      // a source that compiled once compiles again: anything else is the infrastructure's
      return { status: 'unavailable', error: tried.failure._tag, retries: tried.retries }
    }
    const tally = holdoutPassed(cases, tried.value.results)
    return {
      status: 'completed',
      passed: tally.passed,
      count: tally.count,
      all: tally.all,
      retries: tried.retries,
      cases: cases.map((one, index) => ({
        name: one.name,
        passed: tried.value.results[index]?.passed === true,
      })),
      failures: tried.value.results.flatMap((result, index) =>
        result.passed === true ? [] : [{ name: cases[index]!.name, result }],
      ),
    }
  }

  // --- asking ---

  const KEYS: Record<ModelProfile['provider'], { key: string; url?: string; fixed?: string }> = {
    bailian: { key: 'QUALY_LLM_BAILIAN_API_KEY', url: 'QUALY_LLM_BAILIAN_BASE_URL' },
    tokenhub: { key: 'QUALY_LLM_TOKENHUB_API_KEY', fixed: 'https://tokenhub.tencentmaas.com/v1' },
    openai: { key: 'QUALY_LLM_OPENAI_API_KEY', fixed: 'https://api.openai.com/v1' },
  }

  const microsOf = (tokens: number, yuanPerMillion: number) => Math.ceil(tokens * yuanPerMillion)

  const askModel = (messages: Messages) =>
    Effect.gen(function* () {
      const access = KEYS[profile.provider]
      const apiKey = process.env[access.key]?.trim()
      const apiUrl = (access.fixed ?? process.env[access.url!]?.trim())?.replace(/\/+$/, '')
      if (!apiKey || !apiUrl) return yield* Effect.die(new Error(`${access.key} must be set`))
      const client = yield* OpenAiClient.make({ apiKey: Redacted.make(apiKey), apiUrl })
      const model = yield* OpenAiLanguageModel.make({
        model: profile.model,
        config: { ...profile.requestExtras },
      }).pipe(Effect.provideService(OpenAiClient.OpenAiClient, client))
      return yield* LanguageModel.generateObject({
        prompt: messages,
        schema: FormulaAnswer,
        objectName: 'formula_candidate',
      }).pipe(
        OpenAiLanguageModel.withConfigOverride({ max_output_tokens: 8000 }),
        Effect.provideService(LanguageModel.LanguageModel, model),
        Effect.timeout(Duration.seconds(300)),
      )
    }).pipe(Effect.provide(FetchHttpClient.layer))

  const DETAIL_MAX = 8_000

  /** the answers given in this task and repeat, by the prompt they answered */
  let answered = new Map<
    string,
    { answer: FormulaAnswer; key: string; answeredBy: string | null }
  >()

  /** how one task's inputs are told apart: by their canonical values under the fixed contract */
  const keyOfs = new Map<string, (input: Readonly<Record<string, unknown>>) => string>()

  /** an answer tried on the confirmed cases and the suggestions, as one round */
  const judge = async (
    task: Task,
    source: string,
    suggestions: FormulaAnswer['suggestedCases'],
  ) => {
    const confirmed: readonly ExpectedCase[] = task.confirmed
    const merged = mergeCases(confirmed, suggestions, task.parameters, keyOfs.get(task.id))
    if (!merged.ok) throw new Error(`${task.id}: ${merged.count} confirmed cases do not fit`)
    const tried = await tryCandidate(source, merged.cases)
    let verdict: RoundVerdict | null = null
    let evaluationError: string | null = null
    if (tried.ok) {
      verdict = judgeEvaluation(tried.value, merged, confirmed, fixedContracts.get(task.id)!)
    } else {
      const refusal = refusalView(tried.failure)
      if (refusal === undefined) evaluationError = tried.failure._tag
      else verdict = refusedRound(refusal, confirmed.length)
    }
    return { verdict, evaluationError, retries: tried.retries, omitted: merged.omitted }
  }

  /** asks for (or takes, or shares) the answer under one key, tries it, records the round */
  const generate = async (
    task: Task,
    key: string,
    meta: Pick<Generation, 'taskId' | 'repeat' | 'strategy' | 'generation'>,
    messages: Messages,
  ): Promise<Generation> => {
    const promptSha256 = sha256(JSON.stringify(messages))
    let answer: FormulaAnswer | null = null
    let origin: Generation['origin'] = 'model'
    let sharedFrom: string | null = null
    let answeredBy: string | null = null
    let latencyMs: number | null = null
    let inputTokens: number | null = null
    let outputTokens: number | null = null
    let modelError: string | null = null
    let modelErrorDetail: string | null = null
    const earlier = answered.get(promptSha256)
    const kept = recorded.get(key)
    if (earlier !== undefined) {
      ;({ answer, answeredBy } = earlier)
      origin = 'shared'
      sharedFrom = earlier.key
    } else if (kept !== undefined) {
      if (kept.promptSha256 !== null && kept.promptSha256 !== promptSha256) {
        throw new Error(`the answer recorded for ${key} answered a different prompt`)
      }
      ;({ answer, answeredBy } = kept)
      origin = 'recorded'
    } else {
      if (!values.live) {
        throw new Error(`no recorded answer for ${key}; pass --live to ask ${profile.code}`)
      }
      answeredBy = profile.code
      const started = Date.now()
      const exit = await Effect.runPromiseExit(askModel(messages))
      latencyMs = Date.now() - started
      if (Exit.isSuccess(exit)) {
        answer = exit.value.value
        inputTokens = exit.value.usage.inputTokens.total ?? null
        outputTokens = exit.value.usage.outputTokens.total ?? null
      } else {
        const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail') as
          | { error?: { reason?: { _tag?: string }; _tag?: string } }
          | undefined
        modelError = failure?.error?.reason?._tag ?? failure?.error?._tag ?? 'defect'
        modelErrorDetail = Cause.pretty(exit.cause).slice(0, DETAIL_MAX)
      }
    }
    // only an answer is shared; a request that got none is not answered
    if (answer !== null && earlier === undefined) {
      answered.set(promptSha256, { answer, key, answeredBy })
    }
    // every answer is tried afresh: a failure of the infrastructure is not the answer's
    const judged =
      answer === null
        ? { verdict: null, evaluationError: null, retries: 0, omitted: [] }
        : await judge(task, answer.source, answer.suggestedCases)
    const row: Generation = {
      kind: 'generation',
      key,
      ...meta,
      promptSha256,
      prompt: messages,
      origin,
      sharedFrom,
      answeredBy,
      latencyMs,
      inputTokens,
      outputTokens,
      costMicros:
        inputTokens === null || outputTokens === null
          ? null
          : microsOf(inputTokens, profile.price.input) +
            microsOf(outputTokens, profile.price.output),
      answer,
      modelError,
      modelErrorDetail,
      verdict: judged.verdict,
      evaluationError: judged.evaluationError,
      infrastructureRetries: judged.retries,
      omittedSuggestions: judged.omitted,
    }
    fs.appendFileSync(progressFile, `${JSON.stringify(row)}\n`)
    console.log(
      `${key} [${origin}${sharedFrom ? ` ${sharedFrom}` : ''}]: ${saidOf(row.verdict, row.modelError ?? row.evaluationError)}`,
    )
    return row
  }

  const saidOf = (verdict: RoundVerdict | null, error: string | null) =>
    error ??
    (verdict === null
      ? 'nothing'
      : !verdict.compiled
        ? `refused (${verdict.feedback?.kind === 'refused' ? verdict.feedback.refusal.tag : '?'})`
        : `${verdict.confirmedPassed}/${verdict.confirmedCount} confirmed${verdict.contractKept ? '' : ', contract changed'}`)

  /** a source as a strategy holds it between generations */
  interface Round {
    readonly source: string
    readonly verdict: RoundVerdict | null
    readonly evaluationError: string | null
  }

  const STOP = Symbol('stop')

  /**
   * What the next repair request tells the model, or STOP. A strategy tells
   * only what it may: `once` nothing, `diagnostics` the compiler's and the
   * contract check's findings, `cases` the failed confirmed cases too. A
   * repair task's first request is always made - with nothing to tell it is
   * a review of the given source.
   */
  const nextRequest = (
    kind: Kind,
    strategy: Strategy,
    shown: Round,
    asked: number,
  ): RepairFeedback | undefined | typeof STOP => {
    if (shown.evaluationError !== null || shown.verdict === null) return STOP
    const said = shown.verdict.regressionPassed ? undefined : shown.verdict.feedback
    const allowed =
      strategy === 'cases'
        ? said
        : strategy === 'diagnostics' && said?.kind !== 'cases-failed'
          ? said
          : undefined
    if (allowed !== undefined) return allowed
    return kind === 'repair' && asked === 0 ? undefined : STOP
  }

  // --- the reference: every case must pass on it before a candidate is judged ---

  const fixedContracts = new Map<string, string>()
  for (const task of dataset.tasks) {
    const confirmed = await tryCandidate(task.reference, task.confirmed)
    const held = await tryCandidate(task.reference, task.holdout)
    if (!confirmed.ok || !held.ok) {
      const failure = confirmed.ok ? (held.ok ? null : held.failure) : confirmed.failure
      throw new Error(`${task.id}: the reference could not be tried: ${JSON.stringify(failure)}`)
    }
    if (confirmed.value.contractSha256 !== held.value.contractSha256) {
      throw new Error(`${task.id}: the reference compiled to two contracts`)
    }
    const both = [...confirmed.value.results, ...held.value.results]
    const cases = [...task.confirmed, ...task.holdout]
    if (both.length !== cases.length || both.some((one) => one.passed !== true)) {
      throw new Error(`${task.id}: the reference fails its own cases: ${JSON.stringify(both)}`)
    }
    fixedContracts.set(task.id, confirmed.value.contractSha256)
    // inputs told apart as the contract reads them: '0.1' and '0.10' are one value
    const properties = confirmed.value.inputSchema.properties
    const keyOf = (input: Readonly<Record<string, unknown>>) =>
      canonical(canonicalizeValues(properties, input))
    keyOfs.set(task.id, keyOf)
    const seen = new Map<string, string>()
    for (const one of cases) {
      const before = seen.get(keyOf(one.input))
      if (before !== undefined) {
        throw new Error(`${task.id}: case ${one.name} is the same input as case ${before}`)
      }
      seen.set(keyOf(one.input), one.name)
    }
    if (task.start !== undefined) {
      const started = await tryCandidate(task.start, task.confirmed)
      if (!started.ok || started.value.contractSha256 !== confirmed.value.contractSha256) {
        throw new Error(`${task.id}: the starting source does not compile to the fixed contract`)
      }
    }
  }

  const answerSources = new Set([...recorded.values()].map((one) => one.answeredBy))
  fs.writeFileSync(
    path.join(runDir, 'run.json'),
    JSON.stringify(
      {
        runId,
        dataset: dataset.name,
        datasetFile: path.relative(process.cwd(), datasetFile),
        datasetSha256: sha256(datasetText),
        profile: profile.code,
        promptVersion: FORMULA_PROMPT_VERSION,
        repeats,
        maxGenerations,
        strategies: STRATEGIES,
        fixedContracts: Object.fromEntries(fixedContracts),
        answersFrom: values.answers ?? [],
        live: values.live,
        // whether any taken answer was written by hand rather than recorded from a model
        handWritten: answerSources.has(null),
        startedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    { flag: 'wx' },
  )

  // --- the runs ---

  const generations: Generation[] = []
  const outcomes: Outcome[] = []
  /** each repair task's starting source, tried once per repeat */
  const starts: { readonly retries: number; readonly unavailable: boolean }[] = []
  const retriesOf = (run: CaseRun | undefined) =>
    run !== undefined && run.status !== 'not-run' ? run.retries : 0
  const roundOf = (row: Generation): Round => ({
    source: row.answer!.source,
    verdict: row.verdict,
    evaluationError: row.evaluationError,
  })
  for (const task of dataset.tasks) {
    const kind = kindOf(task)
    const confirmed: readonly ExpectedCase[] = task.confirmed
    for (let repeat = 1; repeat <= repeats; repeat++) {
      answered = new Map()
      const base = `${task.id}#${repeat}`
      // where every strategy starts: the shared first answer, or the given source
      let start: Round | null
      let baseline: Outcome['baseline'] = null
      let used = 0
      if (kind === 'generate') {
        const first = await generate(
          task,
          `${base}#g1`,
          { taskId: task.id, repeat, strategy: null, generation: 1 },
          firstPrompt(task, confirmed),
        )
        generations.push(first)
        start = first.answer === null ? null : roundOf(first)
        used = 1
      } else {
        const judged = await judge(task, task.start!, [])
        start = {
          source: task.start!,
          verdict: judged.verdict,
          evaluationError: judged.evaluationError,
        }
        baseline = {
          confirmed: await runGroup(task.start!, task.confirmed),
          holdout: await runGroup(task.start!, task.holdout),
        }
        // counted once for the task and repeat, however many strategies start from it
        starts.push({
          retries: judged.retries + retriesOf(baseline.confirmed) + retriesOf(baseline.holdout),
          unavailable:
            judged.evaluationError !== null ||
            baseline.confirmed.status === 'unavailable' ||
            baseline.holdout.status === 'unavailable',
        })
        console.log(`${base} start: ${saidOf(judged.verdict, judged.evaluationError)}`)
      }
      for (const strategy of STRATEGIES) {
        let shown = start
        let count = used
        let endReason: EndReason = 'nothing-to-say'
        if (shown === null) endReason = 'no-answer'
        while (shown !== null) {
          if (shown.evaluationError !== null) {
            endReason = 'infrastructure'
            break
          }
          if (shown.verdict?.regressionPassed === true && !(kind === 'repair' && count === 0)) {
            endReason = 'passed'
            break
          }
          if (count >= maxGenerations) {
            endReason = 'budget'
            break
          }
          const request = nextRequest(kind, strategy, shown, count - used)
          if (request === STOP) {
            endReason = 'nothing-to-say'
            break
          }
          count++
          const next = await generate(
            task,
            `${base}#${strategy}#g${count}`,
            { taskId: task.id, repeat, strategy, generation: count },
            repairPrompt(task, confirmed, shown.source, request),
          )
          generations.push(next)
          if (next.answer === null) {
            endReason = 'no-answer'
            break
          }
          // the same source answers the same: asking again would be the same request
          const unchanged = next.answer.source === shown.source
          shown = roundOf(next)
          if (unchanged) {
            endReason = 'no-progress'
            break
          }
        }
        const usable =
          shown !== null &&
          shown.verdict?.compiled === true &&
          shown.verdict.contractKept &&
          shown.evaluationError === null
        const finalConfirmed: CaseRun =
          shown === null
            ? { status: 'not-run' }
            : shown.evaluationError !== null
              ? { status: 'unavailable', error: shown.evaluationError, retries: 0 }
              : usable
                ? await runGroup(shown.source, task.confirmed)
                : { status: 'not-run' }
        const finalHoldout: CaseRun = usable
          ? await runGroup(shown!.source, task.holdout)
          : { status: 'not-run' }
        const passedNames = (run: CaseRun) =>
          run.status === 'completed'
            ? run.cases.filter((one) => one.passed).map((one) => one.name)
            : []
        const regressions =
          baseline === null
            ? null
            : (() => {
                const now = new Set([...passedNames(finalConfirmed), ...passedNames(finalHoldout)])
                return [
                  ...passedNames(baseline.confirmed),
                  ...passedNames(baseline.holdout),
                ].filter((name) => !now.has(name))
              })()
        const outcome: Outcome = {
          kind: 'outcome',
          taskKind: kind,
          taskId: task.id,
          repeat,
          strategy,
          generations: count,
          endReason,
          regressionPassed: shown?.verdict?.regressionPassed === true,
          confirmed: finalConfirmed,
          holdout: finalHoldout,
          baseline,
          regressions,
          finalSourceSha256: shown === null ? null : sha256(shown.source),
        }
        fs.appendFileSync(progressFile, `${JSON.stringify(outcome)}\n`)
        outcomes.push(outcome)
        const tally = (run: CaseRun) =>
          run.status === 'completed' ? `${run.passed}/${run.count}` : run.status
        console.log(
          `${base} ${strategy}: ${outcome.generations} generation(s), ${endReason}, confirmed ${tally(finalConfirmed)}, holdout ${tally(finalHoldout)}${regressions === null ? '' : `, regressions ${regressions.length}`}`,
        )
      }
    }
  }

  // --- the summary ---

  const share = (flags: readonly boolean[]) =>
    flags.length === 0 ? null : flags.filter(Boolean).length / flags.length
  const mean = (numbers: readonly number[]) =>
    numbers.length === 0 ? null : numbers.reduce((sum, one) => sum + one, 0) / numbers.length
  const completedAll = (run: CaseRun) => run.status === 'completed' && run.all
  const unavailable = (one: Outcome) =>
    one.confirmed.status === 'unavailable' ||
    one.holdout.status === 'unavailable' ||
    one.baseline?.confirmed.status === 'unavailable' ||
    one.baseline?.holdout.status === 'unavailable'
  /**
   * Auxiliary, and coarse: of the parts a correct answer leaves to others,
   * how many the first answer named a part of the same kind for, counted
   * part by part. Only the kind is compared - not which part of the rule
   * the answer meant, nor whether its words say anything.
   */
  const exclusionKindCoverage = (task: Task, firsts: readonly Generation[]) => {
    let expected = 0
    let matched = 0
    for (const one of firsts.filter((row) => row.answer !== null)) {
      for (const kind of HANDLED_BY) {
        const want = task.expectedExclusions.filter((part) => part.handledBy === kind).length
        const said = one.answer!.excluded.filter((part) => part.handledBy === kind).length
        expected += want
        matched += Math.min(want, said)
      }
    }
    return expected === 0 ? null : matched / expected
  }

  const asks = generations.filter((one) => one.origin === 'model')
  const costs = asks.map((one) => one.costMicros)
  const summary = {
    runId,
    profile: profile.code,
    promptVersion: FORMULA_PROMPT_VERSION,
    /** who gave the answers this run judged: model profiles, and `hand-written` for a fixture */
    answeredBy: [...new Set(generations.map((one) => one.answeredBy ?? 'hand-written'))].sort(),
    // The held-back cases are cells of the same rule the prompt shows in full:
    // they test whether what was not given as an example was written right,
    // not whether the model can reach facts it was never shown.
    tasks: Object.fromEntries(
      dataset.tasks.map((task) => {
        const asked = generations.filter((one) => one.taskId === task.id && one.strategy === null)
        // a first answer the infrastructure could not try says nothing about the model's formula
        const firsts = asked.filter((one) => one.evaluationError === null)
        const mine = outcomes.filter((one) => one.taskId === task.id)
        return [
          task.id,
          {
            kind: kindOf(task),
            ...(kindOf(task) === 'generate'
              ? {
                  first: {
                    attempts: asked.length,
                    /** the denominator of the rates below */
                    judged: firsts.length,
                    infrastructureFailures: asked.length - firsts.length,
                    answeredRate: share(firsts.map((one) => one.answer !== null)),
                    compiledRate: share(firsts.map((one) => one.verdict?.compiled === true)),
                    contractKeptRate: share(
                      firsts.map((one) => one.verdict?.contractKept === true),
                    ),
                    regressionPassedRate: share(
                      firsts.map((one) => one.verdict?.regressionPassed === true),
                    ),
                    exclusionKindCoverage: exclusionKindCoverage(task, firsts),
                  },
                }
              : {}),
            strategies: Object.fromEntries(
              STRATEGIES.map((strategy) => {
                const runs = mine.filter((one) => one.strategy === strategy)
                const valid = runs.filter((one) => !unavailable(one))
                const ran = valid.filter((one) => one.holdout.status === 'completed')
                return [
                  strategy,
                  {
                    attempts: runs.length,
                    /** attempts the infrastructure could take whole: the denominator below */
                    valid: valid.length,
                    infrastructureFailures: runs.length - valid.length,
                    regressionPassedRate: share(valid.map((one) => one.regressionPassed)),
                    /** the held-back runs that completed: the denominator of the next rate */
                    holdoutRuns: ran.length,
                    holdoutAllRate: share(ran.map((one) => completedAll(one.holdout))),
                    /**
                     * The main measure: every confirmed and every held-back case
                     * right, as the last source's own runs of both groups said.
                     */
                    bothAllRate: share(
                      valid.map(
                        (one) =>
                          one.regressionPassed &&
                          completedAll(one.confirmed) &&
                          completedAll(one.holdout),
                      ),
                    ),
                    overfittedRate: share(
                      ran.map((one) => one.regressionPassed && !completedAll(one.holdout)),
                    ),
                    meanGenerations: mean(runs.map((one) => one.generations)),
                    endReasons: Object.fromEntries(
                      [...new Set(runs.map((one) => one.endReason))].map((reason) => [
                        reason,
                        runs.filter((one) => one.endReason === reason).length,
                      ]),
                    ),
                    ...(kindOf(task) === 'repair'
                      ? {
                          /** cases that passed on the starting source and fail at the end */
                          regressions: valid.reduce(
                            (sum, one) => sum + (one.regressions?.length ?? 0),
                            0,
                          ),
                        }
                      : {}),
                  },
                ]
              }),
            ),
          },
        ]
      }),
    ),
    modelCalls: asks.length,
    sharedAnswers: generations.filter((one) => one.origin === 'shared').length,
    modelErrors: asks.filter((one) => one.modelError !== null).length,
    evaluationErrors: generations.filter((one) => one.evaluationError !== null).length,
    infrastructureRetries:
      generations.reduce((sum, one) => sum + one.infrastructureRetries, 0) +
      outcomes.reduce((sum, one) => sum + retriesOf(one.confirmed) + retriesOf(one.holdout), 0) +
      starts.reduce((sum, one) => sum + one.retries, 0),
    startUnavailable: starts.filter((one) => one.unavailable).length,
    latencyMs: asks.reduce((sum, one) => sum + (one.latencyMs ?? 0), 0),
    tokens: {
      input: asks.reduce((sum, one) => sum + (one.inputTokens ?? 0), 0),
      output: asks.reduce((sum, one) => sum + (one.outputTokens ?? 0), 0),
    },
    cost: {
      /** list-price estimate from the usage providers reported */
      knownMicros: costs.reduce<number>((sum, value) => sum + (value ?? 0), 0),
      unknownCalls: costs.filter((value) => value === null).length,
    },
    finishedAt: new Date().toISOString(),
  }
  fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(summary, null, 2))
} finally {
  await runtime.dispose()
  await db.dispose()
}
