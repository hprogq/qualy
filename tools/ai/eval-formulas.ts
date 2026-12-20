// Evaluation B: how well a model writes a scoring formula against a fixed
// contract, and how much a repair improves it when told what went wrong.
//
//   node --env-file-if-exists=.env tools/ai/eval-formulas.ts \
//     --dataset tools/ai/samples/terms-formulas.json --profile bailian/qwen4-max --live
//
// Every candidate is tried by the formula plugin's own FormulaCandidates
// face, on a scratch database and the local sandbox: the compiler, the
// contract proof and the case comparison are exactly the product's.
//
// One first answer per task and repeat is shared by three strategies:
// `once` keeps it, `diagnostics` may repair it when told only what the
// compiler or the contract check said, `cases` may also be told which
// confirmed cases came out wrong. A request that is word for word one
// already made in the same task and repeat is not made again: the two
// strategies share its answer until what they ask differs, so a difference
// between them is a difference in what they were told, not in sampling.
// Each strategy's last source then runs once against the held-back cases,
// and what they said goes only into the report - never into a prompt.
//
// Every run is a new directory. Answers are kept in its progress file with
// the prompt they answered; `--answers <file>` takes answers from such a
// file (or one written by hand) instead of asking, refusing one recorded
// for a different prompt, so a run replays offline to the same verdicts.
// A generation with no recorded answer asks the model only under `--live`;
// without it the run stops there. There is no resuming: a run that stopped
// is replayed from its record into a new one. Nothing here goes through the
// gateway or its ledger: this is a developer's tool for made-up data and
// published rules, and it refuses a dataset that declares anything else.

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
  type RoundVerdict,
} from '@qualy/plugin-assessment-assist/formula-candidate'
// the formula suites' own assembly and fixture: a tenant, and authors who
// may write formulas and nothing else
import {
  seedFormulaFixture,
  servicesFor,
} from '../../packages/plugins/assessment/formula/tests/support/stack.ts'
import { layer as formulaLayer } from '../../packages/plugins/assessment/formula/src/server/index.ts'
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
    if (!task.reference.includes(task.contractSource)) {
      problems.push(`${at}: the reference does not carry the contract the model is given`)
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

/** one generation, as recorded: what was asked, what came back, what it established */
interface Generation {
  readonly kind: 'generation'
  readonly key: string
  readonly taskId: string
  readonly repeat: number
  /** null for the first answer, which every strategy shares */
  readonly strategy: Strategy | null
  readonly generation: number
  readonly promptSha256: string
  /** what was sent, kept with the run (never with the repository) */
  readonly prompt: Messages
  /**
   * where the answer came from: the model now, a recorded answer, or the
   * same request made earlier in this task and repeat (`sharedFrom`)
   */
  readonly origin: 'model' | 'recorded' | 'shared'
  readonly sharedFrom: string | null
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

/**
 * The held-back cases against one strategy's last source. `not-run`: there
 * was no source that compiled under the fixed contract to run them on.
 * `unavailable`: the infrastructure could not take them, retries spent.
 * `completed`: they ran, and these are their answers.
 */
type Holdout =
  | { readonly status: 'not-run'; readonly count: number }
  | {
      readonly status: 'unavailable'
      readonly count: number
      readonly error: string
      readonly retries: number
    }
  | {
      readonly status: 'completed'
      readonly count: number
      readonly passed: number
      readonly all: boolean
      readonly retries: number
      /** where the source came out wrong on a held-back case, for the report only */
      readonly failures: readonly { readonly name: string; readonly result: EvaluatedCase }[]
    }

/** one strategy's end */
interface Outcome {
  readonly kind: 'outcome'
  readonly taskId: string
  readonly repeat: number
  readonly strategy: Strategy
  readonly generations: number
  readonly regressionPassed: boolean
  readonly holdout: Holdout
  readonly finalSourceSha256: string | null
}

/** answers taken from a record or written by hand, by key, with the prompt they answered */
const recorded = new Map<string, { answer: FormulaAnswer; promptSha256: string | null }>()
for (const file of values.answers ?? []) {
  for (const line of fs.readFileSync(path.resolve(file), 'utf8').split('\n')) {
    if (line.trim() === '') continue
    const row = JSON.parse(line) as {
      kind?: unknown
      key?: unknown
      answer?: unknown
      promptSha256?: unknown
    }
    if (row.kind !== 'generation' || typeof row.key !== 'string' || row.answer == null) continue
    recorded.set(row.key, {
      answer: Schema.decodeUnknownSync(FormulaAnswer)(row.answer),
      promptSha256: typeof row.promptSha256 === 'string' ? row.promptSha256 : null,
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

  /** the earlier generation of this task and repeat that made the same request, by prompt */
  let asked = new Map<string, Generation>()

  /** asks for (or takes the recorded or shared) answer under one key, evaluates it, records the round */
  const generate = async (
    task: Task,
    key: string,
    meta: Pick<Generation, 'taskId' | 'repeat' | 'strategy' | 'generation'>,
    messages: Messages,
    fixedContract: string,
  ): Promise<Generation> => {
    const confirmed: readonly ExpectedCase[] = task.confirmed
    const promptSha256 = sha256(JSON.stringify(messages))
    const earlier = asked.get(promptSha256)
    let row: Generation
    if (earlier !== undefined) {
      // the same request, so the same answer and, the evaluator being
      // deterministic, the same verdict
      row = {
        ...earlier,
        key,
        ...meta,
        origin: 'shared',
        sharedFrom: earlier.key,
        latencyMs: null,
        inputTokens: null,
        outputTokens: null,
        costMicros: null,
        infrastructureRetries: 0,
      }
    } else {
      const kept = recorded.get(key)
      if (kept !== undefined && kept.promptSha256 !== null && kept.promptSha256 !== promptSha256) {
        throw new Error(`the answer recorded for ${key} answered a different prompt`)
      }
      let answer: FormulaAnswer | null = kept?.answer ?? null
      let origin: Generation['origin'] = 'recorded'
      let latencyMs: number | null = null
      let inputTokens: number | null = null
      let outputTokens: number | null = null
      let modelError: string | null = null
      let modelErrorDetail: string | null = null
      if (answer === null) {
        if (!values.live) {
          throw new Error(`no recorded answer for ${key}; pass --live to ask ${profile.code}`)
        }
        origin = 'model'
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
      let verdict: RoundVerdict | null = null
      let evaluationError: string | null = null
      let retries = 0
      let omitted: Generation['omittedSuggestions'] = []
      if (answer !== null) {
        const merged = mergeCases(confirmed, answer.suggestedCases, task.parameters)
        if (!merged.ok) throw new Error(`${task.id}: ${merged.count} confirmed cases do not fit`)
        omitted = merged.omitted
        const tried = await tryCandidate(answer.source, merged.cases)
        retries = tried.retries
        if (tried.ok) verdict = judgeEvaluation(tried.value, merged, confirmed, fixedContract)
        else {
          const refusal = refusalView(tried.failure)
          if (refusal === undefined) evaluationError = tried.failure._tag
          else verdict = refusedRound(refusal, confirmed.length)
        }
      }
      row = {
        kind: 'generation',
        key,
        ...meta,
        promptSha256,
        prompt: messages,
        origin,
        sharedFrom: null,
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
        verdict,
        evaluationError,
        infrastructureRetries: retries,
        omittedSuggestions: omitted,
      }
      // an answer the infrastructure could not judge is not one to share
      if (evaluationError === null) asked.set(promptSha256, row)
    }
    fs.appendFileSync(progressFile, `${JSON.stringify(row)}\n`)
    const verdict = row.verdict
    const said =
      row.modelError ??
      row.evaluationError ??
      (verdict === null
        ? 'nothing'
        : !verdict.compiled
          ? `refused (${verdict.feedback?.kind === 'refused' ? verdict.feedback.refusal.tag : '?'})`
          : `${verdict.confirmedPassed}/${verdict.confirmedCount} confirmed${verdict.contractKept ? '' : ', contract changed'}`)
    console.log(`${key} [${row.origin}${row.sharedFrom ? ` ${row.sharedFrom}` : ''}]: ${said}`)
    return row
  }

  /** whether a strategy may ask for a repair of what this round said */
  const mayRepair = (strategy: Strategy, verdict: RoundVerdict | null) => {
    if (verdict === null || verdict.regressionPassed || verdict.feedback === undefined) return false
    if (strategy === 'once') return false
    if (strategy === 'diagnostics') return verdict.feedback.kind !== 'cases-failed'
    return true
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
  }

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
  for (const task of dataset.tasks) {
    const fixed = fixedContracts.get(task.id)!
    const confirmed: readonly ExpectedCase[] = task.confirmed
    for (let repeat = 1; repeat <= repeats; repeat++) {
      asked = new Map()
      const base = `${task.id}#${repeat}`
      const first = await generate(
        task,
        `${base}#g1`,
        { taskId: task.id, repeat, strategy: null, generation: 1 },
        firstPrompt(task, confirmed),
        fixed,
      )
      generations.push(first)
      for (const strategy of STRATEGIES) {
        // the last round that had a source to show, which a repair builds on
        let shown = first
        let count = 1
        while (
          count < maxGenerations &&
          shown.answer !== null &&
          mayRepair(strategy, shown.verdict)
        ) {
          count++
          const next = await generate(
            task,
            `${base}#${strategy}#g${count}`,
            { taskId: task.id, repeat, strategy, generation: count },
            repairPrompt(task, confirmed, shown.answer.source, shown.verdict!.feedback!),
            fixed,
          )
          generations.push(next)
          // an answer the model failed to give leaves the last one to repair
          if (next.answer !== null) shown = next
        }
        const final = shown.answer
        let holdout: Holdout = { status: 'not-run', count: task.holdout.length }
        if (final !== null && shown.verdict?.compiled === true && shown.verdict.contractKept) {
          const held = await tryCandidate(final.source, task.holdout)
          if (held.ok) {
            const tally = holdoutPassed(task.holdout, held.value.results)
            holdout = {
              status: 'completed',
              count: tally.count,
              passed: tally.passed,
              all: tally.all,
              retries: held.retries,
              failures: held.value.results.flatMap((result, index) =>
                result.passed === true ? [] : [{ name: task.holdout[index]!.name, result }],
              ),
            }
          } else {
            holdout = {
              status: 'unavailable',
              count: task.holdout.length,
              error: held.failure._tag,
              retries: held.retries,
            }
          }
        }
        const outcome: Outcome = {
          kind: 'outcome',
          taskId: task.id,
          repeat,
          strategy,
          generations: count,
          regressionPassed: shown.verdict?.regressionPassed === true,
          holdout,
          finalSourceSha256: final === null ? null : sha256(final.source),
        }
        fs.appendFileSync(progressFile, `${JSON.stringify(outcome)}\n`)
        outcomes.push(outcome)
        const said =
          holdout.status === 'completed'
            ? `${holdout.passed}/${holdout.count}`
            : `${holdout.status}${holdout.status === 'unavailable' ? ` (${holdout.error})` : ''}`
        console.log(
          `${base} ${strategy}: ${count} generation(s), regression ${outcome.regressionPassed ? 'passed' : 'failed'}, holdout ${said}`,
        )
      }
    }
  }

  // --- the summary ---

  const share = (flags: readonly boolean[]) =>
    flags.length === 0 ? null : flags.filter(Boolean).length / flags.length
  const firsts = generations.filter((one) => one.generation === 1)
  /**
   * Of the parts a correct answer leaves to others, how many the first answer
   * named a part of the same kind for, counted part by part: two parts left
   * to recognition need two answers saying recognition. The kind is all that
   * is compared, not which part of the rule was meant.
   */
  const exclusionRecall = (() => {
    let expected = 0
    let matched = 0
    for (const task of dataset.tasks) {
      for (const one of firsts.filter((row) => row.taskId === task.id && row.answer !== null)) {
        for (const kind of HANDLED_BY) {
          const want = task.expectedExclusions.filter((part) => part.handledBy === kind).length
          const said = one.answer!.excluded.filter((part) => part.handledBy === kind).length
          expected += want
          matched += Math.min(want, said)
        }
      }
    }
    return expected === 0 ? null : matched / expected
  })()
  const asks = generations.filter((one) => one.origin === 'model')
  const costs = asks.map((one) => one.costMicros)
  const summary = {
    runId,
    profile: profile.code,
    promptVersion: FORMULA_PROMPT_VERSION,
    attempts: firsts.length,
    first: {
      answeredRate: share(firsts.map((one) => one.answer !== null)),
      compiledRate: share(firsts.map((one) => one.verdict?.compiled === true)),
      contractKeptRate: share(firsts.map((one) => one.verdict?.contractKept === true)),
      regressionPassedRate: share(firsts.map((one) => one.verdict?.regressionPassed === true)),
      exclusionKindRecall: exclusionRecall,
    },
    // The held-back cases are cells of the same table the rule shows in full:
    // they test whether what was not given as an example was written right,
    // not whether the model can reach facts it was never shown.
    strategies: Object.fromEntries(
      STRATEGIES.map((strategy) => {
        const mine = outcomes.filter((one) => one.strategy === strategy)
        const ran = mine.filter((one) => one.holdout.status === 'completed')
        const allHeld = (one: Outcome) => one.holdout.status === 'completed' && one.holdout.all
        return [
          strategy,
          {
            attempts: mine.length,
            regressionPassedRate: share(mine.map((one) => one.regressionPassed)),
            /** held-back cases that actually ran, and those the infrastructure could not take */
            holdoutCompleted: ran.length,
            holdoutUnavailable: mine.filter((one) => one.holdout.status === 'unavailable').length,
            holdoutNotRun: mine.filter((one) => one.holdout.status === 'not-run').length,
            /** of the held-back runs that completed, every case right */
            holdoutAllRate: share(ran.map(allHeld)),
            /**
             * The main measure: every confirmed case and every held-back case
             * right, within the generation budget. Attempts whose held-back
             * cases could not run are left out of it rather than counted
             * either way.
             */
            bothAllRate: share(
              mine
                .filter((one) => one.holdout.status !== 'unavailable')
                .map((one) => one.regressionPassed && allHeld(one)),
            ),
            /** of the held-back runs that completed: every confirmed case right, a held-back one wrong */
            overfittedRate: share(ran.map((one) => one.regressionPassed && !allHeld(one))),
            meanGenerations:
              mine.length === 0
                ? null
                : mine.reduce((sum, one) => sum + one.generations, 0) / mine.length,
          },
        ]
      }),
    ),
    modelCalls: asks.length,
    sharedRequests: generations.filter((one) => one.origin === 'shared').length,
    modelErrors: generations.filter((one) => one.modelError !== null).length,
    evaluationErrors: generations.filter((one) => one.evaluationError !== null).length,
    infrastructureRetries: generations.reduce((sum, one) => sum + one.infrastructureRetries, 0),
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
