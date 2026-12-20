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
// confirmed cases came out wrong. Each strategy's last source is then run
// against the held-back cases, once, and what they said goes only into the
// report - never into a prompt.
//
// Answers are kept in the run's progress file. `--answers <file>` takes
// answers from such a file (or one written by hand) instead of asking, so a
// run can be replayed offline and checked against what it recorded. A
// generation with no recorded answer asks the model only under `--live`;
// without it the run stops there. Nothing here goes through the gateway or
// its ledger: this is a developer's tool for made-up data and published
// rules, and it refuses a dataset that declares anything else.

import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { Duration, Effect, Exit, Layer, ManagedRuntime, Redacted, Schema } from 'effect'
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
  name: Schema.String,
  input: Schema.Record(Schema.String, Schema.Unknown),
  expected: Schema.String,
})

const Task = Schema.Struct({
  id: Schema.String,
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

const STRATEGIES = ['once', 'diagnostics', 'cases'] as const
type Strategy = (typeof STRATEGIES)[number]

const { values } = parseArgs({
  options: {
    dataset: { type: 'string' },
    profile: { type: 'string', default: 'bailian/qwen4-max' },
    repeats: { type: 'string', default: '1' },
    generations: { type: 'string', default: '3' },
    out: { type: 'string', default: 'data/ai-eval' },
    resume: { type: 'string' },
    answers: { type: 'string', multiple: true },
    live: { type: 'boolean', default: false },
  },
})

if (values.dataset === undefined) {
  console.error(
    'usage: eval-formulas --dataset <file> [--profile p] [--repeats n] [--generations n]' +
      ' [--answers progress.jsonl]... [--resume id] [--live]',
  )
  process.exit(2)
}

const profile = profileByCode(values.profile)
if (profile === undefined) throw new Error(`unknown profile ${values.profile}`)
const datasetFile = path.resolve(values.dataset)
const dataset = Schema.decodeUnknownSync(Dataset)(JSON.parse(fs.readFileSync(datasetFile, 'utf8')))
if (!profile.dataClasses.includes(dataset.dataClass)) {
  throw new Error(`${profile.code} may not receive ${dataset.dataClass} data`)
}
const repeats = Math.max(1, Number.parseInt(values.repeats, 10) || 1)
const maxGenerations = Math.min(5, Math.max(1, Number.parseInt(values.generations, 10) || 3))

/** how often, and after how long, a busy compiler or sandbox is asked again */
const INFRASTRUCTURE_RETRIES = [1_000, 2_000, 4_000]

// --- the run: its id, its directory, its lock ---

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
if (fs.existsSync(lockFile)) {
  const held = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { pid: number; runId: string }
  if (alive(held.pid)) {
    throw new Error(`run ${held.runId} (pid ${held.pid}) is still going; wait for it or stop it`)
  }
}
const runId =
  values.resume ??
  `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-b-${randomBytes(3).toString('hex')}`
const runDir = path.join(outRoot, runId)
fs.mkdirSync(runDir, { recursive: true })
fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, runId }))
process.on('exit', () => fs.rmSync(lockFile, { force: true }))
process.on('SIGINT', () => process.exit(130))

const progressFile = path.join(runDir, 'progress.jsonl')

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
  /** where the answer came from: the model now, or a recorded answer */
  readonly origin: 'model' | 'recorded'
  readonly latencyMs: number | null
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly costMicros: number | null
  /** the decoded answer; kept because the dataset is made up or published */
  readonly answer: FormulaAnswer | null
  /** why there is no answer: the provider's or the decoder's tag, never its words */
  readonly modelError: string | null
  readonly verdict: RoundVerdict | null
  /** an evaluation that could not run for a reason that was not the formula's */
  readonly evaluationError: string | null
  readonly infrastructureRetries: number
  readonly omittedSuggestions: readonly { readonly name: string; readonly reason: string }[]
}

/** one strategy's end, judged against the held-back cases */
interface Outcome {
  readonly kind: 'outcome'
  readonly taskId: string
  readonly repeat: number
  readonly strategy: Strategy
  readonly generations: number
  readonly regressionPassed: boolean
  readonly holdout: { readonly passed: number; readonly count: number; readonly all: boolean }
  /** where the last source came out wrong on a held-back case, for the report only */
  readonly holdoutFailures: readonly { readonly name: string; readonly result: EvaluatedCase }[]
  readonly finalSourceSha256: string | null
}

const recorded = new Map<string, FormulaAnswer>()
const remember = (file: string) => {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.trim() === '') continue
    const row = JSON.parse(line) as Partial<Generation>
    if (row.kind === 'generation' && row.answer != null && typeof row.key === 'string') {
      recorded.set(row.key, Schema.decodeUnknownSync(FormulaAnswer)(row.answer))
    }
  }
}
for (const file of values.answers ?? []) remember(path.resolve(file))
// a resumed run answers from its own record first, and starts its record over
remember(progressFile)
fs.writeFileSync(progressFile, '')

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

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
    | { readonly ok: false; readonly failure: { readonly _tag: string }; readonly retries: number }

  /** one evaluation, asked again while the infrastructure is busy, never re-generated */
  const tryCandidate = async (
    source: string,
    cases: readonly { readonly input: unknown; readonly expected?: string }[],
  ): Promise<Tried> => {
    for (let retries = 0; ; retries++) {
      const exit = await runtime.runPromiseExit(
        Effect.gen(function* () {
          const candidates = yield* FormulaCandidates
          return yield* candidates.evaluate(source, cases, author)
        }),
      )
      if (Exit.isSuccess(exit)) return { ok: true, value: exit.value, retries }
      const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail')
      if (failure === undefined) throw new Error(`evaluation died: ${String(exit.cause)}`)
      const error = failure.error as { readonly _tag: string }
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

  type Messages = ReturnType<typeof firstPrompt>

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

  const toExpected = (one: typeof Case.Type): ExpectedCase => one

  /** asks for (or takes the recorded) answer under one key, evaluates it, records the round */
  const generate = async (
    task: Task,
    key: string,
    meta: Pick<Generation, 'taskId' | 'repeat' | 'strategy' | 'generation'>,
    messages: Messages,
    fixedContract: string,
  ): Promise<Generation> => {
    const confirmed = task.confirmed.map(toExpected)
    const promptSha256 = sha256(JSON.stringify(messages))
    let answer: FormulaAnswer | null = recorded.get(key) ?? null
    let origin: Generation['origin'] = 'recorded'
    let latencyMs: number | null = null
    let inputTokens: number | null = null
    let outputTokens: number | null = null
    let modelError: string | null = null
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
        // the reason's tag only: a provider's message can carry the request back
        const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail') as
          | { error?: { reason?: { _tag?: string }; _tag?: string } }
          | undefined
        modelError = failure?.error?.reason?._tag ?? failure?.error?._tag ?? 'defect'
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
    const row: Generation = {
      kind: 'generation',
      key,
      ...meta,
      promptSha256,
      origin,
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
      verdict,
      evaluationError,
      infrastructureRetries: retries,
      omittedSuggestions: omitted,
    }
    fs.appendFileSync(progressFile, `${JSON.stringify(row)}\n`)
    const said =
      modelError ??
      evaluationError ??
      (verdict === null
        ? 'nothing'
        : !verdict.compiled
          ? `refused (${verdict.feedback?.kind === 'refused' ? verdict.feedback.refusal.tag : '?'})`
          : `${verdict.confirmedPassed}/${verdict.confirmedCount} confirmed${verdict.contractKept ? '' : ', contract changed'}`)
    console.log(`${key} [${origin}]: ${said}`)
    return row
  }

  /** whether a strategy may ask for a repair of what this round said */
  const mayRepair = (strategy: Strategy, verdict: RoundVerdict | null) => {
    if (verdict === null || verdict.regressionPassed || verdict.feedback === undefined) return false
    if (strategy === 'once') return false
    if (strategy === 'diagnostics') return verdict.feedback.kind !== 'cases-failed'
    return true
  }

  // --- the reference: the dataset must hold before any candidate is judged ---

  const fixedContracts = new Map<string, string>()
  for (const task of dataset.tasks) {
    const confirmed = await tryCandidate(task.reference, task.confirmed)
    const held = await tryCandidate(task.reference, task.holdout)
    if (!confirmed.ok || !held.ok) {
      throw new Error(`${task.id}: the reference does not compile (${JSON.stringify(confirmed)})`)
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
        datasetSha256: sha256(fs.readFileSync(datasetFile, 'utf8')),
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
  )

  // --- the runs ---

  const generations: Generation[] = []
  const outcomes: Outcome[] = []
  for (const task of dataset.tasks) {
    const fixed = fixedContracts.get(task.id)!
    const confirmed = task.confirmed.map(toExpected)
    for (let repeat = 1; repeat <= repeats; repeat++) {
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
        let last = first
        // the last round that had a source to show, which a repair builds on
        let shown = first
        let count = 1
        while (
          count < maxGenerations &&
          shown.answer !== null &&
          mayRepair(strategy, shown.verdict)
        ) {
          count++
          last = await generate(
            task,
            `${base}#${strategy}#g${count}`,
            { taskId: task.id, repeat, strategy, generation: count },
            repairPrompt(task, confirmed, shown.answer.source, shown.verdict!.feedback!),
            fixed,
          )
          generations.push(last)
          // an answer the model failed to give leaves the last one to repair
          if (last.answer !== null) shown = last
        }
        const final = shown.answer
        let holdout: Outcome['holdout'] = { passed: 0, count: task.holdout.length, all: false }
        let holdoutFailures: Outcome['holdoutFailures'] = []
        if (final !== null && shown.verdict?.compiled === true && shown.verdict.contractKept) {
          const held = await tryCandidate(final.source, task.holdout)
          if (held.ok) {
            holdout = holdoutPassed(task.holdout, held.value.results)
            holdoutFailures = held.value.results.flatMap((result, index) =>
              result.passed === true ? [] : [{ name: task.holdout[index]!.name, result }],
            )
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
          holdoutFailures,
          finalSourceSha256: final === null ? null : sha256(final.source),
        }
        fs.appendFileSync(progressFile, `${JSON.stringify(outcome)}\n`)
        outcomes.push(outcome)
        console.log(
          `${base} ${strategy}: ${count} generation(s), regression ${outcome.regressionPassed ? 'passed' : 'failed'}, holdout ${holdout.passed}/${holdout.count}`,
        )
      }
    }
  }

  // --- the summary ---

  const share = (flags: readonly boolean[]) =>
    flags.length === 0 ? null : flags.filter(Boolean).length / flags.length
  const firsts = generations.filter((one) => one.generation === 1)
  const exclusionRecall = (() => {
    const hits = dataset.tasks.flatMap((task) =>
      firsts
        .filter((one) => one.taskId === task.id && one.answer !== null)
        .flatMap((one) =>
          task.expectedExclusions.map((expected) =>
            one.answer!.excluded.some((said) => said.handledBy === expected.handledBy),
          ),
        ),
    )
    return share(hits)
  })()
  const costs = generations.filter((one) => one.origin === 'model').map((one) => one.costMicros)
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
      /** of the parts a correct answer leaves to others, how often a part of that kind was named */
      exclusionKindRecall: exclusionRecall,
    },
    strategies: Object.fromEntries(
      STRATEGIES.map((strategy) => {
        const mine = outcomes.filter((one) => one.strategy === strategy)
        return [
          strategy,
          {
            attempts: mine.length,
            regressionPassedRate: share(mine.map((one) => one.regressionPassed)),
            /** the main measure: every held-back case right, within the generation budget */
            holdoutAllRate: share(mine.map((one) => one.holdout.all)),
            /** passed every confirmed case, then got a held-back one wrong */
            overfittedRate: share(mine.map((one) => one.regressionPassed && !one.holdout.all)),
            meanGenerations:
              mine.length === 0
                ? null
                : mine.reduce((sum, one) => sum + one.generations, 0) / mine.length,
          },
        ]
      }),
    ),
    modelCalls: generations.filter((one) => one.origin === 'model').length,
    modelErrors: generations.filter((one) => one.modelError !== null).length,
    evaluationErrors: generations.filter((one) => one.evaluationError !== null).length,
    infrastructureRetries: generations.reduce((sum, one) => sum + one.infrastructureRetries, 0),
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
