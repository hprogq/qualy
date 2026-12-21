// Evaluation A: how well a model turns pieces of the rules into question
// drafts, measured per expected matter across three controlled context
// conditions:
//   - excerpt: target excerpt only (no charter full text, no batch groups)
//   - full-text: target excerpt + full charter for comprehension only (no batch groups)
//   - batch-context: target excerpt + full charter + allowed batch score groups/context
//
// Offline replay with synthetic or recorded answers (no API keys or network):
//   node tools/ai/eval-items.ts \
//     --dataset tools/ai/samples/terms-items.json \
//     --answers tools/ai/samples/terms-items.synthetic-answers.jsonl \
//     --out /tmp/qualy-eval-a
//
// Live provider run (requires explicit authorization and provider env vars):
//   node --env-file-if-exists=.env tools/ai/eval-items.ts \
//     --dataset tools/ai/samples/terms-items.json --profile bailian/qwen4-max --repeats 3 --live
//
// Nothing here goes through the gateway or the ledger: this is a developer's
// tool for synthetic data and published rules, and it refuses a dataset that
// declares anything else. Every run has an id, writes each completed slot to
// progress.jsonl, checks full compatibility on `--resume <id>`, and guards
// against concurrent runs with an atomic lock file.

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
import { ItemProposals } from '@qualy/plugin-assessment-assist/proposal'
import {
  CONDITIONS,
  EVAL_PROMPT_VERSION,
  EvalDataset,
  JUDGE_VERSION,
  RecordedAnswerRow,
  buildConditionPrompt,
  canonicalJson,
  checkResumeCompatibility,
  datasetProblems,
  judgeCaseCondition,
  sha256,
  slotKeyOf,
  summarizeEval,
  type AttemptRecord,
  type Condition,
  type EvalCase,
  type EvalRunManifest,
  type PromptMessages,
} from './eval-items-core.ts'

const { values } = parseArgs({
  options: {
    dataset: { type: 'string' },
    profile: { type: 'string', default: 'bailian/qwen4-max' },
    repeats: { type: 'string', default: '1' },
    conditions: { type: 'string', default: CONDITIONS.join(',') },
    out: { type: 'string', default: 'data/ai-eval' },
    resume: { type: 'string' },
    answers: { type: 'string', multiple: true },
    live: { type: 'boolean', default: false },
    'allow-missing': { type: 'boolean', default: false },
  },
})

if (values.dataset === undefined) {
  console.error(
    'usage: eval-items --dataset <file> [--profile p] [--repeats n] [--conditions excerpt,full-text,batch-context] [--answers file.jsonl]... [--resume id] [--live]',
  )
  process.exit(2)
}

const profile = profileByCode(values.profile)
if (profile === undefined) throw new Error(`unknown profile ${values.profile}`)

const conditions = values.conditions
  .split(',')
  .map((one) => one.trim())
  .filter((one) => one !== '') as Condition[]
if (
  conditions.length === 0 ||
  conditions.some((one) => !(CONDITIONS as readonly string[]).includes(one))
) {
  throw new Error(
    `invalid --conditions "${values.conditions}"; expected comma-separated subset of ${CONDITIONS.join(', ')}`,
  )
}
const uniqueConditions = [...new Set(conditions)]

const datasetFile = path.resolve(values.dataset)
const datasetRaw = fs.readFileSync(datasetFile, 'utf8')
const dataset: EvalDataset = Schema.decodeUnknownSync(EvalDataset)(JSON.parse(datasetRaw))
if (!profile.dataClasses.includes(dataset.dataClass)) {
  throw new Error(`${profile.code} may not receive ${dataset.dataClass} data`)
}

const resolveFullText = (one: EvalCase): string | null => {
  if (one.fullText !== undefined) return one.fullText
  const rel = one.fullTextFile ?? dataset.fullTextFile
  if (rel !== undefined) {
    const filePath = path.resolve(path.dirname(datasetFile), rel)
    if (!fs.existsSync(filePath)) return null
    return fs.readFileSync(filePath, 'utf8')
  }
  return dataset.fullText ?? null
}

const resolvedFullTexts = new Map<string, string | null>(
  dataset.cases.map((one) => [one.id, resolveFullText(one)]),
)
const problems = datasetProblems(dataset, resolvedFullTexts)
if (problems.length > 0) {
  console.error(`the dataset does not hold:\n${problems.map((one) => `- ${one}`).join('\n')}`)
  process.exit(2)
}

const repeats = Math.max(1, Number.parseInt(values.repeats, 10) || 1)
const answerFiles = values.answers ?? []
const replayMode = answerFiles.length > 0 && !values.live
const mode: 'live' | 'replay' = replayMode ? 'replay' : 'live'

// Load recorded/synthetic answers when provided.
const recorded = new Map<string, RecordedAnswerRow>()
for (const file of answerFiles) {
  const lines = fs.readFileSync(path.resolve(file), 'utf8').split('\n')
  for (const line of lines) {
    if (line.trim() === '') continue
    const row = Schema.decodeUnknownSync(RecordedAnswerRow)(JSON.parse(line))
    if (row.answeredBy != null && row.answeredBy !== profile.code) {
      throw new Error(
        `${row.key} in ${file} was answered by ${row.answeredBy}; replay it with --profile ${row.answeredBy}`,
      )
    }
    recorded.set(row.key, row)
  }
}

// Provider credentials are only required when actually running live calls.
const KEYS: Record<ModelProfile['provider'], { key: string; url?: string; fixed?: string }> = {
  bailian: { key: 'QUALY_LLM_BAILIAN_API_KEY', url: 'QUALY_LLM_BAILIAN_BASE_URL' },
  tokenhub: { key: 'QUALY_LLM_TOKENHUB_API_KEY', fixed: 'https://tokenhub.tencentmaas.com/v1' },
  openai: { key: 'QUALY_LLM_OPENAI_API_KEY', fixed: 'https://api.openai.com/v1' },
}
let apiKey = ''
let apiUrl = ''
if (mode === 'live') {
  const access = KEYS[profile.provider]
  apiKey = process.env[access.key]?.trim() ?? ''
  apiUrl = (access.fixed ?? process.env[access.url!]?.trim())?.replace(/\/+$/, '') ?? ''
  if (!apiKey || !apiUrl) throw new Error(`${access.key} (and its base URL) must be set`)
}

// Precompute prompts and hashes for every planned (case, condition, repeat) slot.
const loadImage = (one: EvalCase) =>
  one.image === undefined
    ? null
    : {
        mediaType: one.image.endsWith('.png') ? 'image/png' : 'image/jpeg',
        data: new Uint8Array(fs.readFileSync(path.resolve(path.dirname(datasetFile), one.image))),
      }

const slotPrompts = new Map<
  string,
  { readonly messages: PromptMessages; readonly promptSha256: string }
>()
const expectedPromptHashes = new Map<string, string>()

for (const one of dataset.cases) {
  const fullText = resolvedFullTexts.get(one.id) ?? null
  const image = loadImage(one)
  for (const condition of uniqueConditions) {
    const messages = buildConditionPrompt({ evalCase: one, condition, fullText, image })
    const promptSha256 = sha256(canonicalJson(messages))
    for (let repeat = 1; repeat <= repeats; repeat++) {
      const key = slotKeyOf(one.id, condition, repeat)
      slotPrompts.set(key, { messages, promptSha256 })
      expectedPromptHashes.set(key, promptSha256)
    }
  }
}

const datasetSha256 = sha256(
  canonicalJson({
    dataset,
    fullTexts: [...resolvedFullTexts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
  }),
)

// --- the run: its id, its directory, its atomic single-instance lock ---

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

const runId =
  values.resume ??
  `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomBytes(3).toString('hex')}`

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
      fs.rmSync(lockFile, { force: true })
    }
  }
  throw new Error('could not take the lock')
}

takeLock()
const release = () => {
  try {
    const held = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { pid: number }
    if (held.pid === process.pid) fs.rmSync(lockFile, { force: true })
  } catch {
    // already gone
  }
}
process.on('exit', release)
process.on('SIGINT', () => process.exit(130))

const runDir = path.join(outRoot, runId)
const runMetaFile = path.join(runDir, 'run.json')
const progressFile = path.join(runDir, 'progress.jsonl')

const manifest: EvalRunManifest = {
  schemaVersion: JUDGE_VERSION,
  judgeVersion: JUDGE_VERSION,
  runId,
  mode,
  dataset: dataset.name,
  datasetFile: path.relative(process.cwd(), datasetFile),
  datasetSha256,
  profile: profile.code,
  model: profile.model,
  requestExtras: { ...profile.requestExtras },
  promptVersion: EVAL_PROMPT_VERSION,
  conditions: uniqueConditions,
  repeats,
  startedAt: new Date().toISOString(),
}

const done: AttemptRecord[] = []
if (values.resume !== undefined) {
  if (!fs.existsSync(runMetaFile)) {
    throw new Error(`cannot resume ${runId}: ${runMetaFile} does not exist`)
  }
  const existingMeta = JSON.parse(fs.readFileSync(runMetaFile, 'utf8')) as Record<string, unknown>
  if (fs.existsSync(progressFile)) {
    for (const line of fs.readFileSync(progressFile, 'utf8').split('\n')) {
      if (line.trim() === '') continue
      done.push(JSON.parse(line) as AttemptRecord)
    }
  }
  const compatIssues = checkResumeCompatibility({
    existing: existingMeta,
    current: manifest,
    existingAttempts: done,
    expectedPrompts: expectedPromptHashes,
  })
  if (compatIssues.length > 0) {
    throw new Error(`cannot resume ${runId}:\n${compatIssues.map((one) => `- ${one}`).join('\n')}`)
  }
} else {
  fs.mkdirSync(runDir, { recursive: true })
  fs.writeFileSync(runMetaFile, JSON.stringify(manifest, null, 2))
}

const finished = new Set(done.map((one) => one.key))

// --- asking ---

const microsOf = (tokens: number, yuanPerMillion: number) => Math.ceil(tokens * yuanPerMillion)

const ask = (messages: PromptMessages) =>
  Effect.gen(function* () {
    const client = yield* OpenAiClient.make({ apiKey: Redacted.make(apiKey), apiUrl })
    const model = yield* OpenAiLanguageModel.make({
      model: profile.model,
      config: { ...profile.requestExtras },
    }).pipe(Effect.provideService(OpenAiClient.OpenAiClient, client))
    return yield* LanguageModel.generateObject({
      prompt: messages,
      schema: ItemProposals,
      objectName: 'item_proposals',
    }).pipe(
      OpenAiLanguageModel.withConfigOverride({ max_output_tokens: 8000 }),
      Effect.provideService(LanguageModel.LanguageModel, model),
      Effect.timeout(Duration.seconds(300)),
    )
  })

const total = dataset.cases.length * uniqueConditions.length * repeats
let index = 0

for (const one of dataset.cases) {
  const fullText = resolvedFullTexts.get(one.id) ?? null
  for (const condition of uniqueConditions) {
    for (let repeat = 1; repeat <= repeats; repeat++) {
      index++
      const key = slotKeyOf(one.id, condition, repeat)
      if (finished.has(key)) continue
      const { messages, promptSha256 } = slotPrompts.get(key)!
      let attempt: AttemptRecord

      if (mode === 'replay') {
        const kept = recorded.get(key)
        if (kept === undefined) {
          if (!values['allow-missing']) {
            throw new Error(`no recorded answer for ${key}; pass --allow-missing or --live`)
          }
          attempt = {
            schemaVersion: JUDGE_VERSION,
            key,
            caseId: one.id,
            condition,
            repeat,
            promptSha256,
            origin: 'recorded',
            answeredBy: null,
            status: 'missing-answer',
            decoded: false,
            error: 'missing-answer',
            latencyMs: null,
            inputTokens: null,
            outputTokens: null,
            costMicros: null,
            judged: null,
            answer: null,
          }
        } else {
          if (kept.promptSha256 != null && kept.promptSha256 !== promptSha256) {
            throw new Error(`the recorded answer for ${key} answered a different prompt`)
          }
          const origin = kept.synthetic === true ? 'synthetic' : 'recorded'
          if (kept.answer === null) {
            attempt = {
              schemaVersion: JUDGE_VERSION,
              key,
              caseId: one.id,
              condition,
              repeat,
              promptSha256,
              origin,
              answeredBy: kept.answeredBy ?? null,
              status: 'failed',
              decoded: false,
              error: kept.error ?? 'recorded-failure',
              latencyMs: null,
              inputTokens: null,
              outputTokens: null,
              costMicros: null,
              judged: null,
              answer: null,
            }
          } else {
            attempt = {
              schemaVersion: JUDGE_VERSION,
              key,
              caseId: one.id,
              condition,
              repeat,
              promptSha256,
              origin,
              answeredBy: kept.answeredBy ?? null,
              status: 'decoded',
              decoded: true,
              error: null,
              latencyMs: null,
              inputTokens: null,
              outputTokens: null,
              costMicros: null,
              judged: judgeCaseCondition({
                evalCase: one,
                condition,
                fullText,
                answer: kept.answer,
              }),
              answer: kept.answer,
            }
          }
        }
      } else {
        const started = Date.now()
        const exit = await Effect.runPromiseExit(
          ask(messages).pipe(Effect.provide(FetchHttpClient.layer)),
        )
        const latencyMs = Date.now() - started
        if (exit._tag === 'Success') {
          const usage = exit.value.usage
          const input = usage.inputTokens.total ?? null
          const output = usage.outputTokens.total ?? null
          attempt = {
            schemaVersion: JUDGE_VERSION,
            key,
            caseId: one.id,
            condition,
            repeat,
            promptSha256,
            origin: 'model',
            answeredBy: profile.code,
            status: 'decoded',
            decoded: true,
            error: null,
            latencyMs,
            inputTokens: input,
            outputTokens: output,
            costMicros:
              input === null || output === null
                ? null
                : microsOf(input, profile.price.input) + microsOf(output, profile.price.output),
            judged: judgeCaseCondition({
              evalCase: one,
              condition,
              fullText,
              answer: exit.value.value,
            }),
            answer: exit.value.value,
          }
        } else {
          // the reason's tag only: a provider's message can carry the request back
          const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail') as
            | { error?: { reason?: { _tag?: string }; _tag?: string } }
            | undefined
          attempt = {
            schemaVersion: JUDGE_VERSION,
            key,
            caseId: one.id,
            condition,
            repeat,
            promptSha256,
            origin: 'model',
            answeredBy: profile.code,
            status: 'failed',
            decoded: false,
            error: failure?.error?.reason?._tag ?? failure?.error?._tag ?? 'defect',
            latencyMs,
            inputTokens: null,
            outputTokens: null,
            costMicros: null,
            judged: null,
            answer: null,
          }
        }
      }

      fs.appendFileSync(progressFile, `${JSON.stringify(attempt)}\n`)
      done.push(attempt)
      console.log(
        `[${index}/${total}] ${key}: ${attempt.status}${attempt.judged ? ` (exact=${attempt.judged.exactMatch})` : ''}`,
      )
    }
  }
}

const summary = summarizeEval({
  manifest,
  caseCount: dataset.cases.length,
  attempts: done,
})
fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify(summary, null, 2))
