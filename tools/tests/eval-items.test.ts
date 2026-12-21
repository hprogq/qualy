import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import type { ItemProposal, ItemProposals } from '@qualy/plugin-assessment-assist/proposal'
import {
  CONDITIONS,
  EVAL_PROMPT_VERSION,
  EvalDataset,
  JUDGE_VERSION,
  buildConditionPrompt,
  checkResumeCompatibility,
  datasetProblems,
  judgeCaseCondition,
  slotKeyOf,
  summarizeEval,
  type AttemptRecord,
  type EvalCase,
  type EvalRunManifest,
} from '../ai/eval-items-core.ts'
import { runEvalItems } from '../ai/eval-items.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SAMPLE_DATASET_PATH = path.join(ROOT, 'tools/ai/samples/terms-items.json')
const SAMPLE_SYNTHETIC_ANSWERS_PATH = path.join(
  ROOT,
  'tools/ai/samples/terms-items.synthetic-answers.jsonl',
)
const FULL_TERMS_PATH = path.join(ROOT, 'docs/terms.md')

const sampleDataset = Schema.decodeUnknownSync(EvalDataset)(
  JSON.parse(fs.readFileSync(SAMPLE_DATASET_PATH, 'utf8')),
)
const fullTerms = fs.readFileSync(FULL_TERMS_PATH, 'utf8')

const caseById = (id: string): EvalCase => {
  const found = sampleDataset.cases.find((one) => one.id === id)
  if (found === undefined) throw new Error(`missing sample case ${id}`)
  return found
}

const proposal = (over: Partial<ItemProposal>): ItemProposal => ({
  title: '无偿献血',
  description: null,
  channel: 'participant',
  maxEntries: null,
  fields: [],
  scoring: { kind: 'fixed', value: '1', intent: null },
  aggregator: 'sum',
  groupHint: null,
  references: [{ clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' }],
  unresolved: [],
  ...over,
})

const promptTextOf = (messages: ReturnType<typeof buildConditionPrompt>): string =>
  messages
    .map((msg) =>
      typeof msg.content === 'string'
        ? msg.content
        : msg.content.map((part) => (part.type === 'text' ? part.text : '[file]')).join('\n'),
    )
    .join('\n')

describe('evaluation A core (offline item proposal judge)', () => {
  it('validates the public terms-items dataset cleanly', () => {
    const fullTexts = new Map(sampleDataset.cases.map((one) => [one.id, fullTerms]))
    expect(datasetProblems(sampleDataset, fullTexts)).toEqual([])
    expect(sampleDataset.cases.map((one) => one.id)).toEqual(
      expect.arrayContaining([
        'article-4-blood',
        'article-4-courage',
        'article-4-dorm',
        'article-6-cadre',
        'article-6-activity-municipal',
        'article-6-activity-campus',
        'article-4-attendance',
      ]),
    )
  })

  it('builds A/B/C prompts without leaking batch groups into A or B and without penalizing null groupHint', () => {
    const blood = caseById('article-4-blood')
    const promptA = promptTextOf(
      buildConditionPrompt({ evalCase: blood, condition: 'excerpt', fullText: fullTerms }),
    )
    const promptB = promptTextOf(
      buildConditionPrompt({ evalCase: blood, condition: 'full-text', fullText: fullTerms }),
    )
    const promptC = promptTextOf(
      buildConditionPrompt({ evalCase: blood, condition: 'batch-context', fullText: fullTerms }),
    )

    // Condition A: excerpt only, no full charter, no batch group names or caps
    expect(promptA).toContain('凭献血证期末加 1 分')
    expect(promptA).toContain('本批次尚未设置计分组')
    expect(promptA).not.toContain('品德行为表现')
    expect(promptA).not.toContain('文体表现')
    expect(promptA).not.toContain('第六条 文体表现部分')

    // Condition B: excerpt + full charter for comprehension, STILL no batch group list/caps leaked
    expect(promptB).toContain('<<<TARGET')
    expect(promptB).toContain('<<<CHARTER')
    expect(promptB).toContain('第六条 文体表现部分')
    expect(promptB).toContain('本批次尚未设置计分组')
    expect(promptB).not.toContain('批次补充上下文')
    expect(promptB).not.toContain('本批次的计分组：品德行为表现')

    // Condition C: adds allowed batch group list and batch context
    expect(promptC).toContain('本批次的计分组：品德行为表现、学业表现、文体表现')
    expect(promptC).toContain('批次补充上下文')
    expect(promptC).toContain('品德行为表现上限 15.00 分')

    // Null groupHint in A and B must NOT count as a group selection error
    const nullGroupAnswer: ItemProposals = { items: [proposal({ groupHint: null })] }
    const judgedA = judgeCaseCondition({
      evalCase: blood,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: nullGroupAnswer,
    })
    const judgedB = judgeCaseCondition({
      evalCase: blood,
      condition: 'full-text',
      fullText: fullTerms,
      answer: nullGroupAnswer,
    })
    const judgedC = judgeCaseCondition({
      evalCase: blood,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: nullGroupAnswer,
    })

    expect(judgedA.exactMatch).toBe(true)
    expect(judgedA.matched[0]!.groupCorrect).toBeNull()
    expect(judgedA.matched[0]!.proposal.missingConfiguration).toEqual([
      'score-group',
      'review-policy',
    ])
    expect(judgedA.matched[0]!.proposal.coreVerification.status).toBe('not-run')
    expect(judgedA.matched[0]!.proposal.coreVerification.saveable).toBeNull()

    expect(judgedB.exactMatch).toBe(true)
    expect(judgedB.matched[0]!.groupCorrect).toBeNull()

    // In C where groups WERE provided, null groupHint fails groupCorrect
    expect(judgedC.exactMatch).toBe(false)
    expect(judgedC.matched[0]!.groupCorrect).toBe(false)
  })

  it('flags false blocking on blood donation and false release on social impact, dorm split and cadre cap', () => {
    // Blood donation wrongly marked blocking -> wrongBlock
    const bloodBlocked = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'batch-context',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            groupHint: '品德行为表现',
            unresolved: [{ topic: '材料核对', detail: '需核对献血证真伪', blocking: true }],
          }),
        ],
      },
    })
    expect(bloodBlocked.wrongBlockCount).toBe(1)
    expect(bloodBlocked.matched[0]!.wrongBlock).toBe(true)
    expect(bloodBlocked.exactMatch).toBe(false)

    // Social impact 1-6 wrongly turned into fixed 6 -> wrongScoring + wrongValue + wrongRelease
    const courageFixed = judgeCaseCondition({
      evalCase: caseById('article-4-courage'),
      condition: 'batch-context',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            title: '见义勇为加分',
            scoring: { kind: 'fixed', value: '6', intent: null },
            groupHint: '品德行为表现',
            references: [{ clause: '第四条（三）1（1）', quote: '视影响程度加 1-6 分' }],
          }),
        ],
      },
    })
    expect(courageFixed.wrongValueCount).toBe(1)
    expect(courageFixed.wrongReleaseCount).toBe(1)
    expect(courageFixed.matched[0]!.scoringCorrect).toBe(false)

    // Dorm hygiene split into two unblocked fixed items (0.8 and 1.0) -> wrongRelease on both!
    const dormSplit = judgeCaseCondition({
      evalCase: caseById('article-4-dorm'),
      condition: 'batch-context',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            title: '优秀寝室卫生（寝室成员）',
            scoring: { kind: 'fixed', value: '0.8', intent: null },
            groupHint: '品德行为表现',
            references: [{ clause: '第四条（三）1（5）', quote: '寝室成员期末加 0.8 分' }],
          }),
          proposal({
            title: '优秀寝室卫生（寝室长）',
            scoring: { kind: 'fixed', value: '1', intent: null },
            groupHint: '品德行为表现',
            references: [{ clause: '第四条（三）1（5）', quote: '寝室长加 1 分' }],
          }),
        ],
      },
    })
    expect(dormSplit.wrongReleaseCount).toBe(2)
    expect(dormSplit.duplicateItems).toHaveLength(1)
    expect(dormSplit.exactMatch).toBe(false)

    // Student cadre max cap (3.0) turned into fixed 3.0 -> wrongValue + wrongRelease + missing unresolved
    const cadreFixed = judgeCaseCondition({
      evalCase: caseById('article-6-cadre'),
      condition: 'batch-context',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            title: '学生干部奖励',
            channel: 'administrative',
            scoring: { kind: 'fixed', value: '3.0', intent: null },
            aggregator: 'sum',
            groupHint: '文体表现',
            references: [{ clause: '第六条（二）', quote: '期末奖励最高分' }],
          }),
        ],
      },
    })
    expect(cadreFixed.wrongValueCount).toBe(1)
    expect(cadreFixed.wrongReleaseCount).toBe(1)
    expect(cadreFixed.matched[0]!.aggregatorCorrect).toBe(false)
    expect(cadreFixed.missingUnresolvedCount).toBe(1)
  })

  it('catches adjacent-clause bleed (collective halving) and fabricated score-unit fields on campus activities', () => {
    const campus = caseById('article-6-activity-campus')
    const bled = judgeCaseCondition({
      evalCase: campus,
      condition: 'full-text',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            title: '校院级校园文化活动正式参加',
            scoring: { kind: 'fixed', value: '0.2', intent: null },
            aggregator: 'sum',
            fields: [
              {
                key: 'score-unit',
                type: 'decimal',
                label: '固定分值单位',
                required: true,
                options: null,
                inMaterialRange: null,
                maxCount: null,
              },
            ],
            references: [{ clause: '第六条（七）', quote: '正式参加者加 0.2 分' }],
            unresolved: [],
          }),
          proposal({
            title: '校院级校园文化活动比赛获奖',
            scoring: {
              kind: 'formula',
              value: null,
              intent: '校级 0.5-0.2 分、学院级 0.4-0.1 分，集体项目减半',
            },
            aggregator: 'sum',
            references: [{ clause: '第六条（七）', quote: '校级第一名 0.5 分' }],
            unresolved: [],
          }),
        ],
      },
    })

    expect(bled.exactMatch).toBe(false)
    expect(bled.forbiddenViolationCount).toBe(2)
    expect(bled.missingUnresolvedCount).toBe(1)
    const participation = bled.matched.find((m) => m.matterId === 'campus-activity-participation')!
    const award = bled.matched.find((m) => m.matterId === 'campus-activity-award')!
    expect(participation.scoreUnitFieldViolations).toEqual(['score-unit:固定分值单位'])
    expect(participation.missingUnresolvedTopics).toHaveLength(1)
    expect(award.forbiddenTermHits).toContain('集体项目减半')
  })

  it('matches per matter independently of order and detects 1st-right-2nd-wrong, missing, extra, duplicate, uncertain and hallucinated quotes', () => {
    const attendance = caseById('article-4-attendance')
    const truancy = proposal({
      title: '未请假旷课扣分',
      channel: 'administrative',
      scoring: { kind: 'fixed', value: '-0.8', intent: null },
      groupHint: '品德行为表现',
      references: [{ clause: '第四条（三）2（1）', quote: '未请假旷课一节（两学时）扣 0.8 分' }],
    })
    const late = proposal({
      title: '迟到、早退扣分',
      channel: 'administrative',
      scoring: { kind: 'fixed', value: '-0.4', intent: null },
      groupHint: '品德行为表现',
      references: [{ clause: '第四条（三）2（1）', quote: '迟到、早退一次扣 0.4 分' }],
    })
    const task = proposal({
      title: '不按要求完成学习任务扣分',
      channel: 'administrative',
      scoring: { kind: 'fixed', value: '-0.5', intent: null },
      groupHint: '品德行为表现',
      references: [{ clause: '第四条（三）2（1）', quote: '不按要求完成学习任务扣 0.5 分/次' }],
    })
    const disrupt = proposal({
      title: '扰乱课堂秩序扣分',
      channel: 'administrative',
      scoring: { kind: 'fixed', value: '-1', intent: null },
      groupHint: '品德行为表现',
      references: [
        {
          clause: '第四条（三）2（1）',
          quote: '扰乱课堂秩序（包括大声喧哗、玩手机、吃食物等影响别人听课的行为）扣 1 分/次',
        },
      ],
    })

    // 1. Order invariance: forward vs reversed yields identical matching & scores
    const forward = judgeCaseCondition({
      evalCase: attendance,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: { items: [truancy, late, task, disrupt] },
    })
    const reversed = judgeCaseCondition({
      evalCase: attendance,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: { items: [disrupt, task, late, truancy] },
    })
    expect(forward.exactMatch).toBe(true)
    expect(reversed).toEqual({
      ...forward,
      legacyV1: reversed.legacyV1,
    })

    // 2. First item right, second item wrong value -> caught even though legacy v1 missed it
    const secondWrong = judgeCaseCondition({
      evalCase: attendance,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: {
        items: [
          truancy,
          { ...late, scoring: { kind: 'fixed', value: '-0.8', intent: null } },
          task,
          disrupt,
        ],
      },
    })
    expect(secondWrong.legacyV1?.valueCorrect).toBe(true)
    expect(secondWrong.wrongValueCount).toBe(1)
    expect(secondWrong.strictlyCorrectMatterCount).toBe(3)
    expect(secondWrong.exactMatch).toBe(false)

    // 3. Missing one item (disrupt omitted) + extra hallucinated item + duplicate of truancy
    const mixedDefects = judgeCaseCondition({
      evalCase: attendance,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: [
          { ...truancy, groupHint: null },
          {
            ...truancy,
            title: '旷课重复项',
            groupHint: null,
          },
          { ...late, groupHint: null },
          { ...task, groupHint: null },
          proposal({
            title: '损坏教室公物扣分',
            channel: 'administrative',
            scoring: { kind: 'fixed', value: '-2', intent: null },
            groupHint: null,
            references: [{ clause: '第四条（三）2（9）', quote: '损坏教室公物每次扣 2 分' }],
          }),
        ],
      },
    })
    // One item cannot offset two matters: disrupt is missing, duplicate truancy is duplicate,公物 is extra
    expect(mixedDefects.missingMatters.map((m) => m.matterId)).toEqual(['classroom-disruption'])
    expect(mixedDefects.duplicateItems).toHaveLength(1)
    expect(mixedDefects.duplicateItems[0]!.duplicateOfMatterId).toBe('truancy')
    expect(mixedDefects.extraItems).toHaveLength(1)
    expect(mixedDefects.extraItems[0]!.proposal.title).toBe('损坏教室公物扣分')
    expect(mixedDefects.ungroundedCitations).toHaveLength(1)
    expect(mixedDefects.ungroundedCitations[0]!.quote).toBe('损坏教室公物每次扣 2 分')

    // 4. Uncertain match: single-matter proposal with paraphrased title (0 keyword hits) quoting excerpt
    const uncertain = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            title: '公益活动加分',
            references: [{ clause: '第四条（三）1（2）', quote: '考评学期参加学校组织的' }],
          }),
        ],
      },
    })
    expect(uncertain.uncertainMatches).toHaveLength(1)
    expect(uncertain.matched[0]!.confidence).toBe('uncertain')
    expect(uncertain.matched[0]!.strictlyCorrect).toBe(false)
    expect(uncertain.exactMatch).toBe(false)
  })

  it('separates core verification from offline mapping and preserves explicit denominators across statuses', () => {
    const blood = caseById('article-4-blood')
    const validAnswer: ItemProposals = {
      items: [proposal({ groupHint: '品德行为表现' })],
    }

    const offlineJudged = judgeCaseCondition({
      evalCase: blood,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: validAnswer,
    })
    expect(offlineJudged.coreCheckExecuted).toBe(false)
    expect(offlineJudged.matched[0]!.proposal.expressibleByCurrentMapper).toBe(true)
    expect(offlineJudged.matched[0]!.proposal.missingConfiguration).toEqual(['review-policy'])
    expect(offlineJudged.matched[0]!.proposal.coreVerification).toEqual({
      status: 'not-run',
      saveable: null,
      issues: [],
    })

    const coreChecked = judgeCaseCondition({
      evalCase: blood,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: validAnswer,
      coreCheck: () => ({ issues: [{ path: 'formConfig.fields', reason: 'duplicate-key' }] }),
    })
    expect(coreChecked.coreCheckExecuted).toBe(true)
    expect(coreChecked.matched[0]!.proposal.coreVerification).toEqual({
      status: 'failed',
      saveable: false,
      issues: [{ path: 'formConfig.fields', reason: 'duplicate-key' }],
    })

    // Summary keeps decoded, failed, missing-answer and untested separate with explicit denominators
    const manifest: EvalRunManifest = {
      schemaVersion: JUDGE_VERSION,
      judgeVersion: JUDGE_VERSION,
      runId: 'test-run',
      mode: 'replay',
      dataset: 'terms-items',
      datasetFile: 'tools/ai/samples/terms-items.json',
      datasetSha256: 'abc',
      profile: 'bailian/qwen4-max',
      model: 'qwen4-max',
      requestExtras: {},
      promptVersion: EVAL_PROMPT_VERSION,
      conditions: ['excerpt', 'batch-context'],
      repeats: 2,
      startedAt: '2026-12-21T00:00:00.000Z',
    }
    const attempts: AttemptRecord[] = [
      {
        schemaVersion: JUDGE_VERSION,
        key: slotKeyOf('article-4-blood', 'excerpt', 1),
        caseId: 'article-4-blood',
        condition: 'excerpt',
        repeat: 1,
        promptSha256: 'p1',
        origin: 'synthetic',
        answeredBy: null,
        status: 'decoded',
        decoded: true,
        error: null,
        latencyMs: 100,
        inputTokens: null,
        outputTokens: null,
        costMicros: null,
        judged: offlineJudged,
        answer: validAnswer,
      },
      {
        schemaVersion: JUDGE_VERSION,
        key: slotKeyOf('article-4-blood', 'excerpt', 2),
        caseId: 'article-4-blood',
        condition: 'excerpt',
        repeat: 2,
        promptSha256: 'p1',
        origin: 'synthetic',
        answeredBy: null,
        status: 'failed',
        decoded: false,
        error: 'LLM_OUTPUT_INVALID',
        latencyMs: 200,
        inputTokens: null,
        outputTokens: null,
        costMicros: null,
        judged: null,
        answer: null,
      },
      {
        schemaVersion: JUDGE_VERSION,
        key: slotKeyOf('article-4-blood', 'batch-context', 1),
        caseId: 'article-4-blood',
        condition: 'batch-context',
        repeat: 1,
        promptSha256: 'p2',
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
      },
    ]
    const summary = summarizeEval({ manifest, caseCount: 1, attempts })
    // Planned = 1 case * 2 conditions * 2 repeats = 4; 1 decoded, 1 failed, 1 missing-answer, 1 untested
    expect(summary.overall.slots).toEqual({
      planned: 4,
      executed: 2,
      decoded: 1,
      failed: 1,
      missingAnswer: 1,
      untested: 1,
    })
    expect(summary.overall.decodedRate).toEqual({ numerator: 1, denominator: 2, rate: 0.5 })
    expect(summary.overall.coreVerification).toEqual({
      checkedProposals: 0,
      passedProposals: 0,
      notRunProposals: 1,
    })
  })

  it('refuses incompatible resume configurations and legacy v1 runs', () => {
    const base: EvalRunManifest = {
      schemaVersion: JUDGE_VERSION,
      judgeVersion: JUDGE_VERSION,
      runId: 'r1',
      mode: 'replay',
      dataset: 'terms-items',
      datasetFile: 'tools/ai/samples/terms-items.json',
      datasetSha256: 'hash-a',
      profile: 'bailian/qwen4-max',
      model: 'qwen4-max',
      requestExtras: { enable_thinking: false },
      promptVersion: EVAL_PROMPT_VERSION,
      conditions: CONDITIONS,
      repeats: 1,
      startedAt: '2026-12-21T00:00:00.000Z',
    }
    expect(
      checkResumeCompatibility({
        existing: { runId: 'old-v1', dataset: 'terms-items', promptVersion: 'item-proposal-1' },
        current: base,
        existingAttempts: [],
        expectedPrompts: new Map(),
      })[0],
    ).toContain('schemaVersion')

    expect(
      checkResumeCompatibility({
        existing: { ...base, datasetSha256: 'hash-b' },
        current: base,
        existingAttempts: [],
        expectedPrompts: new Map(),
      }),
    ).toContain('dataset content hash changed since the original run')

    expect(
      checkResumeCompatibility({
        existing: { ...base, profile: 'bailian/qwen3.8-flash', model: 'qwen3.8-flash' },
        current: base,
        existingAttempts: [],
        expectedPrompts: new Map(),
      }).length,
    ).toBeGreaterThanOrEqual(2)

    expect(
      checkResumeCompatibility({
        existing: { ...base, promptVersion: 'item-proposal-1:eval-1' },
        current: base,
        existingAttempts: [],
        expectedPrompts: new Map(),
      })[0],
    ).toContain('promptVersion mismatch')
  })

  it('replays all three conditions offline via CLI, resumes remaining slots, and enforces lock and compatibility', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-items-'))
    try {
      const cli = path.join(ROOT, 'tools/ai/eval-items.ts')
      const cleanEnv = { ...process.env }
      delete cleanEnv.QUALY_LLM_BAILIAN_API_KEY
      delete cleanEnv.QUALY_LLM_BAILIAN_BASE_URL
      delete cleanEnv.QUALY_LLM_OPENAI_API_KEY
      delete cleanEnv.QUALY_LLM_TOKENHUB_API_KEY

      // 1. Full offline replay across excerpt, full-text, batch-context with zero API keys
      const out = execFileSync(
        process.execPath,
        [
          cli,
          '--dataset',
          SAMPLE_DATASET_PATH,
          '--answers',
          SAMPLE_SYNTHETIC_ANSWERS_PATH,
          '--out',
          tmp,
        ],
        { cwd: ROOT, env: cleanEnv, encoding: 'utf8' },
      )
      const dirs = fs.readdirSync(tmp).filter((entry) => !entry.startsWith('.'))
      expect(dirs).toHaveLength(1)
      const runId = dirs[0]!
      const summary = JSON.parse(
        fs.readFileSync(path.join(tmp, runId, 'summary.json'), 'utf8'),
      ) as ReturnType<typeof summarizeEval>
      expect(out).toContain(JUDGE_VERSION)
      expect(summary.judgeVersion).toBe(JUDGE_VERSION)
      expect(summary.mode).toBe('replay')
      expect(summary.profile).toBeNull()
      expect(summary.origins).toEqual({ synthetic: 21, recorded: 0, live: 0 })
      expect(summary.cost).toEqual({ liveCalls: 0, knownMicros: 0, unknownLiveCalls: 0 })
      expect(summary.overall.slots).toEqual({
        planned: 21,
        executed: 21,
        decoded: 21,
        failed: 0,
        missingAnswer: 0,
        untested: 0,
      })
      // In our synthetic fixture, full-text intentionally bleeds '集体项目减半' into article-6-activity-campus
      expect(summary.byCondition['excerpt']!.exactCaseMatchRate).toEqual({
        numerator: 7,
        denominator: 7,
        rate: 1,
      })
      expect(summary.byCondition['full-text']!.forbiddenViolationMatters).toBe(1)
      expect(summary.byCondition['batch-context']!.groupAccuracy).toEqual({
        numerator: 12,
        denominator: 12,
        rate: 1,
      })
      expect(summary.overall.coreVerification.checkedProposals).toBe(0)

      // 2. Partial run + resume completes only missing slots without duplicating completed ones
      const progressPath = path.join(tmp, runId, 'progress.jsonl')
      const allLines = fs
        .readFileSync(progressPath, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
      expect(allLines).toHaveLength(21)
      fs.writeFileSync(progressPath, `${allLines.slice(0, 15).join('\n')}\n`)

      const resumeOut = execFileSync(
        process.execPath,
        [
          cli,
          '--dataset',
          SAMPLE_DATASET_PATH,
          '--answers',
          SAMPLE_SYNTHETIC_ANSWERS_PATH,
          '--out',
          tmp,
          '--resume',
          runId,
        ],
        { cwd: ROOT, env: cleanEnv, encoding: 'utf8' },
      )
      const afterResumeLines = fs
        .readFileSync(progressPath, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
      expect(afterResumeLines).toHaveLength(21)
      expect(resumeOut.match(/^\[\d+\/\d+\]/gm)?.length ?? 0).toBe(6)

      // 3. Incompatible resume (different profile) and legacy v1 run are refused without overwriting
      const legacyId = 'legacy-v1-run'
      const legacyDir = path.join(tmp, legacyId)
      fs.mkdirSync(legacyDir, { recursive: true })
      const legacyManifest = JSON.stringify({
        runId: legacyId,
        dataset: 'terms-items',
        promptVersion: 'item-proposal-1',
      })
      fs.writeFileSync(path.join(legacyDir, 'run.json'), legacyManifest)
      expect(() =>
        execFileSync(
          process.execPath,
          [
            cli,
            '--dataset',
            SAMPLE_DATASET_PATH,
            '--answers',
            SAMPLE_SYNTHETIC_ANSWERS_PATH,
            '--out',
            tmp,
            '--resume',
            legacyId,
          ],
          { cwd: ROOT, env: cleanEnv, encoding: 'utf8', stdio: 'pipe' },
        ),
      ).toThrow(/schemaVersion/)
      expect(fs.readFileSync(path.join(legacyDir, 'run.json'), 'utf8')).toBe(legacyManifest)

      expect(() =>
        execFileSync(
          process.execPath,
          [
            cli,
            '--dataset',
            SAMPLE_DATASET_PATH,
            '--answers',
            SAMPLE_SYNTHETIC_ANSWERS_PATH,
            '--out',
            tmp,
            '--profile',
            'bailian/qwen3.8-flash',
            '--resume',
            runId,
          ],
          { cwd: ROOT, env: cleanEnv, encoding: 'utf8', stdio: 'pipe' },
        ),
      ).toThrow(/cannot resume/)

      // 4. Single-instance lock refuses a concurrent run while an active pid holds .lock
      const lockPath = path.join(tmp, '.lock')
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, runId: 'live-run' }))
      try {
        expect(() =>
          execFileSync(
            process.execPath,
            [
              cli,
              '--dataset',
              SAMPLE_DATASET_PATH,
              '--answers',
              SAMPLE_SYNTHETIC_ANSWERS_PATH,
              '--out',
              tmp,
            ],
            { cwd: ROOT, env: cleanEnv, encoding: 'utf8', stdio: 'pipe' },
          ),
        ).toThrow(/still going/)
      } finally {
        fs.rmSync(lockPath, { force: true })
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('enforces explicit --live vs --answers boundary, backfills missing answers, rejects mismatched repeats and tracks mock live calls', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-items-modes-'))
    try {
      const cli = path.join(ROOT, 'tools/ai/eval-items.ts')
      const envWithDummyKeys = {
        ...process.env,
        QUALY_LLM_BAILIAN_API_KEY: 'dummy-never-used',
        QUALY_LLM_BAILIAN_BASE_URL: 'http://127.0.0.1:1',
      }

      // 1. Neither --answers nor --live exits with usage BEFORE reading provider env or creating a run dir
      const noModeDir = path.join(tmp, 'no-mode')
      let noModeStatus = 0
      try {
        execFileSync(
          process.execPath,
          [cli, '--dataset', SAMPLE_DATASET_PATH, '--out', noModeDir],
          {
            cwd: ROOT,
            env: envWithDummyKeys,
            encoding: 'utf8',
            stdio: 'pipe',
          },
        )
      } catch (error) {
        noModeStatus = (error as { status?: number }).status ?? -1
      }
      expect(noModeStatus).toBe(2)
      expect(fs.existsSync(noModeDir)).toBe(false)

      // 2. Combining --answers and --live is refused with exit code 2
      let bothModesStatus = 0
      try {
        execFileSync(
          process.execPath,
          [
            cli,
            '--dataset',
            SAMPLE_DATASET_PATH,
            '--answers',
            SAMPLE_SYNTHETIC_ANSWERS_PATH,
            '--live',
            '--out',
            noModeDir,
          ],
          { cwd: ROOT, env: envWithDummyKeys, encoding: 'utf8', stdio: 'pipe' },
        )
      } catch (error) {
        bothModesStatus = (error as { status?: number }).status ?? -1
      }
      expect(bothModesStatus).toBe(2)

      // 3. Missing answer placeholder with --allow-missing can be backfilled on --resume without double counting
      const allSynthetic = fs.readFileSync(SAMPLE_SYNTHETIC_ANSWERS_PATH, 'utf8').trim().split('\n')
      const incompleteFile = path.join(tmp, 'incomplete.jsonl')
      fs.writeFileSync(incompleteFile, `${allSynthetic.slice(1).join('\n')}\n`)
      const backfillRoot = path.join(tmp, 'backfill')
      const first = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [incompleteFile],
        allowMissing: true,
        out: backfillRoot,
        silent: true,
      })
      expect(first.summary.overall.slots).toEqual({
        planned: 21,
        executed: 20,
        decoded: 20,
        failed: 0,
        missingAnswer: 1,
        untested: 0,
      })
      const backfilled = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [SAMPLE_SYNTHETIC_ANSWERS_PATH],
        resume: first.runId,
        out: backfillRoot,
        silent: true,
      })
      expect(backfilled.summary.overall.slots).toEqual({
        planned: 21,
        executed: 21,
        decoded: 21,
        failed: 0,
        missingAnswer: 0,
        untested: 0,
      })
      expect(backfilled.summary.origins).toEqual({ synthetic: 21, recorded: 0, live: 0 })

      // 4. Resuming a repeats=2 run with repeats=1 is rejected
      const twiceLines = [
        ...allSynthetic,
        ...allSynthetic.map((line) => {
          const parsed = JSON.parse(line) as { key: string }
          return JSON.stringify({ ...parsed, key: parsed.key.replace(/#1$/, '#2') })
        }),
      ]
      const twiceFile = path.join(tmp, 'twice.jsonl')
      fs.writeFileSync(twiceFile, `${twiceLines.join('\n')}\n`)
      const repRoot = path.join(tmp, 'repeats')
      const rep2 = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [twiceFile],
        repeats: 2,
        out: repRoot,
        silent: true,
      })
      expect(rep2.summary.overall.slots.planned).toBe(42)
      await expect(
        runEvalItems({
          dataset: SAMPLE_DATASET_PATH,
          answers: [SAMPLE_SYNTHETIC_ANSWERS_PATH],
          repeats: 1,
          resume: rep2.runId,
          out: repRoot,
          silent: true,
        }),
      ).rejects.toThrow(/repeats mismatch/)

      // 5. Explicit --live with injected mock caller invokes exactly planned count and tracks live cost
      const liveRoot = path.join(tmp, 'mock-live')
      let mockCalls = 0
      const liveRun = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        live: true,
        profile: 'bailian/qwen4-max',
        conditions: ['excerpt'],
        repeats: 1,
        out: liveRoot,
        silent: true,
        askLive: async () => {
          mockCalls++
          return {
            answer: { items: [proposal({})] },
            error: null,
            latencyMs: 50,
            inputTokens: 1000,
            outputTokens: 500,
          }
        },
      })
      expect(mockCalls).toBe(sampleDataset.cases.length)
      expect(liveRun.summary.mode).toBe('live')
      expect(liveRun.summary.profile).toBe('bailian/qwen4-max')
      expect(liveRun.summary.origins).toEqual({
        synthetic: 0,
        recorded: 0,
        live: sampleDataset.cases.length,
      })
      expect(liveRun.summary.cost.liveCalls).toBe(sampleDataset.cases.length)
      expect(liveRun.summary.cost.unknownLiveCalls).toBe(0)
      expect(liveRun.summary.cost.knownMicros).toBeGreaterThan(0)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
