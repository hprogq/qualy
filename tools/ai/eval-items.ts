// Evaluation A: how well a model turns pieces of the rules into question
// drafts, measured per expected matter across controlled context conditions:
//   - excerpt: target excerpt only (no charter full text, no batch groups)
//   - full-text: target excerpt + full charter for comprehension only (no batch groups)
//   - batch-context: target excerpt + full charter + allowed batch score groups/context
//
// Two mutually exclusive modes (exactly one must be chosen):
// 1. Offline replay (zero provider calls, no API keys or network):
//      node tools/ai/eval-items.ts \
//        --dataset tools/ai/samples/terms-items.json \
//        --answers tools/ai/samples/terms-items.synthetic-answers.jsonl \
//        --out /tmp/qualy-eval-a
// 2. Explicit live provider calls (only when `--live` is passed):
//      node --env-file-if-exists=.env tools/ai/eval-items.ts \
//        --dataset tools/ai/samples/terms-items.json --profile bailian/qwen4-max --repeats 3 --live
//
// Nothing here goes through the gateway or the ledger: this is a developer's
// tool for synthetic data and published rules, and it refuses a dataset that
// declares anything else. Every run has an id, writes each slot to
// progress.jsonl, checks full compatibility on `--resume <id>`, allows
// backfilling earlier `missing-answer` placeholders, and guards against
// concurrent runs with an atomic lock file.

import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Duration, Effect, Redacted, Schema } from 'effect'
import { LanguageModel } from 'effect/ai'
import { FetchHttpClient } from 'effect/http'
import * as OpenAiClient from '@effect/ai-openai-compat/OpenAiClient'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { profileByCode, type ModelProfile } from '@qualy/plugin-llm/profiles'
import { ItemProposals, ModelItemProposals } from '@qualy/plugin-assessment-assist/proposal'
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
  resolveEffectiveAttempts,
  sha256,
  slotKeyOf,
  summarizeEval,
  type AttemptRecord,
  type Condition,
  type EvalCase,
  type EvalRunManifest,
  type EvalSummary,
  type PromptMessages,
} from './eval-items-core.ts'

export const USAGE =
  'usage: eval-items --dataset <file> (--answers <file.jsonl>... | --live [--profile p])' +
  ' [--repeats n] [--conditions excerpt,full-text,batch-context] [--out dir] [--resume id] [--allow-missing] [--allow-subset]'

export interface LiveCallResult {
  readonly answer: ItemProposals | null
  readonly error: string | null
  readonly latencyMs: number
  readonly inputTokens: number | null
  readonly outputTokens: number | null
}

export type LiveCaller = (input: {
  readonly profile: ModelProfile
  readonly messages: PromptMessages
}) => Promise<LiveCallResult>

export interface EvalCliOptions {
  readonly dataset: string
  readonly profile?: string | undefined
  readonly repeats?: number | undefined
  readonly conditions?: readonly Condition[] | undefined
  readonly out?: string | undefined
  readonly resume?: string | undefined
  readonly answers?: readonly string[] | undefined
  readonly live?: boolean | undefined
  readonly allowMissing?: boolean | undefined
  readonly allowSubset?: boolean | undefined
  readonly askLive?: LiveCaller | undefined
  readonly silent?: boolean | undefined
}

const KEYS: Record<ModelProfile['provider'], { key: string; url?: string; fixed?: string }> = {
  bailian: { key: 'QUALY_LLM_BAILIAN_API_KEY', url: 'QUALY_LLM_BAILIAN_BASE_URL' },
  tokenhub: { key: 'QUALY_LLM_TOKENHUB_API_KEY', fixed: 'https://tokenhub.tencentmaas.com/v1' },
  openai: { key: 'QUALY_LLM_OPENAI_API_KEY', fixed: 'https://api.openai.com/v1' },
}

const microsOf = (tokens: number, yuanPerMillion: number) => Math.ceil(tokens * yuanPerMillion)

const defaultLiveCaller = (apiKey: string, apiUrl: string): LiveCaller => {
  return async ({ profile, messages }) => {
    const started = Date.now()
    const exit = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const client = yield* OpenAiClient.make({ apiKey: Redacted.make(apiKey), apiUrl })
        const model = yield* OpenAiLanguageModel.make({
          model: profile.model,
          config: { ...profile.requestExtras },
        }).pipe(Effect.provideService(OpenAiClient.OpenAiClient, client))
        return yield* LanguageModel.generateObject({
          prompt: messages,
          schema: ModelItemProposals,
          objectName: 'item_proposals',
        }).pipe(
          OpenAiLanguageModel.withConfigOverride({ max_output_tokens: 8000 }),
          Effect.provideService(LanguageModel.LanguageModel, model),
          Effect.timeout(Duration.seconds(300)),
        )
      }).pipe(Effect.provide(FetchHttpClient.layer)),
    )
    const latencyMs = Date.now() - started
    if (exit._tag === 'Success') {
      return {
        answer: exit.value.value,
        error: null,
        latencyMs,
        inputTokens: exit.value.usage.inputTokens.total ?? null,
        outputTokens: exit.value.usage.outputTokens.total ?? null,
      }
    }
    const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail') as
      | { error?: { reason?: { _tag?: string }; _tag?: string } }
      | undefined
    return {
      answer: null,
      error: failure?.error?.reason?._tag ?? failure?.error?._tag ?? 'defect',
      latencyMs,
      inputTokens: null,
      outputTokens: null,
    }
  }
}

export class EvalUsageError extends Error {
  readonly _tag = 'EvalUsageError'
}

export const runEvalItems = async (
  options: EvalCliOptions,
): Promise<{ readonly runId: string; readonly runDir: string; readonly summary: EvalSummary }> => {
  const answerFiles = options.answers ?? []
  const isLive = options.live === true
  const isReplay = answerFiles.length > 0

  // Enforce mutually exclusive modes BEFORE reading any provider env vars or creating files.
  if (!isLive && !isReplay) {
    throw new EvalUsageError(`choose either --answers <file> (offline replay) or --live\n${USAGE}`)
  }
  if (isLive && isReplay) {
    throw new EvalUsageError(`--answers and --live cannot be combined\n${USAGE}`)
  }
  const mode: 'live' | 'replay' = isLive ? 'live' : 'replay'

  const requestedProfile = options.profile ?? (mode === 'live' ? 'bailian/qwen4-max' : undefined)
  const profile = requestedProfile === undefined ? null : (profileByCode(requestedProfile) ?? null)
  if (requestedProfile !== undefined && profile === null) {
    throw new Error(`unknown profile ${requestedProfile}`)
  }

  const rawConditions = options.conditions ?? CONDITIONS
  if (
    rawConditions.length === 0 ||
    rawConditions.some((one) => !(CONDITIONS as readonly string[]).includes(one))
  ) {
    throw new Error(
      `invalid conditions "${rawConditions.join(',')}"; expected subset of ${CONDITIONS.join(', ')}`,
    )
  }
  const uniqueConditions = [...new Set(rawConditions)]

  const datasetFile = path.resolve(options.dataset)
  const datasetRaw = fs.readFileSync(datasetFile, 'utf8')
  const dataset: EvalDataset = Schema.decodeUnknownSync(EvalDataset)(JSON.parse(datasetRaw))
  if (profile !== null && !profile.dataClasses.includes(dataset.dataClass)) {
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
    throw new EvalUsageError(
      `the dataset does not hold:\n${problems.map((one) => `- ${one}`).join('\n')}`,
    )
  }

  const repeats = options.repeats ?? 1
  if (!Number.isInteger(repeats) || repeats < 1) {
    throw new EvalUsageError(`--repeats must be a positive integer; got ${String(options.repeats)}`)
  }

  // Load recorded/synthetic answers (or prior progress.jsonl) in replay mode.
  // Duplicate non-missing keys are rejected with both source locations so input order never changes results.
  const recorded = new Map<string, RecordedAnswerRow>()
  const seenAt = new Map<string, string>()
  for (const file of answerFiles) {
    const resolvedFile = path.resolve(file)
    const lines = fs.readFileSync(resolvedFile, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!
      if (line.trim() === '') continue
      const row = Schema.decodeUnknownSync(RecordedAnswerRow)(JSON.parse(line))
      // Preserve missing-answer placeholders from imported progress.jsonl as genuinely missing (never as failed)
      if (row.status === 'missing-answer') continue
      const location = `${file}:${i + 1}`
      const previous = seenAt.get(row.key)
      if (previous !== undefined) {
        throw new EvalUsageError(
          `duplicate answer key "${row.key}" at ${location} (previously defined at ${previous})`,
        )
      }
      if (profile !== null && row.answeredBy != null && row.answeredBy !== profile.code) {
        throw new Error(
          `${row.key} in ${location} was answered by ${row.answeredBy}; replay it with --profile ${row.answeredBy}`,
        )
      }
      seenAt.set(row.key, location)
      recorded.set(row.key, row)
    }
  }

  // Resolve live provider caller ONLY in explicit --live mode.
  let askLive: LiveCaller | null = null
  if (mode === 'live') {
    if (options.askLive !== undefined) {
      askLive = options.askLive
    } else {
      const access = KEYS[profile!.provider]
      const apiKey = process.env[access.key]?.trim() ?? ''
      const apiUrl = (access.fixed ?? process.env[access.url!]?.trim())?.replace(/\/+$/, '') ?? ''
      if (!apiKey || !apiUrl) {
        throw new Error(`${access.key} (and its base URL) must be set for --live`)
      }
      askLive = defaultLiveCaller(apiKey, apiUrl)
    }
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
  const plannedKeys = new Set(expectedPromptHashes.keys())
  const unconsumedKeys =
    mode === 'replay' ? [...recorded.keys()].filter((key) => !plannedKeys.has(key)) : []
  if (unconsumedKeys.length > 0 && options.allowSubset !== true) {
    throw new EvalUsageError(
      `${unconsumedKeys.length} answer key(s) in --answers are outside the current run plan (e.g. ${unconsumedKeys.slice(0, 3).join(', ')}); pass matching --repeats/--conditions or --allow-subset`,
    )
  }

  const datasetSha256 = sha256(
    canonicalJson({
      dataset,
      fullTexts: [...resolvedFullTexts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    }),
  )

  // --- single-instance atomic lock ---

  const outRoot = path.resolve(options.out ?? 'data/ai-eval')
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
    options.resume ??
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

  const releaseLock = () => {
    try {
      const held = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { pid: number }
      if (held.pid === process.pid) fs.rmSync(lockFile, { force: true })
    } catch {
      // already gone
    }
  }

  takeLock()
  process.once('exit', releaseLock)

  try {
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
      profile: profile?.code ?? null,
      model: profile?.model ?? null,
      requestExtras: profile === null ? {} : { ...profile.requestExtras },
      promptVersion: EVAL_PROMPT_VERSION,
      conditions: uniqueConditions,
      repeats,
      startedAt: new Date().toISOString(),
    }

    const done: AttemptRecord[] = []
    if (options.resume !== undefined) {
      if (!fs.existsSync(runMetaFile)) {
        throw new Error(`cannot resume ${runId}: ${runMetaFile} does not exist`)
      }
      const existingMeta = JSON.parse(fs.readFileSync(runMetaFile, 'utf8')) as Record<
        string,
        unknown
      >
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
        throw new Error(
          `cannot resume ${runId}:\n${compatIssues.map((one) => `- ${one}`).join('\n')}`,
        )
      }
    } else {
      fs.mkdirSync(runDir, { recursive: true })
      fs.writeFileSync(runMetaFile, JSON.stringify(manifest, null, 2))
    }

    // Only completed slots (decoded or failed) are skipped on resume; missing-answer placeholders can be backfilled.
    const { effective: initialEffective } = resolveEffectiveAttempts(done, plannedKeys)
    const finished = new Set(
      initialEffective
        .filter((one) => one.status === 'decoded' || one.status === 'failed')
        .map((one) => one.key),
    )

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

          const makeAttempt = (fields: {
            readonly origin: AttemptRecord['origin']
            readonly answeredBy: string | null
            readonly status: AttemptRecord['status']
            readonly error: string | null
            readonly latencyMs: number | null
            readonly inputTokens: number | null
            readonly outputTokens: number | null
            readonly costMicros: number | null
            readonly answer: ItemProposals | null
          }): AttemptRecord => ({
            schemaVersion: JUDGE_VERSION,
            key,
            caseId: one.id,
            condition,
            repeat,
            promptSha256,
            origin: fields.origin,
            answeredBy: fields.answeredBy,
            status: fields.status,
            decoded: fields.status === 'decoded',
            error: fields.error,
            latencyMs: fields.latencyMs,
            inputTokens: fields.inputTokens,
            outputTokens: fields.outputTokens,
            costMicros: fields.costMicros,
            judged:
              fields.status === 'decoded' && fields.answer !== null
                ? judgeCaseCondition({
                    evalCase: one,
                    condition,
                    fullText,
                    answer: fields.answer,
                  })
                : null,
            answer: fields.answer,
          })

          if (mode === 'replay') {
            const kept = recorded.get(key)
            if (kept === undefined) {
              if (options.allowMissing !== true) {
                throw new Error(
                  `no recorded answer for ${key}; supply it in --answers or pass --allow-missing`,
                )
              }
              attempt = makeAttempt({
                origin: null,
                answeredBy: null,
                status: 'missing-answer',
                error: 'missing-answer',
                latencyMs: null,
                inputTokens: null,
                outputTokens: null,
                costMicros: null,
                answer: null,
              })
            } else {
              if (kept.promptSha256 != null && kept.promptSha256 !== promptSha256) {
                throw new Error(`the recorded answer for ${key} answered a different prompt`)
              }
              const origin =
                kept.origin === 'synthetic' || kept.synthetic === true ? 'synthetic' : 'recorded'
              attempt = makeAttempt({
                origin,
                answeredBy: kept.answeredBy ?? null,
                status: kept.answer === null ? 'failed' : 'decoded',
                error: kept.answer === null ? (kept.error ?? 'recorded-failure') : null,
                latencyMs: null,
                inputTokens: null,
                outputTokens: null,
                costMicros: null,
                answer: kept.answer,
              })
            }
          } else {
            const called = await askLive!({ profile: profile!, messages })
            const costMicros =
              called.answer === null || called.inputTokens === null || called.outputTokens === null
                ? null
                : microsOf(called.inputTokens, profile!.price.input) +
                  microsOf(called.outputTokens, profile!.price.output)
            attempt = makeAttempt({
              origin: 'model',
              answeredBy: profile!.code,
              status: called.answer === null ? 'failed' : 'decoded',
              error: called.answer === null ? (called.error ?? 'defect') : null,
              latencyMs: called.latencyMs,
              inputTokens: called.answer === null ? null : called.inputTokens,
              outputTokens: called.answer === null ? null : called.outputTokens,
              costMicros,
              answer: called.answer,
            })
          }

          fs.appendFileSync(progressFile, `${JSON.stringify(attempt)}\n`)
          done.push(attempt)
          if (options.silent !== true) {
            const verdict =
              attempt.judged === null
                ? ''
                : attempt.judged.checkableFieldsPassed
                  ? ' (checkable-fields-passed)'
                  : attempt.judged.flaggedForHumanReview
                    ? ' (needs-human-review)'
                    : ' (failed)'
            console.log(`[${index}/${total}] ${key}: ${attempt.status}${verdict}`)
          }
        }
      }
    }

    const summary = summarizeEval({
      manifest,
      caseCount: dataset.cases.length,
      attempts: done,
      plannedKeys,
      ...(unconsumedKeys.length > 0 ? { unconsumedAnswerKeys: unconsumedKeys.length } : {}),
    })
    fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2))
    if (options.silent !== true) {
      console.log(JSON.stringify(summary, null, 2))
    }
    return { runId, runDir, summary }
  } finally {
    process.off('exit', releaseLock)
    releaseLock()
  }
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  process.on('SIGINT', () => process.exit(130))
  const { values } = parseArgs({
    options: {
      dataset: { type: 'string' },
      profile: { type: 'string' },
      repeats: { type: 'string', default: '1' },
      conditions: { type: 'string', default: CONDITIONS.join(',') },
      out: { type: 'string', default: 'data/ai-eval' },
      resume: { type: 'string' },
      answers: { type: 'string', multiple: true },
      live: { type: 'boolean', default: false },
      'allow-missing': { type: 'boolean', default: false },
      'allow-subset': { type: 'boolean', default: false },
    },
  })

  if (values.dataset === undefined) {
    console.error(USAGE)
    process.exit(2)
  }

  const parsedRepeats = Number(values.repeats)
  const parsedConditions = values.conditions
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '') as Condition[]

  try {
    await runEvalItems({
      dataset: values.dataset,
      profile: values.profile,
      repeats: parsedRepeats,
      conditions: parsedConditions,
      out: values.out,
      resume: values.resume,
      answers: values.answers,
      live: values.live,
      allowMissing: values['allow-missing'],
      allowSubset: values['allow-subset'],
    })
  } catch (error) {
    if (error instanceof EvalUsageError) {
      console.error(error.message)
      process.exit(2)
    }
    throw error
  }
}
