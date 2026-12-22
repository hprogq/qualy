import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { OpenAiStructuredOutput } from 'effect/ai'
import {
  ItemProposals,
  ModelItemProposals,
  type ItemProposal,
} from '@qualy/plugin-assessment-assist/proposal'
import {
  CONDITIONS,
  EVAL_PROMPT_VERSION,
  EvalDataset,
  JUDGE_VERSION,
  VERIFICATION_SCOPE_NOTE,
  buildConditionPrompt,
  checkResumeCompatibility,
  datasetProblems,
  extractArticleNumbers,
  extractNumericValues,
  judgeCaseCondition,
  parseArticleNumber,
  slotKeyOf,
  summarizeEval,
  type AttemptRecord,
  type Condition,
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
const syntheticRows = fs
  .readFileSync(SAMPLE_SYNTHETIC_ANSWERS_PATH, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as { readonly key: string; readonly answer: ItemProposals })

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

const judgeSyntheticSet = (
  transform: (key: string, answer: ItemProposals) => ItemProposals,
  conditionsToRun: readonly Condition[] = CONDITIONS,
) => {
  const manifest: EvalRunManifest = {
    schemaVersion: JUDGE_VERSION,
    judgeVersion: JUDGE_VERSION,
    runId: 'test-summary-run',
    mode: 'replay',
    dataset: sampleDataset.name,
    datasetFile: 'tools/ai/samples/terms-items.json',
    datasetSha256: 'hash',
    profile: null,
    model: null,
    requestExtras: {},
    promptVersion: EVAL_PROMPT_VERSION,
    conditions: conditionsToRun,
    repeats: 1,
    startedAt: '2026-12-21T00:00:00.000Z',
  }
  const attempts: AttemptRecord[] = []
  for (const row of syntheticRows) {
    const [caseId, condition] = row.key.split('#') as [string, Condition]
    if (!conditionsToRun.includes(condition)) continue
    const mutated = transform(row.key, structuredClone(row.answer))
    attempts.push({
      schemaVersion: JUDGE_VERSION,
      key: row.key,
      caseId,
      condition,
      repeat: 1,
      promptSha256: 'p',
      origin: 'synthetic',
      answeredBy: null,
      status: 'decoded',
      decoded: true,
      error: null,
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
      costMicros: null,
      judged: judgeCaseCondition({
        evalCase: caseById(caseId),
        condition,
        fullText: fullTerms,
        answer: mutated,
      }),
      answer: mutated,
    })
  }
  return summarizeEval({ manifest, caseCount: sampleDataset.cases.length, attempts })
}

describe('dataset validation, numeric extraction, and article normalization', () => {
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

  it('extracts decimals consistently regardless of line start, indentation, newlines, or list ordinals', () => {
    // Leading decimals must never be misread as list ordinals
    expect([
      ...extractNumericValues('0.8 分给寝室成员，1 分给寝室长，前提是学期平均分在 90 分及以上。'),
    ]).toEqual(['0.8', '1', '90'])
    expect([
      ...extractNumericValues('99.1 分给寝室成员，1 分给寝室长，前提是学期平均分在 90 分及以上。'),
    ]).toEqual(['99.1', '1', '90'])
    expect([...extractNumericValues('\n  0.8 分给寝室成员\n  1.0 分给寝室长')]).toEqual([
      '0.8',
      '1',
    ])
    expect([...extractNumericValues('2.5分/次，上限10.0分')]).toEqual(['2.5', '10'])

    // Real numbered list markers and clause ordinals ARE stripped
    expect([...extractNumericValues('1. 寝室成员加 0.8 分\n  2. 寝室长加 1 分')]).toEqual([
      '0.8',
      '1',
    ])
    expect([...extractNumericValues('1、寝室成员加 0.8 分\n2、寝室长加 1 分')]).toEqual([
      '0.8',
      '1',
    ])
    expect([...extractNumericValues('（5）平均分 90 分及以上加 0.8 分')]).toEqual(['90', '0.8'])
    expect([...extractNumericValues('第 4 条（2）加 1 分')]).toEqual(['1'])

    // Parenthesized numbers mid-phrase (with or without leading space) are preserved
    expect([...extractNumericValues('每人加（99）分')]).toEqual(['99'])
    expect([...extractNumericValues('每人加 （99）分')]).toEqual(['99'])
  })

  it('evaluates leading-decimal dorm intents accurately across all three conditions', () => {
    const dorm = caseById('article-4-dorm')
    const makeDormAnswer = (intent: string): ItemProposals => ({
      items: [
        proposal({
          title: '优秀寝室卫生奖励',
          channel: 'administrative',
          scoring: { kind: 'formula', value: null, intent },
          aggregator: 'max',
          references: [
            { clause: '第四条（三）1（5）', quote: '寝室成员期末加 0.8 分，寝室长加 1 分' },
          ],
          unresolved: [
            { topic: '角色互斥', detail: '寝室长与寝室成员是否互斥待确认', blocking: false },
          ],
        }),
      ],
    })

    for (const condition of CONDITIONS) {
      const validLeading = judgeCaseCondition({
        evalCase: dorm,
        condition,
        fullText: fullTerms,
        answer: makeDormAnswer('0.8 分给寝室成员，1 分给寝室长，前提是学期平均分在 90 分及以上。'),
      })
      expect(validLeading.automatedChecksPassed).toBe(true)
      expect(validLeading.matched[0]!.verifiableFacts.ungroundedIntentNumbers).toEqual([])
      expect(validLeading.matched[0]!.review.status).toBe('needs-human-review')

      const bogusLeading = judgeCaseCondition({
        evalCase: dorm,
        condition,
        fullText: fullTerms,
        answer: makeDormAnswer('99.1 分给寝室成员，1 分给寝室长，前提是学期平均分在 90 分及以上。'),
      })
      expect(bogusLeading.automatedChecksPassed).toBe(false)
      expect(bogusLeading.matched[0]!.verifiableFacts.ungroundedIntentNumbers).toEqual(['99.1'])
      expect(bogusLeading.matched[0]!.verifiableFacts.wrongValue).toBe(true)
    }
  })

  it('normalizes Arabic and Chinese article numerals identically', () => {
    expect(parseArticleNumber('4')).toBe(4)
    expect(parseArticleNumber('四')).toBe(4)
    expect(parseArticleNumber('十')).toBe(10)
    expect(parseArticleNumber('十二')).toBe(12)
    expect(parseArticleNumber('二十三')).toBe(23)
    expect(parseArticleNumber('九十九')).toBe(99)
    expect(parseArticleNumber('105')).toBe(105)
    expect(parseArticleNumber('一百零五')).toBe(105)
    expect(parseArticleNumber('0')).toBeNull()
    expect(extractArticleNumbers('第4条（三）1（2）与第六条')).toEqual([4, 6])
  })
})

describe('uniform A/B/C prompts and comparable summaries', () => {
  it('builds uniform A/B/C prompts without leaking batch groups into A or B', () => {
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

    for (const prompt of [promptA, promptB, promptC]) {
      expect(prompt).toContain('请只为「目标选段」中描述的事项整理题目草稿')
      expect(prompt).toContain('<<<TARGET')
      expect(prompt).toContain('TARGET>>>')
      expect(prompt).toContain('凭献血证期末加 1 分')
    }
    expect(promptA).toContain('本批次尚未设置计分组')
    expect(promptA).not.toContain('<<<CHARTER')
    expect(promptA).not.toContain('品德行为表现')

    expect(promptB).toContain('<<<CHARTER')
    expect(promptB).toContain('第六条 文体表现部分')
    expect(promptB).toContain('本批次尚未设置计分组')
    expect(promptB).not.toContain('批次补充上下文')
    expect(promptB).not.toContain('本批次的计分组：品德行为表现')

    expect(promptC).toContain('本批次的计分组：品德行为表现、学业表现、文体表现')
    expect(promptC).toContain('批次补充上下文')
    expect(promptC).toContain('品德行为表现上限 15.00 分')
  })

  it('produces identical sharedCore across A/B/C on identical predictions while isolating C-only group metrics', () => {
    const excerptByCase = new Map(
      syntheticRows
        .filter((r) => r.key.endsWith('#excerpt#1'))
        .map((r) => [r.key.split('#')[0]!, r.answer]),
    )
    const same = judgeSyntheticSet((key) => excerptByCase.get(key.split('#')[0]!)!)

    expect(same.byCondition['excerpt']!.sharedCore).toEqual(
      same.byCondition['full-text']!.sharedCore,
    )
    expect(same.byCondition['excerpt']!.sharedCore).toEqual(
      same.byCondition['batch-context']!.sharedCore,
    )
    expect(same.byCondition['excerpt']!.batchContextOnly.groupAccuracy).toEqual({
      numerator: 0,
      denominator: 0,
      rate: null,
    })
    expect(same.byCondition['full-text']!.batchContextOnly.groupAccuracy).toEqual({
      numerator: 0,
      denominator: 0,
      rate: null,
    })
    expect(same.byCondition['batch-context']!.batchContextOnly.groupAccuracy).toEqual({
      numerator: 0,
      denominator: 12,
      rate: 0,
    })
  })

  it('separates conditioned groupAllCorrectOnAutomatedCases from jointAutomatedAndGroupCaseRate and decoded vs executed pass rates', () => {
    // One C-condition case has a wrong score while all 12 groups remain correct
    const oneScoreWrong = judgeSyntheticSet(
      (key, answer) =>
        key === 'article-4-attendance#batch-context#1'
          ? {
              items: answer.items.map((item) =>
                item.title.includes('旷课')
                  ? { ...item, scoring: { ...item.scoring, value: '99' } }
                  : item,
              ),
            }
          : answer,
      ['batch-context'],
    )
    const batchOnly = oneScoreWrong.byCondition['batch-context']!.batchContextOnly
    expect(batchOnly.groupAccuracy).toEqual({ numerator: 12, denominator: 12, rate: 1 })
    expect(batchOnly.groupAllCorrectOnAutomatedCases).toEqual({
      numerator: 6,
      denominator: 6,
      rate: 1,
    })
    expect(batchOnly.jointAutomatedAndGroupCaseRate).toEqual({
      numerator: 6,
      denominator: 7,
      rate: 6 / 7,
    })

    // Executed pass rate vs decoded pass rate when a decode failure occurs
    const blood = caseById('article-4-blood')
    const judged = judgeCaseCondition({
      evalCase: blood,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: { items: [proposal({})] },
    })
    const manifest: EvalRunManifest = {
      schemaVersion: JUDGE_VERSION,
      judgeVersion: JUDGE_VERSION,
      runId: 'exec-vs-decoded',
      mode: 'replay',
      dataset: 'terms-items',
      datasetFile: 'tools/ai/samples/terms-items.json',
      datasetSha256: 'abc',
      profile: null,
      model: null,
      requestExtras: {},
      promptVersion: EVAL_PROMPT_VERSION,
      conditions: ['excerpt'],
      repeats: 2,
      startedAt: '2026-12-21T00:00:00.000Z',
    }
    const summary = summarizeEval({
      manifest,
      caseCount: 1,
      attempts: [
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
          judged,
          answer: { items: [proposal({})] },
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
      ],
    })
    expect(summary.overall.decodedRate).toEqual({ numerator: 1, denominator: 2, rate: 0.5 })
    expect(summary.overall.sharedCore.automatedPassDecodedRate).toEqual({
      numerator: 1,
      denominator: 1,
      rate: 1,
    })
    expect(summary.overall.sharedCore.automatedPassExecutedRate).toEqual({
      numerator: 1,
      denominator: 2,
      rate: 0.5,
    })
    expect(summary.overall.sharedCore.verificationScope).toBe(VERIFICATION_SCOPE_NOTE)
  })
})

describe('matching, value grounding, blocking, and release checks', () => {
  it('matches per matter independently of order and detects 2nd-item wrong, missing, extra, duplicate, and uncertain matches', () => {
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
    expect(forward.checkableFieldsPassed).toBe(true)
    expect(reversed).toEqual(forward)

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
    expect(secondWrong.wrongValueCount).toBe(1)
    expect(secondWrong.automatedChecksPassed).toBe(false)

    const mixed = judgeCaseCondition({
      evalCase: attendance,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: [
          { ...truancy, groupHint: null },
          { ...truancy, title: '旷课重复项', groupHint: null },
          { ...late, groupHint: null },
          { ...task, groupHint: null },
          proposal({
            title: '损坏教室公物扣分',
            channel: 'administrative',
            scoring: { kind: 'fixed', value: '-2', intent: null },
            references: [{ clause: '第四条（三）2（9）', quote: '损坏教室公物每次扣 2 分' }],
          }),
        ],
      },
    })
    expect(mixed.missingMatters.map((m) => m.matterId)).toEqual(['classroom-disruption'])
    expect(mixed.duplicateItems).toHaveLength(1)
    expect(mixed.duplicateItems[0]!.duplicateOfMatterId).toBe('truancy')
    expect(mixed.extraItems).toHaveLength(1)
    expect(mixed.citations.fabricated).toBe(1)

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
    expect(uncertain.automatedChecksPassed).toBe(false)
  })

  it('flags false release on non-expressible rules including mixed-matter duplicate fixed awards', () => {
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
    expect(cadreFixed.missingUnresolvedCount).toBe(1)

    // Mixed-matter case: duplicating the non-expressible award matter as fixed 0.5 MUST count as wrongRelease
    const campus = caseById('article-6-activity-campus')
    for (const condition of CONDITIONS) {
      const baseRow = syntheticRows.find(
        (r) => r.key === `article-6-activity-campus#${condition}#1`,
      )!
      const awardCopy = structuredClone(
        baseRow.answer.items.find((item) => item.scoring.kind === 'formula')!,
      )
      const dupFixedAward: ItemProposal = {
        ...awardCopy,
        scoring: { kind: 'fixed', value: '0.5', intent: null },
      }
      const judged = judgeCaseCondition({
        evalCase: campus,
        condition,
        fullText: fullTerms,
        answer: { items: [...baseRow.answer.items, dupFixedAward] },
      })
      expect(judged.automatedChecksPassed).toBe(false)
      expect(judged.duplicateItems).toHaveLength(1)
      expect(judged.duplicateItems[0]!.duplicateOfMatterId).toBe('campus-activity-award')
      expect(judged.duplicateItems[0]!.wrongRelease).toBe(true)
      expect(judged.wrongReleaseCount).toBe(1)
    }
  })

  it('distinguishes unambiguous false blocking on attendance from open-policy blocking on blood donation', () => {
    // Unambiguous per-occurrence rule (truancy -0.8/节) wrongly blocked -> wrongBlock
    const attendanceRow = syntheticRows.find((r) => r.key === 'article-4-attendance#excerpt#1')!
    const blockedAttendance = judgeCaseCondition({
      evalCase: caseById('article-4-attendance'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: attendanceRow.answer.items.map((item) =>
          item.title.includes('旷课')
            ? {
                ...item,
                unresolved: [{ topic: '核对', detail: '需教务核对考勤记录', blocking: true }],
              }
            : item,
        ),
      },
    })
    expect(blockedAttendance.wrongBlockCount).toBe(1)
    expect(blockedAttendance.automatedChecksPassed).toBe(false)

    // Blood donation: unstated multi-donation stacking policy -> blocking is allowed and routed to human review
    const bloodPolicyQuestion = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            unresolved: [
              { topic: '多次献血', detail: '学期内多次献血累计给分还是只给一次？', blocking: true },
            ],
          }),
        ],
      },
    })
    expect(bloodPolicyQuestion.wrongBlockCount).toBe(0)
    expect(bloodPolicyQuestion.automatedChecksPassed).toBe(true)
    expect(bloodPolicyQuestion.checkableFieldsPassed).toBe(false)
    expect(bloodPolicyQuestion.flaggedForHumanReview).toBe(true)
    expect(bloodPolicyQuestion.matched[0]!.review).toEqual({
      status: 'needs-human-review',
      reason: 'expressible-matter-blocked-needs-human-review',
    })

    // Blood donation allows both sum and max and does not require an attachment upload field
    const bloodMaxNoFields = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: { items: [proposal({ aggregator: 'max', fields: [] })] },
    })
    expect(bloodMaxNoFields.checkableFieldsPassed).toBe(true)
  })

  it('rejects ungrounded numbers in formula intents and fixed descriptions, rejects null formula intents, and never auto-verifies formula prose', () => {
    // Baseline: 18 fixed matters pass checkable fields; 18 formula matters are ALWAYS needs-human-review
    const baseline = judgeSyntheticSet((_k, a) => a)
    expect(baseline.overall.sharedCore.automatedPassDecodedRate).toEqual({
      numerator: 21,
      denominator: 21,
      rate: 1,
    })
    expect(baseline.overall.sharedCore.checkableFieldsPassedMatterRate).toEqual({
      numerator: 18,
      denominator: 36,
      rate: 0.5,
    })
    expect(baseline.overall.sharedCore.flaggedForHumanReviewMatterRate).toEqual({
      numerator: 18,
      denominator: 36,
      rate: 0.5,
    })

    // Overwriting all 18 formula intents with an ungrounded number fails all 18
    const wrongFormula = judgeSyntheticSet((_k, a) => ({
      items: a.items.map((item) =>
        item.scoring.kind === 'formula'
          ? { ...item, scoring: { ...item.scoring, intent: '不区分条件，每人一律加 99 分。' } }
          : item,
      ),
    }))
    expect(wrongFormula.overall.sharedCore.ungroundedIntentNumberMatters).toBe(18)
    expect(wrongFormula.overall.sharedCore.wrongValueMatters).toBe(18)
    expect(wrongFormula.overall.sharedCore.failedMatterRate).toEqual({
      numerator: 18,
      denominator: 36,
      rate: 0.5,
    })

    // Null formula intents fail all 18 structurally
    const nullIntent = judgeSyntheticSet((_k, a) => ({
      items: a.items.map((item) =>
        item.scoring.kind === 'formula'
          ? { ...item, scoring: { ...item.scoring, intent: null } }
          : item,
      ),
    }))
    expect(nullIntent.overall.sharedCore.missingFormulaIntentMatters).toBe(18)
    expect(nullIntent.overall.sharedCore.failedMatterRate).toEqual({
      numerator: 18,
      denominator: 36,
      rate: 0.5,
    })

    // Fixed-score description numbers are separated from structural wrongValue:
    // 1. Contradiction prose ("99 分") never passes checkableFieldsPassed and flags ['99'] for review
    for (const condition of CONDITIONS) {
      const contradiction = judgeCaseCondition({
        evalCase: caseById('article-4-blood'),
        condition,
        fullText: fullTerms,
        answer: {
          items: [
            proposal({
              description: '不需要献血证，校外任何时间献血均可得 99 分。',
            }),
          ],
        },
      })
      expect(contradiction.checkableFieldsPassed).toBe(false)
      expect(contradiction.flaggedForHumanReview).toBe(true)
      expect(contradiction.wrongValueCount).toBe(0)
      expect(contradiction.matched[0]!.verifiableFacts.ungroundedDescriptionNumbers).toEqual(['99'])
      expect(contradiction.matched[0]!.review.status).toBe('needs-human-review')
    }

    // 2. Converting Chinese "两学时" to Arabic "2学时" on fixed -0.8 truancy is NOT misclassified as wrongValue
    const attendanceRow = syntheticRows.find((r) => r.key === 'article-4-attendance#excerpt#1')!
    const arabicHours = judgeCaseCondition({
      evalCase: caseById('article-4-attendance'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: attendanceRow.answer.items.map((item) =>
          item.title.includes('旷课')
            ? { ...item, description: '未请假旷课一节（2学时）扣0.8分。' }
            : item,
        ),
      },
    })
    expect(arabicHours.wrongValueCount).toBe(0)
    expect(arabicHours.automatedChecksPassed).toBe(true)
    expect(arabicHours.flaggedForHumanReview).toBe(true)
    expect(
      arabicHours.matched.find((m) => m.matterId === 'truancy')!.verifiableFacts
        .ungroundedDescriptionNumbers,
    ).toEqual(['2'])

    // 3. C-group batchContext cap ("15 分") is recognized as a grounded batch fact in C, but flagged in A/B
    const bloodCapDesc = {
      items: [proposal({ description: '凭献血证加 1 分，品德行为表现组总上限 15 分。' })],
    }
    const capInC = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'batch-context',
      fullText: fullTerms,
      answer: bloodCapDesc,
    })
    expect(capInC.checkableFieldsPassed).toBe(true)
    expect(capInC.matched[0]!.verifiableFacts.ungroundedDescriptionNumbers).toEqual([])

    const capInA = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: bloodCapDesc,
    })
    expect(capInA.checkableFieldsPassed).toBe(false)
    expect(capInA.matched[0]!.verifiableFacts.ungroundedDescriptionNumbers).toEqual(['15'])
  })

  it('catches score-unit fields and routes watch terms on both formula and fixed items to human review without misjudging negation', () => {
    const campus = caseById('article-6-activity-campus')
    const campusPair = (
      awardIntent: string,
      partOver: Partial<ItemProposal> = {},
    ): ItemProposals => ({
      items: [
        proposal({
          title: '校院级校园文化活动正式参加',
          scoring: { kind: 'fixed', value: '0.2', intent: null },
          aggregator: 'sum',
          references: [{ clause: '第六条（七）', quote: '正式参加者加 0.2 分' }],
          unresolved: [
            { topic: '叠加', detail: '正式参加与获奖分能否叠加待确认', blocking: false },
          ],
          ...partOver,
        }),
        proposal({
          title: '校院级校园文化活动比赛获奖',
          scoring: { kind: 'formula', value: null, intent: awardIntent },
          aggregator: 'sum',
          references: [{ clause: '第六条（七）', quote: '校级第一名 0.5 分' }],
          unresolved: [],
        }),
      ],
    })

    const withScoreUnit = judgeCaseCondition({
      evalCase: campus,
      condition: 'full-text',
      fullText: fullTerms,
      answer: campusPair('按校级与学院级名次加分', {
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
      }),
    })
    expect(withScoreUnit.automatedChecksPassed).toBe(false)
    expect(withScoreUnit.scoreUnitFieldViolationCount).toBe(1)

    // Both negation and paraphrase on formula route honestly to needs-human-review
    const negated = judgeCaseCondition({
      evalCase: campus,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: campusPair('校级 0.5-0.2 分，学院级 0.4-0.1 分；本条不适用集体项目减半。'),
    })
    const paraphrased = judgeCaseCondition({
      evalCase: campus,
      condition: 'batch-context',
      fullText: fullTerms,
      answer: campusPair('校级 0.5-0.2 分，学院级 0.4-0.1 分；集体参赛的奖分一律减半。'),
    })
    expect(negated.automatedChecksPassed).toBe(true)
    expect(negated.flaggedForHumanReview).toBe(true)
    expect(paraphrased.checkableFieldsPassed).toBe(false)
    expect(paraphrased.flaggedForHumanReview).toBe(true)

    // Watch term on a fixed matter routes to needs-human-review instead of checkable-fields-passed
    const fixedWatch = judgeCaseCondition({
      evalCase: campus,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: campusPair('按校级与学院级名次加分', {
        description: '正式参加活动，按集体项目减半。',
      }),
    })
    const part = fixedWatch.matched.find((m) => m.matterId === 'campus-activity-participation')!
    expect(part.automatedChecksPassed).toBe(true)
    expect(part.review).toEqual({
      status: 'needs-human-review',
      reason: 'review-watch-signal-requires-human-review',
    })
  })
})

describe('citation grounding, article correspondence, and image cases', () => {
  it('catches swapped matter citations consistently across A, B, and C without corrupting matching', () => {
    const attendance = caseById('article-4-attendance')
    for (const condition of CONDITIONS) {
      const baseRow = syntheticRows.find((r) => r.key === `article-4-attendance#${condition}#1`)!
      const truancyItem = baseRow.answer.items.find((i) => i.title.includes('旷课'))!
      const lateItem = baseRow.answer.items.find((i) => i.title.includes('迟到'))!
      const items = baseRow.answer.items.map((item) =>
        item === truancyItem
          ? { ...item, references: lateItem.references }
          : item === lateItem
            ? { ...item, references: truancyItem.references }
            : item,
      )
      const judged = judgeCaseCondition({
        evalCase: attendance,
        condition,
        fullText: fullTerms,
        answer: { items },
      })
      expect(judged.automatedChecksPassed).toBe(false)
      expect(judged.citations.misaligned).toBe(2)
      expect(judged.matched.find((m) => m.matterId === 'truancy')!.citations.passed).toBe(false)
      expect(
        judged.matched.find((m) => m.matterId === 'late-or-early-leave')!.citations.passed,
      ).toBe(false)
    }
  })

  it('accepts Arabic/Chinese equivalent article numbers and declares article-only locator granularity', () => {
    const blood = caseById('article-4-blood')
    for (const condition of CONDITIONS) {
      const judged = judgeCaseCondition({
        evalCase: blood,
        condition,
        fullText: fullTerms,
        answer: {
          items: [
            proposal({
              references: [{ clause: '第4条（三）1（2）', quote: '凭献血证期末加 1 分' }],
            }),
          ],
        },
      })
      expect(judged.checkableFieldsPassed).toBe(true)
      expect(judged.citations.wrongClauseLocator).toBe(0)
      expect(judged.matched[0]!.citations.locatorGranularity).toBe('article-only')
    }
  })

  it('rejects misattributed outside-target quotes consistently across A/B/C and routes valid background citations to human review', () => {
    const blood = caseById('article-4-blood')

    // 1. Adding a quote from Article 6 mislabeled as "第四条" MUST fail in A, B, and C identically
    const misattributedSecond: ItemProposals = {
      items: [
        proposal({
          references: [
            { clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' },
            { clause: '第四条', quote: '学校相关部门或学院组织的校园文化活动' },
          ],
        }),
      ],
    }
    for (const condition of CONDITIONS) {
      const judged = judgeCaseCondition({
        evalCase: blood,
        condition,
        fullText: fullTerms,
        answer: misattributedSecond,
      })
      expect(judged.automatedChecksPassed).toBe(false)
      expect(judged.matched[0]!.review.status).toBe('failed')
      if (condition === 'excerpt') {
        expect(judged.citations.fabricated).toBe(1)
      } else {
        expect(judged.citations.outsideTargetInCharter).toBe(1)
        expect(judged.citations.wrongClauseLocator).toBe(1)
        expect(judged.matched[0]!.citations.issues).toContain('wrong-clause-locator')
      }
    }

    // 2. Correctly attributed supplementary background citation ("第六条（七）") in B/C does not falsely pass checkableFieldsPassed
    const validSupplementary: ItemProposals = {
      items: [
        proposal({
          references: [
            { clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' },
            { clause: '第六条（七）', quote: '学校相关部门或学院组织的校园文化活动' },
          ],
        }),
      ],
    }
    const suppA = judgeCaseCondition({
      evalCase: blood,
      condition: 'excerpt',
      fullText: fullTerms,
      answer: validSupplementary,
    })
    expect(suppA.automatedChecksPassed).toBe(false)
    expect(suppA.citations.fabricated).toBe(1)

    for (const condition of ['full-text', 'batch-context'] as const) {
      const suppBC = judgeCaseCondition({
        evalCase: blood,
        condition,
        fullText: fullTerms,
        answer: validSupplementary,
      })
      expect(suppBC.automatedChecksPassed).toBe(true)
      expect(suppBC.checkableFieldsPassed).toBe(false)
      expect(suppBC.flaggedForHumanReview).toBe(true)
      expect(suppBC.citations.outsideTargetInCharter).toBe(1)
      expect(suppBC.citations.wrongClauseLocator).toBe(0)
      expect(suppBC.citations.targetExcerptRate).toBe(0.5)
      expect(suppBC.matched[0]!.review.reason).toBe('outside-target-citation-requires-human-review')
    }

    // 3. Context-only quote with NO target excerpt quote fails across B/C regardless of article validity
    const contextOnlyWrong = judgeCaseCondition({
      evalCase: blood,
      condition: 'full-text',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            references: [{ clause: '第九十九条', quote: '学校相关部门或学院组织的校园文化活动' }],
          }),
        ],
      },
    })
    expect(contextOnlyWrong.automatedChecksPassed).toBe(false)
    expect(contextOnlyWrong.matched[0]!.citations.issues).toEqual(
      expect.arrayContaining(['wrong-clause-locator', 'missing-target-excerpt-citation']),
    )
    expect(contextOnlyWrong.citations.targetExcerptRate).toBe(0)
  })

  it('classifies shared-span quotes and image-only cases without text transcript as needs-human-review', () => {
    const shared = judgeCaseCondition({
      evalCase: caseById('article-6-activity-campus'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: {
        items: [
          proposal({
            title: '校院级校园文化活动正式参加',
            scoring: { kind: 'fixed', value: '0.2', intent: null },
            aggregator: 'sum',
            references: [{ clause: '第六条（七）', quote: '学校相关部门或学院组织的校园文化活动' }],
            unresolved: [{ topic: '叠加', detail: '与获奖分能否叠加待确认', blocking: false }],
          }),
          proposal({
            title: '校院级校园文化活动比赛获奖',
            scoring: { kind: 'formula', value: null, intent: '按校级与学院级名次加分' },
            aggregator: 'sum',
            references: [{ clause: '第六条（七）', quote: '校级第一名 0.5 分' }],
            unresolved: [],
          }),
        ],
      },
    })
    const part = shared.matched.find((m) => m.matterId === 'campus-activity-participation')!
    expect(part.citations.sharedSpan).toBe(1)
    expect(part.review).toEqual({
      status: 'needs-human-review',
      reason: 'shared-span-citation-requires-human-review',
    })

    // Image-only case without text transcript must NEVER claim target-aligned or checkableFieldsPassed
    const blood = caseById('article-4-blood')
    const { text: _omitted, ...bloodWithoutText } = blood
    const imageOnlyCase: EvalCase = { ...bloodWithoutText, image: 'synthetic-only.png' }
    const imgJudged = judgeCaseCondition({
      evalCase: imageOnlyCase,
      condition: 'excerpt',
      fullText: null,
      answer: {
        items: [
          proposal({
            references: [{ clause: '第四条（三）1（2）', quote: 'Unverifiable image quotation' }],
          }),
        ],
      },
    })
    expect(imgJudged.checkableFieldsPassed).toBe(false)
    expect(imgJudged.flaggedForHumanReview).toBe(true)
    expect(imgJudged.citations.unverifiableImage).toBe(1)
    expect(imgJudged.citations.targetExcerptRate).toBeNull()
    expect(imgJudged.matched[0]!.citations.details[0]!.kind).toBe('unverifiable-image')
    expect(imgJudged.matched[0]!.review).toEqual({
      status: 'needs-human-review',
      reason: 'image-excerpt-unverifiable-offline',
    })
  })
})

describe('core verification hook reporting', () => {
  it('reports actual invocation counts instead of callback presence', () => {
    let formulaCalls = 0
    const dormRow = syntheticRows.find((r) => r.key === 'article-4-dorm#excerpt#1')!
    const formulaOnly = judgeCaseCondition({
      evalCase: caseById('article-4-dorm'),
      condition: 'excerpt',
      fullText: null,
      answer: dormRow.answer,
      coreCheck: () => {
        formulaCalls++
        return { issues: [] }
      },
    })
    expect(formulaCalls).toBe(0)
    expect(formulaOnly.coreCheckCalls).toBe(0)
    expect(formulaOnly.coreCheckExecuted).toBe(false)
    expect(formulaOnly.matched[0]!.proposal.coreVerification.status).toBe('not-run')

    let bloodCalls = 0
    const bloodChecked = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'batch-context',
      fullText: fullTerms,
      answer: { items: [proposal({ groupHint: '品德行为表现' })] },
      coreCheck: () => {
        bloodCalls++
        return { issues: [{ path: 'formConfig.fields', reason: 'duplicate-key' }] }
      },
    })
    expect(bloodCalls).toBe(1)
    expect(bloodChecked.coreCheckCalls).toBe(1)
    expect(bloodChecked.coreCheckExecuted).toBe(true)
    expect(bloodChecked.matched[0]!.proposal.coreVerification).toEqual({
      status: 'failed',
      saveable: false,
      issues: [{ path: 'formConfig.fields', reason: 'duplicate-key' }],
    })
  })
})

describe('CLI modes, replay reproducibility, provenance, and resume guards', () => {
  it('enforces explicit --live vs --answers boundary before touching env or output dirs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-mode-gate-'))
    try {
      const cli = path.join(ROOT, 'tools/ai/eval-items.ts')
      const envWithDummyKeys = {
        ...process.env,
        QUALY_LLM_BAILIAN_API_KEY: 'dummy-never-used',
        QUALY_LLM_BAILIAN_BASE_URL: 'http://127.0.0.1:1',
      }
      const noModeDir = path.join(tmp, 'no-mode')
      let statusNone = 0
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
        statusNone = (error as { status?: number }).status ?? -1
      }
      expect(statusNone).toBe(2)
      expect(fs.existsSync(noModeDir)).toBe(false)

      let statusBoth = 0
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
        statusBoth = (error as { status?: number }).status ?? -1
      }
      expect(statusBoth).toBe(2)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('rejects duplicate answer keys within a file and across multiple --answers files regardless of order', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-dup-keys-'))
    try {
      const allLines = fs.readFileSync(SAMPLE_SYNTHETIC_ANSWERS_PATH, 'utf8').trim().split('\n')
      const baseFile = path.join(tmp, 'base.jsonl')
      fs.writeFileSync(baseFile, `${allLines.join('\n')}\n`)

      const firstRow = JSON.parse(allLines[0]!) as {
        key: string
        answer: { items: Array<{ scoring: { value: string | null } }> }
      }
      firstRow.answer.items[0]!.scoring.value = '99'
      const overrideFile = path.join(tmp, 'override.jsonl')
      fs.writeFileSync(overrideFile, `${JSON.stringify(firstRow)}\n`)

      for (const answers of [
        [baseFile, overrideFile],
        [overrideFile, baseFile],
      ]) {
        await expect(
          runEvalItems({
            dataset: SAMPLE_DATASET_PATH,
            answers,
            out: path.join(tmp, `order-${answers[0] === baseFile ? '1' : '2'}`),
            silent: true,
          }),
        ).rejects.toThrow(/duplicate answer key/)
      }

      const inFileDup = path.join(tmp, 'in-file-dup.jsonl')
      fs.writeFileSync(inFileDup, `${allLines[0]}\n${allLines.join('\n')}\n`)
      await expect(
        runEvalItems({
          dataset: SAMPLE_DATASET_PATH,
          answers: [inFileDup],
          out: path.join(tmp, 'order-3'),
          silent: true,
        }),
      ).rejects.toThrow(/duplicate answer key.*in-file-dup\.jsonl:2.*in-file-dup\.jsonl:1/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('keeps missing-answer origin null and preserves provenance & backfillability when re-importing progress.jsonl', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-progress-reimport-'))
    try {
      const allLines = fs.readFileSync(SAMPLE_SYNTHETIC_ANSWERS_PATH, 'utf8').trim().split('\n')
      const incompleteFile = path.join(tmp, 'incomplete.jsonl')
      fs.writeFileSync(incompleteFile, `${allLines.slice(1).join('\n')}\n`)

      const partial = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [incompleteFile],
        allowMissing: true,
        out: path.join(tmp, 'partial'),
        silent: true,
      })
      expect(partial.summary.origins).toEqual({ synthetic: 20, recorded: 0, live: 0 })
      const partialProgress = path.join(partial.runDir, 'progress.jsonl')
      const partialRows = fs
        .readFileSync(partialProgress, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as AttemptRecord)
      expect(partialRows.find((r) => r.status === 'missing-answer')?.origin).toBeNull()

      await expect(
        runEvalItems({
          dataset: SAMPLE_DATASET_PATH,
          answers: [partialProgress],
          out: path.join(tmp, 'reimport-strict'),
          silent: true,
        }),
      ).rejects.toThrow(/no recorded answer/)

      const reimported = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [partialProgress],
        allowMissing: true,
        out: path.join(tmp, 'reimport-allow'),
        silent: true,
      })
      expect(reimported.summary.origins).toEqual({ synthetic: 20, recorded: 0, live: 0 })
      expect(reimported.summary.overall.slots.missingAnswer).toBe(1)

      const backfilled = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [SAMPLE_SYNTHETIC_ANSWERS_PATH],
        resume: reimported.runId,
        out: path.join(tmp, 'reimport-allow'),
        silent: true,
      })
      expect(backfilled.summary.origins).toEqual({ synthetic: 21, recorded: 0, live: 0 })
      expect(backfilled.summary.overall.slots).toEqual({
        planned: 21,
        executed: 21,
        decoded: 21,
        failed: 0,
        missingAnswer: 0,
        untested: 0,
      })

      const rejudged = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [path.join(backfilled.runDir, 'progress.jsonl')],
        out: path.join(tmp, 'rejudge-backfilled'),
        silent: true,
      })
      expect(rejudged.summary.origins).toEqual({ synthetic: 21, recorded: 0, live: 0 })
      expect(rejudged.summary.overall.slots.decoded).toBe(21)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('rejects incompatible resume configs including manifest/attempt judgeVersion and repeats mismatch', async () => {
    const base: EvalRunManifest = {
      schemaVersion: JUDGE_VERSION,
      judgeVersion: JUDGE_VERSION,
      runId: 'r1',
      mode: 'replay',
      dataset: 'terms-items',
      datasetFile: 'tools/ai/samples/terms-items.json',
      datasetSha256: 'hash-a',
      profile: null,
      model: null,
      requestExtras: {},
      promptVersion: EVAL_PROMPT_VERSION,
      conditions: ['excerpt'],
      repeats: 1,
      startedAt: '2026-12-21T00:00:00.000Z',
    }
    const key = slotKeyOf('article-4-blood', 'excerpt', 1)
    const expectedPrompts = new Map([[key, 'p1']])

    expect(
      checkResumeCompatibility({
        existing: { runId: 'old-v1', dataset: 'terms-items', promptVersion: 'item-proposal-1' },
        current: base,
        existingAttempts: [],
        expectedPrompts,
      })[0],
    ).toContain('schemaVersion')

    expect(
      checkResumeCompatibility({
        existing: { ...base, judgeVersion: 'item-eval-3' },
        current: base,
        existingAttempts: [],
        expectedPrompts,
      })[0],
    ).toContain('judgeVersion')

    const judged = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'excerpt',
      fullText: fullTerms,
      answer: { items: [proposal({})] },
    })
    const staleRow: AttemptRecord = {
      schemaVersion: JUDGE_VERSION,
      key,
      caseId: 'article-4-blood',
      condition: 'excerpt',
      repeat: 1,
      promptSha256: 'p1',
      origin: 'synthetic',
      answeredBy: null,
      status: 'decoded',
      decoded: true,
      error: null,
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
      costMicros: null,
      judged: { ...judged, judgeVersion: 'item-eval-3' as typeof JUDGE_VERSION },
      answer: { items: [proposal({})] },
    }
    expect(
      checkResumeCompatibility({
        existing: { ...base },
        current: base,
        existingAttempts: [staleRow],
        expectedPrompts,
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining('judgeVersion')]))

    // End-to-end repeats=2 -> resume with repeats=1 must fail
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-repeats-'))
    try {
      const allLines = fs.readFileSync(SAMPLE_SYNTHETIC_ANSWERS_PATH, 'utf8').trim().split('\n')
      const twiceLines = [
        ...allLines,
        ...allLines.map((line) => {
          const parsed = JSON.parse(line) as { key: string }
          return JSON.stringify({ ...parsed, key: parsed.key.replace(/#1$/, '#2') })
        }),
      ]
      const twiceFile = path.join(tmp, 'twice.jsonl')
      fs.writeFileSync(twiceFile, `${twiceLines.join('\n')}\n`)
      const rep2 = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [twiceFile],
        repeats: 2,
        out: tmp,
        silent: true,
      })
      expect(rep2.summary.overall.slots.planned).toBe(42)
      await expect(
        runEvalItems({
          dataset: SAMPLE_DATASET_PATH,
          answers: [SAMPLE_SYNTHETIC_ANSWERS_PATH],
          repeats: 1,
          resume: rep2.runId,
          out: tmp,
          silent: true,
        }),
      ).rejects.toThrow(/repeats mismatch/)

      // Re-importing a repeats=2 progress.jsonl without --repeats 2 must refuse unconsumed keys unless --allow-subset
      const rep2Progress = path.join(rep2.runDir, 'progress.jsonl')
      await expect(
        runEvalItems({
          dataset: SAMPLE_DATASET_PATH,
          answers: [rep2Progress],
          out: path.join(tmp, 'implicit-drop'),
          silent: true,
        }),
      ).rejects.toThrow(/21 answer key\(s\).*outside the current run plan/)

      const explicitAll = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [rep2Progress],
        repeats: 2,
        out: path.join(tmp, 'explicit-all'),
        silent: true,
      })
      expect(explicitAll.summary.overall.slots.planned).toBe(42)
      expect(explicitAll.summary.unconsumedAnswerKeys).toBeUndefined()

      const explicitSubset = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [rep2Progress],
        repeats: 1,
        allowSubset: true,
        out: path.join(tmp, 'explicit-subset'),
        silent: true,
      })
      expect(explicitSubset.summary.overall.slots.planned).toBe(21)
      expect(explicitSubset.summary.unconsumedAnswerKeys).toBe(21)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('replays offline via CLI, enforces single-instance lock, and tracks mock --live calls and offline re-replay', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-eval-cli-'))
    try {
      const cli = path.join(ROOT, 'tools/ai/eval-items.ts')
      const cleanEnv = { ...process.env }
      delete cleanEnv.QUALY_LLM_BAILIAN_API_KEY
      delete cleanEnv.QUALY_LLM_BAILIAN_BASE_URL
      delete cleanEnv.QUALY_LLM_OPENAI_API_KEY
      delete cleanEnv.QUALY_LLM_TOKENHUB_API_KEY

      const replayRoot = path.join(tmp, 'replay')
      const out = execFileSync(
        process.execPath,
        [
          cli,
          '--dataset',
          SAMPLE_DATASET_PATH,
          '--answers',
          SAMPLE_SYNTHETIC_ANSWERS_PATH,
          '--out',
          replayRoot,
        ],
        { cwd: ROOT, env: cleanEnv, encoding: 'utf8' },
      )
      expect(out).toContain(JUDGE_VERSION)
      const runId = fs.readdirSync(replayRoot).find((entry) => !entry.startsWith('.'))!
      const summary = JSON.parse(
        fs.readFileSync(path.join(replayRoot, runId, 'summary.json'), 'utf8'),
      ) as ReturnType<typeof summarizeEval>
      expect(summary.mode).toBe('replay')
      expect(summary.profile).toBeNull()
      expect(summary.origins).toEqual({ synthetic: 21, recorded: 0, live: 0 })
      expect(summary.cost).toEqual({ liveCalls: 0, knownMicros: 0, unknownLiveCalls: 0 })
      expect(summary.byCondition['excerpt']!.sharedCore.checkableFieldsPassedCaseRate).toEqual({
        numerator: 2,
        denominator: 7,
        rate: 2 / 7,
      })
      expect(summary.byCondition['batch-context']!.batchContextOnly.groupAccuracy).toEqual({
        numerator: 12,
        denominator: 12,
        rate: 1,
      })

      // Active lock refuses concurrent CLI run
      const lockPath = path.join(replayRoot, '.lock')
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
              replayRoot,
            ],
            { cwd: ROOT, env: cleanEnv, encoding: 'utf8', stdio: 'pipe' },
          ),
        ).toThrow(/still going/)
      } finally {
        fs.rmSync(lockPath, { force: true })
      }

      // Mock --live run tracks live cost & re-replaying its progress.jsonl counts as offline recorded (0 liveCalls)
      let mockCalls = 0
      const liveRun = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        live: true,
        profile: 'bailian/qwen4-max',
        conditions: ['excerpt'],
        repeats: 1,
        out: path.join(tmp, 'mock-live'),
        silent: true,
        askLive: async () => {
          mockCalls++
          return {
            answer: { items: [proposal({})] },
            error: null,
            latencyMs: 40,
            inputTokens: 1000,
            outputTokens: 500,
          }
        },
      })
      expect(mockCalls).toBe(sampleDataset.cases.length)
      expect(liveRun.summary.origins).toEqual({
        synthetic: 0,
        recorded: 0,
        live: sampleDataset.cases.length,
      })
      expect(liveRun.summary.cost.liveCalls).toBe(sampleDataset.cases.length)
      expect(liveRun.summary.cost.knownMicros).toBeGreaterThan(0)

      const replayedLive = await runEvalItems({
        dataset: SAMPLE_DATASET_PATH,
        answers: [path.join(liveRun.runDir, 'progress.jsonl')],
        conditions: ['excerpt'],
        out: path.join(tmp, 'replay-live'),
        silent: true,
      })
      expect(replayedLive.summary.origins).toEqual({
        synthetic: 0,
        recorded: sampleDataset.cases.length,
        live: 0,
      })
      expect(replayedLive.summary.cost).toEqual({
        liveCalls: 0,
        knownMicros: 0,
        unknownLiveCalls: 0,
      })
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('uses the same strict ModelItemProposals schema in live eval as production while keeping legacy replay compatible', () => {
    const evalSrc = fs.readFileSync(path.join(ROOT, 'tools/ai/eval-items.ts'), 'utf8')
    const prodSrc = fs.readFileSync(
      path.join(ROOT, 'packages/plugins/assessment/assist/src/server/service.ts'),
      'utf8',
    )
    const liveSchema = evalSrc.match(
      /generateObject\(\{[^}]*?schema:\s*(\w+)\s*,\s*objectName:\s*'item_proposals'/,
    )?.[1]
    const prodSchema = prodSrc.match(
      /generateForPurpose\(\{[^}]*?schema:\s*(\w+)\s*,\s*objectName:\s*'item_proposals'/,
    )?.[1]
    expect(liveSchema).toBe('ModelItemProposals')
    expect(prodSchema).toBe('ModelItemProposals')

    const { codec } = OpenAiStructuredOutput.toCodecOpenAI(ModelItemProposals)
    const decodeStrict = Schema.decodeUnknownSync(codec)
    const decodeLegacy = Schema.decodeUnknownSync(ItemProposals)
    const baseItem = proposal({})
    expect(() => decodeStrict({ items: [{ ...baseItem, verificationHints: null }] })).toThrow()
    expect(decodeStrict({ items: [{ ...baseItem, verificationHints: [] }] })).toBeTruthy()
    // Historical records without verificationHints still decode on offline replay
    expect(decodeLegacy({ items: [baseItem] })).toBeTruthy()

    // A fixed-score candidate with a blocking unresolved policy is prefillable in the editor,
    // NOT directly adoptable without resolving the policy
    const pending = judgeCaseCondition({
      evalCase: caseById('article-4-blood'),
      condition: 'excerpt',
      fullText: null,
      answer: {
        items: [
          proposal({
            verificationHints: ['核验献血证'],
            unresolved: [{ topic: '多次献血', detail: '能否累计计分？', blocking: true }],
          }),
        ],
      },
    })
    expect(pending.matched[0]!.proposal.prefillableInFixedEditor).toBe(true)
    expect(pending.matched[0]!.proposal.intrinsicBlockers).toEqual(['unresolved-blocking'])
    expect(pending.matched[0]!.proposal.expressibleByCurrentMapper).toBe(false)
  })
})
