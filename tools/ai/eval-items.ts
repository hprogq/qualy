// Evaluation A: how well a model turns pieces of the rules into question
// drafts, measured on a dataset the caller names.
//
//   node --env-file-if-exists=.env tools/ai/eval-items.ts \
//     --dataset tools/ai/samples/terms-items.json --profile bailian/qwen4-max --repeats 3
//
// It asks the provider directly, with the same schema, instructions and
// request fields assist sends, and judges each answer the way assist would
// before anybody adopts it. Nothing here goes through the gateway or the
// ledger: it is a developer's tool for made-up data and published rules,
// and it refuses a dataset that declares anything else.
//
// Every run has an id and writes each finished call to its progress file as
// it goes, so a run that stopped can be resumed (`--resume <id>`) without
// repeating - and paying for - what it already did. A lock file keeps a
// second run from starting while one is alive.

import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { Duration, Effect, Redacted, Schema } from 'effect'
import { LanguageModel } from 'effect/ai'
import { FetchHttpClient } from 'effect/http'
import * as OpenAiClient from '@effect/ai-openai-compat/OpenAiClient'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { profileByCode, type ModelProfile } from '@qualy/plugin-llm/profiles'
import {
  ItemProposals,
  PROMPT_VERSION,
  mapProposal,
  promptFor,
  type Frame,
  type ItemProposal,
} from '@qualy/plugin-assessment-assist/proposal'

const Case = Schema.Struct({
  id: Schema.String,
  /** the rules as text, or a picture of them, relative to the dataset file */
  text: Schema.optional(Schema.String),
  image: Schema.optional(Schema.String),
  groups: Schema.Array(Schema.String),
  expect: Schema.Struct({
    /** whether a correct draft of this rule can be adopted as it stands */
    adoptable: Schema.Boolean,
    scoring: Schema.Literals(['fixed', 'formula']),
    value: Schema.optional(Schema.String),
    aggregator: Schema.optional(Schema.Literals(['sum', 'max'])),
    /** whether a correct draft flags something only a person can settle */
    blocking: Schema.Boolean,
    group: Schema.optional(Schema.String),
  }),
})

const Dataset = Schema.Struct({
  name: Schema.String,
  /** what the cases are: only made-up data and published rules may be sent from here */
  dataClass: Schema.Literals(['synthetic', 'public']),
  cases: Schema.Array(Case),
})
type Dataset = typeof Dataset.Type
type Case = typeof Case.Type

const { values } = parseArgs({
  options: {
    dataset: { type: 'string' },
    profile: { type: 'string', default: 'bailian/qwen4-max' },
    repeats: { type: 'string', default: '1' },
    out: { type: 'string', default: 'data/ai-eval' },
    resume: { type: 'string' },
  },
})

if (values.dataset === undefined) {
  console.error('usage: eval-items --dataset <file> [--profile p] [--repeats n] [--resume id]')
  process.exit(2)
}

const profile = profileByCode(values.profile)
if (profile === undefined) throw new Error(`unknown profile ${values.profile}`)
const datasetFile = path.resolve(values.dataset)
const dataset: Dataset = Schema.decodeUnknownSync(Dataset)(
  JSON.parse(fs.readFileSync(datasetFile, 'utf8')),
)
if (!profile.dataClasses.includes(dataset.dataClass)) {
  throw new Error(`${profile.code} may not receive ${dataset.dataClass} data`)
}
const repeats = Math.max(1, Number.parseInt(values.repeats, 10) || 1)

const KEYS: Record<ModelProfile['provider'], { key: string; url?: string; fixed?: string }> = {
  bailian: { key: 'QUALY_LLM_BAILIAN_API_KEY', url: 'QUALY_LLM_BAILIAN_BASE_URL' },
  tokenhub: { key: 'QUALY_LLM_TOKENHUB_API_KEY', fixed: 'https://tokenhub.tencentmaas.com/v1' },
  openai: { key: 'QUALY_LLM_OPENAI_API_KEY', fixed: 'https://api.openai.com/v1' },
}
const access = KEYS[profile.provider]
const apiKey = process.env[access.key]?.trim()
const apiUrl = (access.fixed ?? process.env[access.url!]?.trim())?.replace(/\/+$/, '')
if (!apiKey || !apiUrl) throw new Error(`${access.key} (and its base URL) must be set`)

// --- the run: its id, its directory, its lock ---

const outRoot = path.resolve(values.out)
fs.mkdirSync(outRoot, { recursive: true })
const lockFile = path.join(outRoot, '.lock')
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
  `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomBytes(3).toString('hex')}`
const runDir = path.join(outRoot, runId)
fs.mkdirSync(runDir, { recursive: true })
fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, runId }))
const release = () => fs.rmSync(lockFile, { force: true })
process.on('exit', release)
process.on('SIGINT', () => process.exit(130))

const progressFile = path.join(runDir, 'progress.jsonl')
interface Attempt {
  readonly caseId: string
  readonly repeat: number
  readonly decoded: boolean
  readonly error: string | null
  readonly latencyMs: number
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly costMicros: number | null
  readonly judged: ReturnType<typeof judge> | null
  /** what the model proposed; kept because the dataset is made up or published */
  readonly answer?: ItemProposals
}
const done: Attempt[] = fs.existsSync(progressFile)
  ? fs
      .readFileSync(progressFile, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as Attempt)
  : []
const finished = new Set(done.map((one) => `${one.caseId}#${one.repeat}`))
fs.writeFileSync(
  path.join(runDir, 'run.json'),
  JSON.stringify(
    {
      runId,
      dataset: dataset.name,
      datasetFile: path.relative(process.cwd(), datasetFile),
      profile: profile.code,
      promptVersion: PROMPT_VERSION,
      repeats,
      startedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
)

// --- judging one answer, as assist would before adoption ---

/** a frame with the case's groups and one question whose review route a draft may borrow */
const frameOf = (one: Case): Frame => ({
  groups: one.groups.map((name, index) => ({ id: `group-${index}`, name })),
  items: [
    {
      id: 'route-source',
      title: 'route source',
      status: 'active',
      currentRevision: { entryChannels: ['participant', 'administrative'], reviewPolicy: {} },
    },
  ],
})

function judge(one: Case, answer: ItemProposals) {
  const frame = frameOf(one)
  const first: ItemProposal | undefined = answer.items[0]
  const mapped = answer.items.map((item) =>
    mapProposal(item, frame, {
      scoreGroupId: frame.groups.find((group) => group.name === item.groupHint)?.id ?? null,
      policyItemId: 'route-source',
    }),
  )
  const adoptable = mapped.some((result) => result.ok)
  const quotes = answer.items.flatMap((item) => item.references.map((reference) => reference.quote))
  const source = one.text ?? null
  return {
    items: answer.items.length,
    scoringCorrect: first?.scoring.kind === one.expect.scoring,
    valueCorrect: one.expect.value === undefined ? null : first?.scoring.value === one.expect.value,
    aggregatorCorrect:
      one.expect.aggregator === undefined ? null : first?.aggregator === one.expect.aggregator,
    groupCorrect: one.expect.group === undefined ? null : first?.groupHint === one.expect.group,
    adoptable,
    /** adoptable as drafted, though a correct draft of this rule is not */
    wrongAdoption: adoptable && !one.expect.adoptable,
    blockingFlagged: answer.items.some((item) => item.unresolved.some((u) => u.blocking)),
    /** share of quotes found word for word in the text; null for a picture */
    citationAccuracy:
      source === null || quotes.length === 0
        ? null
        : quotes.filter((quote) => source.includes(quote)).length / quotes.length,
  }
}

// --- asking ---

const microsOf = (tokens: number, yuanPerMillion: number) => Math.ceil(tokens * yuanPerMillion)

const ask = (one: Case) =>
  Effect.gen(function* () {
    const client = yield* OpenAiClient.make({ apiKey: Redacted.make(apiKey), apiUrl })
    const model = yield* OpenAiLanguageModel.make({
      model: profile.model,
      config: { ...profile.requestExtras },
    }).pipe(Effect.provideService(OpenAiClient.OpenAiClient, client))
    const image =
      one.image === undefined
        ? null
        : {
            mediaType: one.image.endsWith('.png') ? 'image/png' : 'image/jpeg',
            data: new Uint8Array(
              fs.readFileSync(path.resolve(path.dirname(datasetFile), one.image)),
            ),
          }
    return yield* LanguageModel.generateObject({
      prompt: promptFor({ text: one.text ?? null, image, groupNames: one.groups }),
      schema: ItemProposals,
      objectName: 'item_proposals',
    }).pipe(
      OpenAiLanguageModel.withConfigOverride({ max_output_tokens: 8000 }),
      Effect.provideService(LanguageModel.LanguageModel, model),
      Effect.timeout(Duration.seconds(300)),
    )
  })

const total = dataset.cases.length * repeats
let index = 0
for (const one of dataset.cases) {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    index++
    if (finished.has(`${one.id}#${repeat}`)) continue
    const started = Date.now()
    const exit = await Effect.runPromiseExit(ask(one).pipe(Effect.provide(FetchHttpClient.layer)))
    const latencyMs = Date.now() - started
    let attempt: Attempt
    if (exit._tag === 'Success') {
      const usage = exit.value.usage
      const input = usage.inputTokens.total ?? null
      const output = usage.outputTokens.total ?? null
      attempt = {
        caseId: one.id,
        repeat,
        decoded: true,
        error: null,
        latencyMs,
        inputTokens: input,
        outputTokens: output,
        costMicros:
          input === null || output === null
            ? null
            : microsOf(input, profile.price.input) + microsOf(output, profile.price.output),
        judged: judge(one, exit.value.value),
        answer: exit.value.value,
      }
    } else {
      // the reason's tag only: a provider's message can carry the request back
      const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail') as
        | { error?: { reason?: { _tag?: string }; _tag?: string } }
        | undefined
      attempt = {
        caseId: one.id,
        repeat,
        decoded: false,
        error: failure?.error?.reason?._tag ?? failure?.error?._tag ?? 'defect',
        latencyMs,
        inputTokens: null,
        outputTokens: null,
        costMicros: null,
        judged: null,
      }
    }
    fs.appendFileSync(progressFile, `${JSON.stringify(attempt)}\n`)
    done.push(attempt)
    console.log(
      `[${index}/${total}] ${one.id} #${repeat}: ${attempt.decoded ? 'decoded' : attempt.error} in ${latencyMs} ms`,
    )
  }
}

// --- the summary ---

const share = (values: readonly (boolean | null | undefined)[]) => {
  const known = values.filter((value): value is boolean => typeof value === 'boolean')
  return known.length === 0 ? null : known.filter(Boolean).length / known.length
}
const judged = done.filter((one) => one.judged !== null).map((one) => one.judged!)
const expected = (caseId: string) => dataset.cases.find((one) => one.id === caseId)!.expect
const blockingCases = done.filter((one) => one.judged !== null && expected(one.caseId).blocking)
const costs = done.map((one) => one.costMicros)
const summary = {
  runId,
  profile: profile.code,
  promptVersion: PROMPT_VERSION,
  attempts: done.length,
  decodedRate: share(done.map((one) => one.decoded)),
  scoringAccuracy: share(judged.map((one) => one.scoringCorrect)),
  valueAccuracy: share(judged.map((one) => one.valueCorrect)),
  aggregatorAccuracy: share(judged.map((one) => one.aggregatorCorrect)),
  groupAccuracy: share(judged.map((one) => one.groupCorrect)),
  wrongAdoptionRate: share(judged.map((one) => one.wrongAdoption)),
  /** of the rules a correct draft could be adopted from, how often the draft could */
  adoptableRecall: share(
    done
      .filter((one) => one.judged !== null && expected(one.caseId).adoptable)
      .map((one) => one.judged!.adoptable),
  ),
  blockingRecall: share(blockingCases.map((one) => one.judged!.blockingFlagged)),
  citationAccuracy: (() => {
    const known = judged.map((one) => one.citationAccuracy).filter((value) => value !== null)
    return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0) / known.length
  })(),
  latencyMsMedian: (() => {
    const sorted = done.map((one) => one.latencyMs).sort((a, b) => a - b)
    return sorted.length === 0 ? null : sorted[Math.floor(sorted.length / 2)]
  })(),
  cost: {
    /** list-price estimate from the usage providers reported */
    knownMicros: costs.reduce<number>((sum, value) => sum + (value ?? 0), 0),
    unknownCalls: costs.filter((value) => value === null).length,
  },
  finishedAt: new Date().toISOString(),
}
fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify(summary, null, 2))
