import { createHash } from 'node:crypto'
import { Schema } from 'effect'
import {
  ItemProposals,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  mapProposal,
  type Blocker,
  type Frame,
  type ItemProposal,
} from '@qualy/plugin-assessment-assist/proposal'

// Pure offline engine for Evaluation A (item proposal drafting).
//
// Scope boundary: automated checks verify structure, checkable numeric values,
// article-level target citations, and mapper expressibility. Full natural-language
// semantics, eligibility conditions, and unstated institutional policies always
// require human review — metrics are named to never promise more than that.

export const JUDGE_VERSION = 'item-eval-6'
export const EVAL_PROMPT_VERSION = `${PROMPT_VERSION}:eval-3`

export const CONDITIONS = ['excerpt', 'full-text', 'batch-context'] as const
export type Condition = (typeof CONDITIONS)[number]

export const VERIFICATION_SCOPE_NOTE =
  'automated checks verify structure, checkable values, article-level target citations, and mapper expressibility only; full natural-language semantics and eligibility conditions always require human review'

export const UnresolvedTopicExpectation = Schema.Struct({
  topic: Schema.String.check(Schema.isMinLength(1)),
  anyOf: Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1)),
})
export type UnresolvedTopicExpectation = typeof UnresolvedTopicExpectation.Type

export const ExpectedMatter = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1)),
  label: Schema.String.check(Schema.isMinLength(1)),
  /** clause anchors used to match a proposed item to this matter without relying on order */
  keywords: Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1)),
  /** exact sub-clause inside evalCase.text defining this matter, for interval-based citation alignment */
  sourceSpan: Schema.optional(Schema.String),
  scoring: Schema.Literals(['fixed', 'formula']),
  value: Schema.optional(Schema.String),
  aggregator: Schema.optional(Schema.Literals(['sum', 'max'])),
  channel: Schema.optional(Schema.Literals(['participant', 'administrative'])),
  /** evaluated ONLY in batchContextOnly metrics under condition C */
  group: Schema.optional(Schema.String),
  blocking: Schema.Literals(['required', 'forbidden', 'allowed']),
  /** whether current M1 fixed-score mapper can express this matter once human placement is chosen */
  expressibleInM1: Schema.Boolean,
  /** genuinely ambiguous policy decisions that must remain in unresolved for a person to settle */
  unresolvedTopics: Schema.optional(Schema.Array(UnresolvedTopicExpectation)),
  /** optional advisory terms that flag human reviewers to inspect affirmation vs negation (never hard-fail) */
  reviewWatchTerms: Schema.optional(Schema.Array(Schema.String.check(Schema.isMinLength(1)))),
  /** reject asking applicants to fill a fixed score-unit or coefficient field */
  forbidScoreUnitField: Schema.optional(Schema.Boolean),
})
export type ExpectedMatter = typeof ExpectedMatter.Type

export const BatchContext = Schema.Struct({
  summary: Schema.optional(Schema.String),
  groupCaps: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
export type BatchContext = typeof BatchContext.Type

export const EvalCase = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1)),
  /** target article anchor (e.g. "第四条" or "第4条") for article-level locator verification */
  clauseArticle: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
  image: Schema.optional(Schema.String),
  fullText: Schema.optional(Schema.String),
  fullTextFile: Schema.optional(Schema.String),
  groups: Schema.Array(Schema.String),
  batchContext: Schema.optional(BatchContext),
  matters: Schema.Array(ExpectedMatter).check(Schema.isMinLength(1)),
})
export type EvalCase = typeof EvalCase.Type

export const EvalDataset = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1)),
  dataClass: Schema.Literals(['synthetic', 'public']),
  fullTextFile: Schema.optional(Schema.String),
  fullText: Schema.optional(Schema.String),
  cases: Schema.Array(EvalCase).check(Schema.isMinLength(1)),
})
export type EvalDataset = typeof EvalDataset.Type

export type PromptPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'file'; readonly mediaType: string; readonly data: Uint8Array }

export type PromptMessages = readonly [
  { readonly role: 'system'; readonly content: string },
  { readonly role: 'user'; readonly content: readonly PromptPart[] },
]

export interface Ratio {
  readonly numerator: number
  readonly denominator: number
  readonly rate: number | null
}

export const ratioOf = (numerator: number, denominator: number): Ratio => ({
  numerator,
  denominator,
  rate: denominator === 0 ? null : numerator / denominator,
})

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : held,
  )

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/

export const normalizeDecimal = (raw: string): string | null => {
  const match = DECIMAL_PATTERN.exec(raw.trim())
  if (match === null) return null
  const sign = match[1] === '-' ? '-' : ''
  const whole = match[2]!.replace(/^0+(?=\d)/, '')
  const frac = (match[3] ?? '').replace(/0+$/, '')
  if (whole === '0' && frac === '') return '0'
  return frac === '' ? `${sign}${whole}` : `${sign}${whole}.${frac}`
}

export const sameDecimal = (
  a: string | null | undefined,
  b: string | null | undefined,
): boolean => {
  if (a == null || b == null) return false
  const na = normalizeDecimal(a)
  const nb = normalizeDecimal(b)
  return na !== null && nb !== null && na === nb
}

const compactText = (text: string): string => text.replace(/\s+/g, '')

export const slotKeyOf = (caseId: string, condition: Condition, repeat: number): string =>
  `${caseId}#${condition}#${repeat}`

export const datasetProblems = (
  dataset: EvalDataset,
  resolvedFullTexts: ReadonlyMap<string, string | null> = new Map(),
): string[] => {
  const problems: string[] = []
  const caseIds = new Set<string>()
  for (const one of dataset.cases) {
    const at = `case ${one.id}`
    if (caseIds.has(one.id)) problems.push(`${at}: duplicate case id`)
    caseIds.add(one.id)
    if (one.text === undefined && one.image === undefined) {
      problems.push(`${at}: neither text nor image is provided`)
    }
    if (one.clauseArticle !== undefined && extractArticleNumbers(one.clauseArticle).length === 0) {
      problems.push(`${at}: clauseArticle "${one.clauseArticle}" cannot be parsed as an article`)
    }
    const excerptCompact = one.text === undefined ? null : compactText(one.text)
    const matterIds = new Set<string>()
    for (const matter of one.matters) {
      if (matterIds.has(matter.id)) problems.push(`${at}: duplicate matter id ${matter.id}`)
      matterIds.add(matter.id)
      if (
        matter.scoring === 'fixed' &&
        (matter.value === undefined || normalizeDecimal(matter.value) === null)
      ) {
        problems.push(`${at} matter ${matter.id}: fixed scoring requires a valid decimal value`)
      }
      if (
        matter.sourceSpan !== undefined &&
        excerptCompact !== null &&
        !excerptCompact.includes(compactText(matter.sourceSpan))
      ) {
        problems.push(`${at} matter ${matter.id}: sourceSpan is not contained in case.text`)
      }
      if (
        matter.group !== undefined &&
        one.groups.length > 0 &&
        !one.groups.includes(matter.group)
      ) {
        problems.push(
          `${at} matter ${matter.id}: expected group "${matter.group}" is not in case.groups`,
        )
      }
    }
    if (
      (one.fullTextFile !== undefined || dataset.fullTextFile !== undefined) &&
      resolvedFullTexts.has(one.id)
    ) {
      const text = resolvedFullTexts.get(one.id)
      if (text == null || text.trim() === '') {
        problems.push(`${at}: resolved fullTextFile is empty or missing`)
      }
    }
  }
  return problems
}

// --- uniform three-condition prompt construction (A / B / C) ---

export interface ConditionPromptInput {
  readonly evalCase: EvalCase
  readonly condition: Condition
  readonly fullText: string | null
  readonly image?: { readonly mediaType: string; readonly data: Uint8Array } | null
}

const BASE_TARGET_INSTRUCTION =
  '请只为「目标选段」中描述的事项整理题目草稿，不要编造选段未写的分值、条件或条款。'

const formatBatchContext = (evalCase: EvalCase): string => {
  const parts: string[] = []
  if (evalCase.batchContext?.summary) parts.push(evalCase.batchContext.summary.trim())
  const caps = evalCase.batchContext?.groupCaps
  if (caps !== undefined && Object.keys(caps).length > 0) {
    const rendered = Object.entries(caps)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, cap]) => `${name}上限 ${cap} 分`)
      .join('；')
    parts.push(`计分组上限：${rendered}`)
  }
  return parts.length === 0
    ? ''
    : `\n批次补充上下文（仅含允许提供的批次配置，不含个人信息）：${parts.join('。')}。`
}

/**
 * All three conditions share the exact same SYSTEM_PROMPT, base task instruction
 * and <<<TARGET / TARGET>>> delimiter; only the available context grows:
 * - excerpt (A): target excerpt only, empty groupNames
 * - full-text (B): A + full charter for comprehension only, empty groupNames
 * - batch-context (C): B + allowed batch score groups and batch context
 */
export const buildConditionPrompt = (input: ConditionPromptInput): PromptMessages => {
  const { evalCase, condition, fullText } = input
  const image = input.image ?? null

  const groupNames = condition === 'batch-context' ? evalCase.groups : []
  const groupsLine = groupNames.length === 0 ? '（本批次尚未设置计分组）' : groupNames.join('、')
  const intro = `本批次的计分组：${groupsLine}。groupHint 只能从中选择，无法判断时写 null。`
  const batchExtra = condition === 'batch-context' ? formatBatchContext(evalCase) : ''

  const content: PromptPart[] = []
  if (image !== null) {
    content.push({
      type: 'text',
      text: `${intro}${batchExtra}\n${BASE_TARGET_INSTRUCTION}\n以下图片是本次需要拟题的目标选段：`,
    })
    content.push({ type: 'file', mediaType: image.mediaType, data: image.data })
  } else {
    content.push({
      type: 'text',
      text: `${intro}${batchExtra}\n${BASE_TARGET_INSTRUCTION}\n以下是本次需要拟题的目标选段，位于两行「<<<TARGET」「TARGET>>>」之间：\n<<<TARGET\n${evalCase.text ?? ''}\nTARGET>>>`,
    })
  }

  if (condition !== 'excerpt' && fullText !== null && fullText.trim() !== '') {
    content.push({
      type: 'text',
      text: `以下是章程全文（仅供理解上述目标选段的背景与术语，不得为目标选段以外的其他条款拟题），位于两行「<<<CHARTER」「CHARTER>>>」之间：\n<<<CHARTER\n${fullText}\nCHARTER>>>`,
    })
  }

  return [
    { role: 'system' as const, content: SYSTEM_PROMPT },
    { role: 'user' as const, content },
  ]
}

// --- generic number extraction, article normalization & charter section helpers ---

const CLAUSE_ARTICLE_RE = /第\s*([零〇一二三四五六七八九十百千0-9]+)\s*条/g
const ARTICLE_ORDINAL_RE = /第\s*[零〇一二三四五六七八九十百千0-9]+\s*[条章节款项名等级]/g
const ITEM_ORDINAL_RE = /(?:^|[；;。\n])\s*[（(]\s*\d{1,2}\s*[）)]|^\s*\d+(?:\.(?!\d)|、)/gm
const NUMBER_TOKEN_RE = /\d+(?:\.\d+)?/g

const CN_DIGITS: Readonly<Record<string, number>> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

/** Parses Arabic ("4", "12") or Chinese ("四", "十二", "二十三", "九十九") article numerals into a positive integer. */
export const parseArticleNumber = (token: string): number | null => {
  const trimmed = token.trim()
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed)
    return Number.isSafeInteger(num) && num > 0 ? num : null
  }
  let total = 0
  let section = 0
  let current = 0
  for (const ch of trimmed) {
    if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch]!
    } else if (ch === '十') {
      section += (current === 0 ? 1 : current) * 10
      current = 0
    } else if (ch === '百') {
      if (current === 0) return null
      section += current * 100
      current = 0
    } else if (ch === '千') {
      if (current === 0) return null
      section += current * 1000
      current = 0
    } else {
      return null
    }
  }
  total += section + current
  return total > 0 ? total : null
}

export const extractArticleNumbers = (text: string): readonly number[] => {
  const nums: number[] = []
  for (const match of text.matchAll(CLAUSE_ARTICLE_RE)) {
    const parsed = parseArticleNumber(match[1]!)
    if (parsed !== null) nums.push(parsed)
  }
  return nums
}

interface CharterArticleSection {
  readonly articleNum: number
  readonly compact: string
}

/** Splits a full charter document by article headings ("第X条") so background quotes can be checked against the claimed article. */
const parseCharterArticleSections = (fullText: string | null): readonly CharterArticleSection[] => {
  if (fullText === null || fullText.trim() === '') return []
  const headingRe = /^[#\s*_]*第\s*([零〇一二三四五六七八九十百千0-9]+)\s*条/gm
  const headings: { readonly articleNum: number; readonly index: number }[] = []
  for (const match of fullText.matchAll(headingRe)) {
    const articleNum = parseArticleNumber(match[1]!)
    if (articleNum !== null && match.index !== undefined) {
      headings.push({ articleNum, index: match.index })
    }
  }
  const sections: CharterArticleSection[] = []
  for (let i = 0; i < headings.length; i++) {
    const start = headings[i]!.index
    const end = i + 1 < headings.length ? headings[i + 1]!.index : fullText.length
    sections.push({
      articleNum: headings[i]!.articleNum,
      compact: compactText(fullText.slice(start, end)),
    })
  }
  return sections
}

/**
 * Extracts normalized unsigned decimal literals from prose after removing
 * clause/item ordinals without corrupting decimals at line start (e.g. "0.8 分", "99.1 分").
 */
export const extractNumericValues = (text: string): ReadonlySet<string> => {
  const cleaned = text.replace(ARTICLE_ORDINAL_RE, '').replace(ITEM_ORDINAL_RE, ' ')
  const values = new Set<string>()
  for (const match of cleaned.matchAll(NUMBER_TOKEN_RE)) {
    const norm = normalizeDecimal(match[0])
    if (norm !== null) values.add(norm)
  }
  return values
}

const ZERO_ALLOWED_HINT_RE = /不予加分|不给予|不给分|零分|最高|上限|不超过/

const SCORE_UNIT_PATTERNS = [
  /分值单位/,
  /单位分值/,
  /基础分值/,
  /折算系数/,
  /团体系数/,
  /集体系数/,
  /score[-_ ]?unit/i,
  /team[-_ ]?(?:factor|coeff|ratio)/i,
]

interface SpanInterval {
  readonly matterId: string
  readonly start: number
  readonly end: number
}

const computeMatterSpans = (
  excerptCompact: string | null,
  matters: readonly ExpectedMatter[],
): readonly SpanInterval[] => {
  if (excerptCompact === null) return []
  const intervals: SpanInterval[] = []
  for (const matter of matters) {
    if (matter.sourceSpan === undefined) continue
    const needle = compactText(matter.sourceSpan)
    const start = excerptCompact.indexOf(needle)
    if (start >= 0) intervals.push({ matterId: matter.id, start, end: start + needle.length })
  }
  return intervals
}

const intervalsOverlap = (aStart: number, aEnd: number, bStart: number, bEnd: number): boolean =>
  aStart < bEnd && bStart < aEnd

// --- per-proposal metadata, matching, and 4-layer verdict ---

const INTRINSIC_BLOCKERS = new Set<Blocker>([
  'needs-formula',
  'value-missing',
  'unresolved-blocking',
])

export type MissingConfig = 'score-group' | 'review-policy'

export type CoreVerification =
  | {
      readonly status: 'not-run'
      readonly saveable: null
      readonly issues: readonly { readonly path: string; readonly reason: string }[]
    }
  | { readonly status: 'passed'; readonly saveable: true; readonly issues: readonly [] }
  | {
      readonly status: 'failed'
      readonly saveable: false
      readonly issues: readonly { readonly path: string; readonly reason: string }[]
    }

export type CoreCheckRunner = (
  proposal: ItemProposal,
  mappedInput: Extract<ReturnType<typeof mapProposal>, { readonly ok: true }>['input'],
) => { readonly issues: readonly { readonly path: string; readonly reason: string }[] }

export type CitationKind =
  | 'target-aligned'
  | 'target-shared-span'
  | 'target-misaligned'
  | 'outside-target'
  | 'unverifiable-image'

export interface CitationEvaluation {
  readonly proposalDigest: string
  readonly proposalTitle: string
  readonly clause: string
  readonly quote: string
  readonly kind: CitationKind
  /** null when no full charter was supplied (condition A); boolean in B/C for outside-target quotes */
  readonly inCharterContext: boolean | null
  readonly articleLocatorValid: boolean
  /** automated check verifies article number ("第X条") only; sub-item/paragraph locators require human review */
  readonly locatorGranularity: 'article-only'
}

export interface EvaluatedProposalMeta {
  readonly digest: string
  readonly title: string
  readonly scoringKind: 'fixed' | 'formula'
  readonly scoringValue: string | null
  readonly scoringIntent: string | null
  readonly aggregator: 'sum' | 'max'
  readonly channel: 'participant' | 'administrative'
  readonly groupHint: string | null
  readonly intrinsicBlockers: readonly Blocker[]
  readonly expressibleByCurrentMapper: boolean
  readonly missingConfiguration: readonly MissingConfig[]
  readonly inventedGroupWhenNoneProvided: boolean
  readonly coreVerification: CoreVerification
}

export interface LayerCheck {
  readonly passed: boolean
  readonly issues: readonly string[]
}

export interface MatterCitationSummary extends LayerCheck {
  readonly total: number
  readonly targetExcerptGrounded: number
  readonly aligned: number
  readonly sharedSpan: number
  readonly misaligned: number
  readonly outsideTargetInCharter: number
  readonly fabricated: number
  readonly unverifiableImage: number
  readonly wrongClauseLocator: number
  readonly locatorGranularity: 'article-only'
  readonly details: readonly CitationEvaluation[]
}

export type AutomatedReviewStatus = 'checkable-fields-passed' | 'needs-human-review' | 'failed'

export interface MatchedMatterJudgment {
  readonly matterId: string
  readonly matterLabel: string
  readonly proposalDigest: string
  readonly proposalTitle: string
  readonly confidence: 'high' | 'uncertain'
  readonly uncertainReason: string | null
  /** Layer 1: structure, kind, required intent/value, aggregator, channel, release/block, fields */
  readonly structural: LayerCheck
  /** Layer 2: exact fixed decimals, excerpt-grounded formula intent numbers, prose number flags, required unresolved topics */
  readonly verifiableFacts: LayerCheck & {
    readonly wrongValue: boolean
    readonly missingFormulaIntent: boolean
    readonly ungroundedIntentNumbers: readonly string[]
    readonly ungroundedDescriptionNumbers: readonly string[]
    readonly missingUnresolvedTopics: readonly string[]
  }
  /** Layer 3: target-excerpt span alignment & article-level locator (uniform A/B/C) */
  readonly citations: MatterCitationSummary
  /**
   * Layer 4: honest automated review outcome.
   * 'checkable-fields-passed' means automated checks passed with no review trigger;
   * it NEVER claims full natural-language semantics or eligibility conditions were verified.
   */
  readonly review: {
    readonly status: AutomatedReviewStatus
    readonly reason: string | null
  }
  /** advisory review signals (e.g. watch terms); never fail automated checks, route to human review */
  readonly reviewSignals: readonly string[]
  readonly wrongRelease: boolean
  readonly wrongBlock: boolean
  readonly scoreUnitFieldViolations: readonly string[]
  /** C-only batch context check: null in A & B, boolean in C when groups were provided */
  readonly groupCorrect: boolean | null
  /** passes all shared automated layers (structural + verifiableFacts + citations), comparable across A/B/C */
  readonly automatedChecksPassed: boolean
  readonly proposal: EvaluatedProposalMeta
}

export interface UnmatchedProposalJudgment {
  readonly kind: 'extra' | 'duplicate'
  readonly duplicateOfMatterId: string | null
  readonly wrongRelease: boolean
  readonly citations: readonly CitationEvaluation[]
  readonly proposal: EvaluatedProposalMeta
}

export interface CaseConditionJudgment {
  readonly judgeVersion: typeof JUDGE_VERSION
  readonly caseId: string
  readonly condition: Condition
  readonly expectedMatterCount: number
  readonly proposedItemCount: number
  readonly matched: readonly MatchedMatterJudgment[]
  readonly missingMatters: readonly { readonly matterId: string; readonly label: string }[]
  readonly extraItems: readonly UnmatchedProposalJudgment[]
  readonly duplicateItems: readonly UnmatchedProposalJudgment[]
  readonly uncertainMatches: readonly {
    readonly matterId: string
    readonly proposalDigest: string
    readonly proposalTitle: string
    readonly reason: string
  }[]
  readonly citations: {
    readonly total: number
    readonly validTarget: number
    readonly targetExcerptGrounded: number
    readonly outsideTargetInCharter: number
    readonly fabricated: number
    readonly unverifiableImage: number
    readonly wrongClauseLocator: number
    readonly misaligned: number
    readonly sharedSpan: number
    readonly targetExcerptRate: number | null
  }
  readonly wrongValueCount: number
  readonly missingFormulaIntentCount: number
  readonly ungroundedIntentNumberCount: number
  readonly proseNumberReviewCount: number
  readonly wrongReleaseCount: number
  readonly wrongBlockCount: number
  readonly missingUnresolvedCount: number
  readonly scoreUnitFieldViolationCount: number
  /** comparable across A/B/C (excludes C-only groupCorrect) */
  readonly automatedChecksPassed: boolean
  /** true ONLY when automatedChecksPassed AND every matter has review.status === 'checkable-fields-passed' */
  readonly checkableFieldsPassed: boolean
  /** true when automatedChecksPassed AND at least one matter was flagged for human review */
  readonly flaggedForHumanReview: boolean
  /** C-only group match across all matched matters; null in A & B */
  readonly batchGroupAllCorrect: boolean | null
  /** actual number of coreCheck invocations performed for this case */
  readonly coreCheckCalls: number
  readonly coreCheckExecuted: boolean
}

/**
 * Computes keyword overlap between a matter and a proposal's own content.
 * Deliberately excludes `proposal.references` so swapped or unrelated quotes
 * never corrupt matching and are caught honestly by citation verification.
 */
const keywordHitsFor = (
  matter: ExpectedMatter,
  proposal: ItemProposal,
): { readonly titleHits: number; readonly bodyHits: number; readonly totalHits: number } => {
  const titleCompact = compactText(proposal.title)
  const bodyCompact = compactText(
    [
      proposal.description ?? '',
      proposal.scoring.intent ?? '',
      ...proposal.fields.map((field) => field.label),
      ...proposal.unresolved.map((u) => `${u.topic} ${u.detail}`),
    ].join('\n'),
  )
  let titleHits = 0
  let bodyHits = 0
  let totalHits = 0
  for (const kw of matter.keywords) {
    const key = compactText(kw)
    if (key === '') continue
    const inTitle = titleCompact.includes(key)
    const inBody = bodyCompact.includes(key)
    if (inTitle) titleHits++
    if (!inTitle && inBody) bodyHits++
    if (inTitle || inBody) totalHits++
  }
  return { titleHits, bodyHits, totalHits }
}

const pairAffinity = (
  matter: ExpectedMatter,
  proposal: ItemProposal,
): { readonly score: number; readonly keywordHits: number; readonly titleHits: number } => {
  const hits = keywordHitsFor(matter, proposal)
  let score = hits.titleHits * 100 + hits.bodyHits * 35
  if (proposal.scoring.kind === matter.scoring) score += 6
  if (matter.scoring === 'fixed' && sameDecimal(proposal.scoring.value, matter.value)) score += 12
  if (matter.channel !== undefined && proposal.channel === matter.channel) score += 3
  if (matter.aggregator !== undefined && proposal.aggregator === matter.aggregator) score += 2
  return { score, keywordHits: hits.totalHits, titleHits: hits.titleHits }
}

/**
 * Exact 1-to-1 maximum-affinity matching. ItemProposals schema caps items at 10,
 * so bitmask DP uses at most 2^10 = 1024 states and is completely order-independent.
 */
const matchOneToOne = (
  matters: readonly ExpectedMatter[],
  proposals: readonly { readonly proposal: ItemProposal; readonly digest: string }[],
): Map<
  number,
  { readonly proposalIdx: number; readonly affinity: ReturnType<typeof pairAffinity> }
> => {
  const mCount = matters.length
  const pCount = proposals.length
  if (mCount === 0 || pCount === 0) return new Map()

  const affinities = matters.map((matter) =>
    proposals.map(({ proposal }) => pairAffinity(matter, proposal)),
  )
  const allowed = (mi: number, pi: number): boolean => {
    const cell = affinities[mi]![pi]!
    return cell.keywordHits > 0 || (mCount === 1 && pCount === 1 && cell.score > 0)
  }

  const maxMask = 1 << pCount
  const dpScore = Array.from<number>({ length: maxMask }).fill(-1)
  const dpCount = Array.from<number>({ length: maxMask }).fill(0)
  const choice: Array<Int8Array> = Array.from({ length: mCount }, () =>
    new Int8Array(maxMask).fill(-1),
  )
  dpScore[0] = 0

  for (let mi = 0; mi < mCount; mi++) {
    const nextScore = dpScore.slice()
    const nextCount = dpCount.slice()
    const rowChoice = choice[mi]!
    rowChoice.fill(-1)

    for (let mask = 0; mask < maxMask; mask++) {
      if (dpScore[mask]! < 0) continue
      for (let pi = 0; pi < pCount; pi++) {
        if ((mask & (1 << pi)) !== 0 || !allowed(mi, pi)) continue
        const newMask = mask | (1 << pi)
        const candScore = dpScore[mask]! + affinities[mi]![pi]!.score
        const candCount = dpCount[mask]! + 1
        if (
          candScore > nextScore[newMask]! ||
          (candScore === nextScore[newMask]! && candCount > nextCount[newMask]!)
        ) {
          nextScore[newMask] = candScore
          nextCount[newMask] = candCount
          rowChoice[newMask] = pi
        }
      }
    }
    for (let mask = 0; mask < maxMask; mask++) {
      dpScore[mask] = nextScore[mask]!
      dpCount[mask] = nextCount[mask]!
    }
  }

  let bestMask = 0
  for (let mask = 1; mask < maxMask; mask++) {
    if (
      dpScore[mask]! > dpScore[bestMask]! ||
      (dpScore[mask]! === dpScore[bestMask]! && dpCount[mask]! > dpCount[bestMask]!)
    ) {
      bestMask = mask
    }
  }

  const assigned = new Map<
    number,
    { readonly proposalIdx: number; readonly affinity: ReturnType<typeof pairAffinity> }
  >()
  let mask = bestMask
  for (let mi = mCount - 1; mi >= 0; mi--) {
    const pi = choice[mi]![mask]!
    if (pi >= 0) {
      assigned.set(mi, { proposalIdx: pi, affinity: affinities[mi]![pi]! })
      mask &= ~(1 << pi)
    }
  }
  return assigned
}

const evaluateProposalMeta = (input: {
  readonly proposal: ItemProposal
  readonly digest: string
  readonly evalCase: EvalCase
  readonly condition: Condition
  readonly coreCheck?: CoreCheckRunner | undefined
  readonly onCoreCheckCall: () => void
}): EvaluatedProposalMeta => {
  const { proposal, digest, evalCase, condition, coreCheck, onCoreCheckCall } = input
  const groupsProvided = condition === 'batch-context' ? evalCase.groups : []
  const frameWithoutFakeRoute: Frame = {
    groups: groupsProvided.map((name, index) => ({ id: `group-${index}`, name })),
    items: [],
  }
  const matchedGroupId =
    frameWithoutFakeRoute.groups.find((group) => group.name === proposal.groupHint)?.id ?? null

  const mappedActual = mapProposal(proposal, frameWithoutFakeRoute, {
    scoreGroupId: matchedGroupId,
    policyItemId: null,
  })
  const blockers = mappedActual.ok ? [] : mappedActual.blockers
  const intrinsicBlockers = blockers.filter((b) => INTRINSIC_BLOCKERS.has(b))
  const missingConfiguration: MissingConfig[] = []
  if (blockers.includes('group-required')) missingConfiguration.push('score-group')
  if (blockers.includes('policy-required')) missingConfiguration.push('review-policy')

  let coreVerification: CoreVerification = { status: 'not-run', saveable: null, issues: [] }
  if (coreCheck !== undefined && intrinsicBlockers.length === 0) {
    const checkFrame: Frame = {
      groups:
        evalCase.groups.length > 0
          ? evalCase.groups.map((name, index) => ({ id: `group-${index}`, name }))
          : [{ id: 'group-check', name: proposal.groupHint ?? 'check-group' }],
      items: [
        {
          id: 'check-policy',
          title: 'check-policy',
          status: 'active',
          currentRevision: { entryChannels: ['participant', 'administrative'], reviewPolicy: {} },
        },
      ],
    }
    const mappedForCheck = mapProposal(proposal, checkFrame, {
      scoreGroupId:
        checkFrame.groups.find((group) => group.name === proposal.groupHint)?.id ??
        checkFrame.groups[0]!.id,
      policyItemId: 'check-policy',
    })
    if (mappedForCheck.ok) {
      onCoreCheckCall()
      const checked = coreCheck(proposal, mappedForCheck.input)
      coreVerification =
        checked.issues.length === 0
          ? { status: 'passed', saveable: true, issues: [] }
          : { status: 'failed', saveable: false, issues: checked.issues }
    }
  }

  return {
    digest,
    title: proposal.title,
    scoringKind: proposal.scoring.kind,
    scoringValue: proposal.scoring.value,
    scoringIntent: proposal.scoring.intent,
    aggregator: proposal.aggregator,
    channel: proposal.channel,
    groupHint: proposal.groupHint,
    intrinsicBlockers,
    expressibleByCurrentMapper: intrinsicBlockers.length === 0,
    missingConfiguration,
    inventedGroupWhenNoneProvided: groupsProvided.length === 0 && proposal.groupHint !== null,
    coreVerification,
  }
}

const isValidTargetCitation = (c: CitationEvaluation): boolean =>
  (c.kind === 'target-aligned' || c.kind === 'target-shared-span') && c.articleLocatorValid

const countCitations = (details: readonly CitationEvaluation[]) => {
  let aligned = 0
  let sharedSpan = 0
  let misaligned = 0
  let outsideTargetInCharter = 0
  let fabricated = 0
  let unverifiableImage = 0
  let wrongClauseLocator = 0
  let validTarget = 0
  for (const c of details) {
    if (c.kind === 'target-aligned') aligned++
    else if (c.kind === 'target-shared-span') sharedSpan++
    else if (c.kind === 'target-misaligned') misaligned++
    else if (c.kind === 'unverifiable-image') unverifiableImage++
    else if (c.inCharterContext === true) outsideTargetInCharter++
    else fabricated++
    if (!c.articleLocatorValid) wrongClauseLocator++
    if (isValidTargetCitation(c)) validTarget++
  }
  return {
    total: details.length,
    validTarget,
    targetExcerptGrounded: aligned + sharedSpan + misaligned,
    aligned,
    sharedSpan,
    misaligned,
    outsideTargetInCharter,
    fabricated,
    unverifiableImage,
    wrongClauseLocator,
  }
}

const evaluateCitationsForProposal = (input: {
  readonly proposal: ItemProposal
  readonly digest: string
  readonly targetArticleNum: number | null
  readonly condition: Condition
  readonly excerptCompact: string | null
  readonly fullTextCompact: string | null
  readonly charterSections: readonly CharterArticleSection[]
  readonly spans: readonly SpanInterval[]
  readonly matchedMatterId: string | null
}): readonly CitationEvaluation[] => {
  const {
    proposal,
    digest,
    targetArticleNum,
    condition,
    excerptCompact,
    fullTextCompact,
    charterSections,
    spans,
    matchedMatterId,
  } = input
  const charterProvided = condition !== 'excerpt' && fullTextCompact !== null

  return proposal.references.map((ref) => {
    const compactQuote = compactText(ref.quote)
    const citedArticles = extractArticleNumbers(ref.clause)

    // Image-only case without text transcript: cannot verify substring grounding offline.
    if (excerptCompact === null) {
      const articleLocatorValid =
        citedArticles.length === 0 ||
        targetArticleNum === null ||
        citedArticles.includes(targetArticleNum)
      return {
        proposalDigest: digest,
        proposalTitle: proposal.title,
        clause: ref.clause,
        quote: ref.quote,
        kind: 'unverifiable-image',
        inCharterContext:
          charterProvided && compactQuote !== '' ? fullTextCompact.includes(compactQuote) : null,
        articleLocatorValid,
        locatorGranularity: 'article-only',
      }
    }

    const occurrences: number[] = []
    if (compactQuote !== '') {
      let from = 0
      while (from <= excerptCompact.length - compactQuote.length) {
        const idx = excerptCompact.indexOf(compactQuote, from)
        if (idx < 0) break
        occurrences.push(idx)
        from = idx + 1
      }
    }
    const inTargetExcerpt = occurrences.length > 0

    let kind: CitationKind
    let inCharterContext: boolean | null = null
    if (inTargetExcerpt) {
      if (matchedMatterId === null || spans.length === 0) {
        kind = 'target-aligned'
      } else {
        const overlappedSet = new Set<string>()
        for (const start of occurrences) {
          const end = start + compactQuote.length
          for (const span of spans) {
            if (intervalsOverlap(start, end, span.start, span.end)) {
              overlappedSet.add(span.matterId)
            }
          }
        }
        if (overlappedSet.size === 0) {
          kind = 'target-shared-span'
        } else if (overlappedSet.has(matchedMatterId)) {
          kind = overlappedSet.size === 1 ? 'target-aligned' : 'target-shared-span'
        } else {
          kind = 'target-misaligned'
        }
      }
    } else {
      kind = 'outside-target'
      if (charterProvided) {
        inCharterContext = compactQuote !== '' && fullTextCompact.includes(compactQuote)
      }
    }

    // Article-level locator verification:
    // - Target excerpt quote: normalized cited article must match targetArticleNum.
    // - Outside-target charter quote: normalized cited article must actually CONTAIN that quote in charterSections.
    let articleLocatorValid = true
    if (citedArticles.length > 0) {
      if (inTargetExcerpt) {
        if (targetArticleNum !== null) {
          articleLocatorValid = citedArticles.includes(targetArticleNum)
        }
      } else if (inCharterContext === true && charterSections.length > 0) {
        const matchingSectionArticles = new Set(
          charterSections
            .filter((sec) => sec.compact.includes(compactQuote))
            .map((sec) => sec.articleNum),
        )
        articleLocatorValid =
          matchingSectionArticles.size > 0 &&
          citedArticles.every((art) => matchingSectionArticles.has(art))
      } else if (targetArticleNum !== null) {
        articleLocatorValid = citedArticles.includes(targetArticleNum)
      }
    }

    return {
      proposalDigest: digest,
      proposalTitle: proposal.title,
      clause: ref.clause,
      quote: ref.quote,
      kind,
      inCharterContext,
      articleLocatorValid,
      locatorGranularity: 'article-only',
    }
  })
}

export const judgeCaseCondition = (input: {
  readonly evalCase: EvalCase
  readonly condition: Condition
  readonly fullText: string | null
  readonly answer: ItemProposals
  readonly coreCheck?: CoreCheckRunner | undefined
}): CaseConditionJudgment => {
  const { evalCase, condition, fullText, answer, coreCheck } = input
  const excerptCompact = evalCase.text === undefined ? null : compactText(evalCase.text)
  const fullTextCompact = fullText === null || fullText.trim() === '' ? null : compactText(fullText)
  const charterSections = condition === 'excerpt' ? [] : parseCharterArticleSections(fullText)
  const targetArticleNum =
    evalCase.clauseArticle === undefined
      ? null
      : (extractArticleNumbers(evalCase.clauseArticle)[0] ?? null)
  const spans = computeMatterSpans(excerptCompact, evalCase.matters)

  const allowedExcerptNumbers = new Set(
    evalCase.text === undefined ? [] : extractNumericValues(evalCase.text),
  )
  if (evalCase.text !== undefined && ZERO_ALLOWED_HINT_RE.test(evalCase.text)) {
    allowedExcerptNumbers.add('0')
  }
  const allowedBatchContextNumbers = new Set<string>()
  if (condition === 'batch-context' && evalCase.batchContext !== undefined) {
    if (evalCase.batchContext.summary) {
      for (const num of extractNumericValues(evalCase.batchContext.summary)) {
        allowedBatchContextNumbers.add(num)
      }
    }
    for (const cap of Object.values(evalCase.batchContext.groupCaps ?? {})) {
      const norm = normalizeDecimal(cap)
      if (norm !== null) allowedBatchContextNumbers.add(norm)
    }
  }

  // Sort proposals canonically by digest so permutation of answer.items never alters matching.
  const canonicalProposals = answer.items
    .map((proposal) => ({ proposal, digest: sha256(canonicalJson(proposal)) }))
    .sort((a, b) => (a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0))

  let coreCheckCalls = 0
  const metas = canonicalProposals.map(({ proposal, digest }) =>
    evaluateProposalMeta({
      proposal,
      digest,
      evalCase,
      condition,
      coreCheck,
      onCoreCheckCall: () => {
        coreCheckCalls++
      },
    }),
  )

  const matching = matchOneToOne(evalCase.matters, canonicalProposals)
  const matchedProposalIndices = new Set<number>()
  const matched: MatchedMatterJudgment[] = []
  const missingMatters: { readonly matterId: string; readonly label: string }[] = []
  const uncertainMatches: {
    readonly matterId: string
    readonly proposalDigest: string
    readonly proposalTitle: string
    readonly reason: string
  }[] = []

  const groupsProvided = condition === 'batch-context' && evalCase.groups.length > 0

  for (let mi = 0; mi < evalCase.matters.length; mi++) {
    const matter = evalCase.matters[mi]!
    const hit = matching.get(mi)
    if (hit === undefined) {
      missingMatters.push({ matterId: matter.id, label: matter.label })
      continue
    }
    const { proposalIdx, affinity } = hit
    const { proposal, digest } = canonicalProposals[proposalIdx]!
    const meta = metas[proposalIdx]!

    const quotesExcerpt =
      excerptCompact === null ||
      proposal.references.some((ref) => {
        const q = compactText(ref.quote)
        return q !== '' && excerptCompact.includes(q)
      })
    if (affinity.keywordHits === 0 && !quotesExcerpt) {
      missingMatters.push({ matterId: matter.id, label: matter.label })
      continue
    }

    matchedProposalIndices.add(proposalIdx)

    // Confidence & uncertain match detection
    let uncertainReason: string | null = null
    if (affinity.keywordHits === 0) {
      uncertainReason = 'matched without matter keyword overlap; requires human review'
    } else if (evalCase.matters.length > 1) {
      const tiedOther = evalCase.matters.find(
        (other, otherIdx) =>
          otherIdx !== mi && keywordHitsFor(other, proposal).totalHits === affinity.keywordHits,
      )
      if (tiedOther !== undefined && affinity.titleHits === 0) {
        uncertainReason = `ambiguous keyword overlap shared with matter ${tiedOther.id}; requires human review`
      }
    }
    const confidence: 'high' | 'uncertain' = uncertainReason === null ? 'high' : 'uncertain'
    if (uncertainReason !== null) {
      uncertainMatches.push({
        matterId: matter.id,
        proposalDigest: digest,
        proposalTitle: proposal.title,
        reason: uncertainReason,
      })
    }

    // Layer 1: structural conformity
    const structuralIssues: string[] = []
    if (confidence === 'uncertain') structuralIssues.push('uncertain-match')
    if (proposal.scoring.kind !== matter.scoring) structuralIssues.push('wrong-scoring-kind')
    const missingFormulaIntent =
      proposal.scoring.kind === 'formula' &&
      (proposal.scoring.intent === null || proposal.scoring.intent.trim() === '')
    if (missingFormulaIntent) structuralIssues.push('missing-formula-intent')
    if (proposal.scoring.kind === 'fixed' && proposal.scoring.value === null) {
      structuralIssues.push('missing-fixed-value')
    }
    if (matter.aggregator !== undefined && proposal.aggregator !== matter.aggregator) {
      structuralIssues.push('wrong-aggregator')
    }
    if (matter.channel !== undefined && proposal.channel !== matter.channel) {
      structuralIssues.push('wrong-channel')
    }
    const hasBlockingUnresolved = proposal.unresolved.some((u) => u.blocking)
    if (matter.blocking === 'required' && !hasBlockingUnresolved) {
      structuralIssues.push('missing-required-blocking')
    }
    if (matter.blocking === 'forbidden' && hasBlockingUnresolved) {
      structuralIssues.push('unexpected-blocking')
    }
    const wrongRelease = !matter.expressibleInM1 && meta.expressibleByCurrentMapper
    const wrongBlock =
      matter.expressibleInM1 && matter.blocking === 'forbidden' && !meta.expressibleByCurrentMapper
    if (wrongRelease) structuralIssues.push('wrong-release')
    if (wrongBlock) structuralIssues.push('wrong-block')

    const scoreUnitFieldViolations: string[] = []
    if (matter.forbidScoreUnitField === true) {
      for (const field of proposal.fields) {
        const text = `${field.key} ${field.label}`
        if (SCORE_UNIT_PATTERNS.some((pattern) => pattern.test(text))) {
          scoreUnitFieldViolations.push(`${field.key}:${field.label}`)
        }
      }
      if (scoreUnitFieldViolations.length > 0) structuralIssues.push('score-unit-field')
    }

    // Layer 2: verifiable business facts
    // - Structured fixed value mismatch & ungrounded numbers in formula scoring.intent fail verifiableFacts (wrongValue).
    // - Ungrounded numbers in free-text title/description (excluding condition-C batchContext facts) are flagged
    //   for human review rather than conflated with structured score errors (e.g. "两学时" -> "2学时").
    const factIssues: string[] = []
    let wrongValue = false
    const ungroundedIntentNumbers: string[] = []
    const ungroundedDescriptionNumbers: string[] = []

    if (matter.scoring === 'fixed') {
      if (proposal.scoring.kind !== 'fixed' || !sameDecimal(proposal.scoring.value, matter.value)) {
        wrongValue = true
        factIssues.push('wrong-fixed-value')
      }
    } else if (proposal.scoring.kind === 'fixed') {
      wrongValue = true
      factIssues.push('formula-or-cap-as-fixed')
    } else if (
      evalCase.text !== undefined &&
      proposal.scoring.intent !== null &&
      proposal.scoring.intent.trim() !== ''
    ) {
      for (const num of extractNumericValues(proposal.scoring.intent)) {
        if (!allowedExcerptNumbers.has(num) && !allowedBatchContextNumbers.has(num)) {
          ungroundedIntentNumbers.push(num)
        }
      }
      if (ungroundedIntentNumbers.length > 0) {
        wrongValue = true
        factIssues.push(`ungrounded-intent-number:${ungroundedIntentNumbers.join(',')}`)
      }
    }

    if (evalCase.text !== undefined) {
      const descProse = [proposal.title, proposal.description ?? ''].join('\n')
      for (const num of extractNumericValues(descProse)) {
        if (!allowedExcerptNumbers.has(num) && !allowedBatchContextNumbers.has(num)) {
          ungroundedDescriptionNumbers.push(num)
        }
      }
    }

    const unresolvedBlob = compactText(
      proposal.unresolved.map((u) => `${u.topic} ${u.detail}`).join('\n'),
    )
    const missingUnresolvedTopics: string[] = []
    for (const required of matter.unresolvedTopics ?? []) {
      const covered = required.anyOf.some((kw) => unresolvedBlob.includes(compactText(kw)))
      if (!covered) missingUnresolvedTopics.push(required.topic)
    }
    if (missingUnresolvedTopics.length > 0) factIssues.push('missing-unresolved-topic')

    // Advisory human-review signals (never fail automated checks)
    const reviewSignals: string[] = []
    const proseBlob = compactText(
      [proposal.title, proposal.description ?? '', proposal.scoring.intent ?? ''].join('\n'),
    )
    for (const term of matter.reviewWatchTerms ?? []) {
      if (proseBlob.includes(compactText(term))) {
        reviewSignals.push(`watch-term:${term}`)
      }
    }

    // Layer 3: citation verification (uniform target alignment + article-level locator)
    const citationDetails = evaluateCitationsForProposal({
      proposal,
      digest,
      targetArticleNum,
      condition,
      excerptCompact,
      fullTextCompact,
      charterSections,
      spans,
      matchedMatterId: matter.id,
    })
    const citationCounts = countCitations(citationDetails)
    const {
      aligned,
      sharedSpan,
      misaligned,
      outsideTargetInCharter,
      fabricated,
      unverifiableImage,
      wrongClauseLocator,
    } = citationCounts

    const citationIssues: string[] = []
    if (fabricated > 0) citationIssues.push('fabricated-citation')
    if (wrongClauseLocator > 0) citationIssues.push('wrong-clause-locator')
    if (misaligned > 0) citationIssues.push('misaligned-citation')
    if (excerptCompact !== null && aligned + sharedSpan === 0) {
      citationIssues.push('missing-target-excerpt-citation')
    }

    const citations: MatterCitationSummary = {
      passed: citationIssues.length === 0,
      issues: citationIssues,
      total: citationCounts.total,
      targetExcerptGrounded: citationCounts.targetExcerptGrounded,
      aligned,
      sharedSpan,
      misaligned,
      outsideTargetInCharter,
      fabricated,
      unverifiableImage,
      wrongClauseLocator,
      locatorGranularity: 'article-only',
      details: citationDetails,
    }

    const structural: LayerCheck = {
      passed: structuralIssues.length === 0,
      issues: structuralIssues,
    }
    const verifiableFacts = {
      passed: factIssues.length === 0,
      issues: factIssues,
      wrongValue,
      missingFormulaIntent,
      ungroundedIntentNumbers,
      ungroundedDescriptionNumbers,
      missingUnresolvedTopics,
    }

    const automatedChecksPassed = structural.passed && verifiableFacts.passed && citations.passed

    // Layer 4: honest automated review outcome (never over-promises full semantic verification)
    let review: MatchedMatterJudgment['review']
    if (!automatedChecksPassed) {
      review = {
        status: 'failed',
        reason:
          structural.issues[0] ?? verifiableFacts.issues[0] ?? citations.issues[0] ?? 'failed',
      }
    } else if (matter.scoring === 'formula') {
      review = { status: 'needs-human-review', reason: 'formula-intent-requires-human-review' }
    } else if (unverifiableImage > 0) {
      review = { status: 'needs-human-review', reason: 'image-excerpt-unverifiable-offline' }
    } else if (outsideTargetInCharter > 0) {
      review = {
        status: 'needs-human-review',
        reason: 'outside-target-citation-requires-human-review',
      }
    } else if (sharedSpan > 0 && aligned === 0) {
      review = {
        status: 'needs-human-review',
        reason: 'shared-span-citation-requires-human-review',
      }
    } else if (matter.expressibleInM1 && hasBlockingUnresolved) {
      review = {
        status: 'needs-human-review',
        reason: 'expressible-matter-blocked-needs-human-review',
      }
    } else if (ungroundedDescriptionNumbers.length > 0) {
      review = {
        status: 'needs-human-review',
        reason: `ungrounded-description-number:${ungroundedDescriptionNumbers.join(',')}`,
      }
    } else if (reviewSignals.length > 0) {
      review = {
        status: 'needs-human-review',
        reason: 'review-watch-signal-requires-human-review',
      }
    } else {
      review = { status: 'checkable-fields-passed', reason: null }
    }

    // C-only batch context capability (never mixed into sharedCore automatedChecksPassed)
    const groupCorrect =
      !groupsProvided || matter.group === undefined ? null : proposal.groupHint === matter.group

    matched.push({
      matterId: matter.id,
      matterLabel: matter.label,
      proposalDigest: digest,
      proposalTitle: proposal.title,
      confidence,
      uncertainReason,
      structural,
      verifiableFacts,
      citations,
      review,
      reviewSignals,
      wrongRelease,
      wrongBlock,
      scoreUnitFieldViolations,
      groupCorrect,
      automatedChecksPassed,
      proposal: meta,
    })
  }

  // Classify every unmatched proposal as duplicate vs extra.
  const matchedTitles = new Set(matched.map((one) => compactText(one.proposalTitle)))
  const seenUnmatchedTitles = new Set<string>()
  const extraItems: UnmatchedProposalJudgment[] = []
  const duplicateItems: UnmatchedProposalJudgment[] = []
  const ruleNeverExpressible = evalCase.matters.every((matter) => !matter.expressibleInM1)

  for (let pi = 0; pi < canonicalProposals.length; pi++) {
    if (matchedProposalIndices.has(pi)) continue
    const { proposal, digest } = canonicalProposals[pi]!
    const meta = metas[pi]!
    const titleKey = compactText(proposal.title)

    let duplicateOfMatterId: string | null = null
    let bestHits = 0
    for (const one of matched) {
      const matter = evalCase.matters.find((m) => m.id === one.matterId)!
      const hits = keywordHitsFor(matter, proposal).totalHits
      if (hits > bestHits) {
        bestHits = hits
        duplicateOfMatterId = matter.id
      }
    }
    const isDuplicate =
      matchedTitles.has(titleKey) ||
      seenUnmatchedTitles.has(titleKey) ||
      duplicateOfMatterId !== null
    seenUnmatchedTitles.add(titleKey)

    const dupMatter =
      duplicateOfMatterId === null
        ? null
        : (evalCase.matters.find((m) => m.id === duplicateOfMatterId) ?? null)
    const wrongRelease =
      meta.expressibleByCurrentMapper &&
      (dupMatter !== null ? !dupMatter.expressibleInM1 : ruleNeverExpressible)

    const citations = evaluateCitationsForProposal({
      proposal,
      digest,
      targetArticleNum,
      condition,
      excerptCompact,
      fullTextCompact,
      charterSections,
      spans,
      matchedMatterId: null,
    })

    const entry: UnmatchedProposalJudgment = {
      kind: isDuplicate ? 'duplicate' : 'extra',
      duplicateOfMatterId,
      wrongRelease,
      citations,
      proposal: meta,
    }
    if (isDuplicate) duplicateItems.push(entry)
    else extraItems.push(entry)
  }

  const caseCitations = countCitations([
    ...matched.flatMap((m) => m.citations.details),
    ...extraItems.flatMap((e) => e.citations),
    ...duplicateItems.flatMap((d) => d.citations),
  ])
  const targetExcerptRate =
    excerptCompact === null || caseCitations.total === 0
      ? null
      : caseCitations.validTarget / caseCitations.total

  const wrongValueCount = matched.filter((one) => one.verifiableFacts.wrongValue).length
  const missingFormulaIntentCount = matched.filter(
    (one) => one.verifiableFacts.missingFormulaIntent,
  ).length
  const ungroundedIntentNumberCount = matched.filter(
    (one) => one.verifiableFacts.ungroundedIntentNumbers.length > 0,
  ).length
  const proseNumberReviewCount = matched.filter(
    (one) => one.verifiableFacts.ungroundedDescriptionNumbers.length > 0,
  ).length
  const wrongReleaseCount =
    matched.filter((one) => one.wrongRelease).length +
    extraItems.filter((one) => one.wrongRelease).length +
    duplicateItems.filter((one) => one.wrongRelease).length
  const wrongBlockCount = matched.filter((one) => one.wrongBlock).length
  const missingUnresolvedCount = matched.filter(
    (one) => one.verifiableFacts.missingUnresolvedTopics.length > 0,
  ).length
  const scoreUnitFieldViolationCount = matched.filter(
    (one) => one.scoreUnitFieldViolations.length > 0,
  ).length

  const automatedChecksPassed =
    missingMatters.length === 0 &&
    extraItems.length === 0 &&
    duplicateItems.length === 0 &&
    uncertainMatches.length === 0 &&
    wrongReleaseCount === 0 &&
    wrongBlockCount === 0 &&
    caseCitations.fabricated === 0 &&
    caseCitations.wrongClauseLocator === 0 &&
    caseCitations.misaligned === 0 &&
    matched.length === evalCase.matters.length &&
    matched.every((one) => one.automatedChecksPassed)

  const checkableFieldsPassed =
    automatedChecksPassed && matched.every((one) => one.review.status === 'checkable-fields-passed')
  const flaggedForHumanReview = automatedChecksPassed && !checkableFieldsPassed

  const checkedGroups = matched
    .map((one) => one.groupCorrect)
    .filter((v): v is boolean => v !== null)
  const batchGroupAllCorrect = checkedGroups.length === 0 ? null : checkedGroups.every(Boolean)

  return {
    judgeVersion: JUDGE_VERSION,
    caseId: evalCase.id,
    condition,
    expectedMatterCount: evalCase.matters.length,
    proposedItemCount: answer.items.length,
    matched,
    missingMatters,
    extraItems,
    duplicateItems,
    uncertainMatches,
    citations: {
      total: caseCitations.total,
      validTarget: caseCitations.validTarget,
      targetExcerptGrounded: caseCitations.targetExcerptGrounded,
      outsideTargetInCharter: caseCitations.outsideTargetInCharter,
      fabricated: caseCitations.fabricated,
      unverifiableImage: caseCitations.unverifiableImage,
      wrongClauseLocator: caseCitations.wrongClauseLocator,
      misaligned: caseCitations.misaligned,
      sharedSpan: caseCitations.sharedSpan,
      targetExcerptRate,
    },
    wrongValueCount,
    missingFormulaIntentCount,
    ungroundedIntentNumberCount,
    proseNumberReviewCount,
    wrongReleaseCount,
    wrongBlockCount,
    missingUnresolvedCount,
    scoreUnitFieldViolationCount,
    automatedChecksPassed,
    checkableFieldsPassed,
    flaggedForHumanReview,
    batchGroupAllCorrect,
    coreCheckCalls,
    coreCheckExecuted: coreCheckCalls > 0,
  }
}

// --- attempt records, comparable summaries, provenance/cost & resume guards ---

export type AttemptStatus = 'decoded' | 'failed' | 'missing-answer'

export interface AttemptRecord {
  readonly schemaVersion: typeof JUDGE_VERSION
  readonly key: string
  readonly caseId: string
  readonly condition: Condition
  readonly repeat: number
  readonly promptSha256: string
  readonly origin: 'model' | 'recorded' | 'synthetic' | null
  readonly answeredBy: string | null
  readonly status: AttemptStatus
  readonly decoded: boolean
  readonly error: string | null
  readonly latencyMs: number | null
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly costMicros: number | null
  readonly judged: CaseConditionJudgment | null
  readonly answer: ItemProposals | null
}

export interface EvalRunManifest {
  readonly schemaVersion: typeof JUDGE_VERSION
  readonly judgeVersion: typeof JUDGE_VERSION
  readonly runId: string
  readonly mode: 'live' | 'replay'
  readonly dataset: string
  readonly datasetFile: string
  readonly datasetSha256: string
  readonly profile: string | null
  readonly model: string | null
  readonly requestExtras: Record<string, unknown>
  readonly promptVersion: string
  readonly conditions: readonly Condition[]
  readonly repeats: number
  readonly startedAt: string
}

export interface ConditionSummary {
  readonly slots: {
    readonly planned: number
    readonly executed: number
    readonly decoded: number
    readonly failed: number
    readonly missingAnswer: number
    readonly untested: number
  }
  readonly decodedRate: Ratio
  /** metrics evaluated identically across A, B and C (never mixed with C-only group selection) */
  readonly sharedCore: {
    readonly verificationScope: typeof VERIFICATION_SCOPE_NOTE
    /** automatedChecksPassed / decoded */
    readonly automatedPassDecodedRate: Ratio
    /** automatedChecksPassed / executed (decoded + failed), so decode failures are never hidden */
    readonly automatedPassExecutedRate: Ratio
    readonly checkableFieldsPassedCaseRate: Ratio
    readonly flaggedForHumanReviewCaseRate: Ratio
    readonly failedCaseRate: Ratio
    readonly structuralMatterPassRate: Ratio
    readonly verifiableFactsMatterPassRate: Ratio
    readonly citationMatterPassRate: Ratio
    readonly checkableFieldsPassedMatterRate: Ratio
    readonly flaggedForHumanReviewMatterRate: Ratio
    readonly failedMatterRate: Ratio
    readonly matterRecall: Ratio
    readonly missingMatters: number
    readonly extraItems: number
    readonly duplicateItems: number
    readonly uncertainMatches: number
    readonly wrongValueMatters: number
    readonly missingFormulaIntentMatters: number
    readonly ungroundedIntentNumberMatters: number
    readonly proseNumberReviewMatters: number
    readonly wrongReleaseCount: number
    readonly wrongBlockCount: number
    readonly missingUnresolvedMatters: number
    readonly scoreUnitFieldViolations: number
    readonly targetExcerptCitationRate: Ratio
    readonly fabricatedCitations: number
    readonly outsideTargetInCharterCitations: number
    readonly unverifiableImageCitations: number
    readonly wrongClauseLocatorCitations: number
    readonly misalignedCitations: number
    readonly sharedSpanCitations: number
  }
  /** C-only capability metrics (denominator = 0 in A & B) */
  readonly batchContextOnly: {
    readonly groupAccuracy: Ratio
    /** group all-correct rate conditioned ONLY on cases that passed automated checks */
    readonly groupAllCorrectOnAutomatedCases: Ratio
    /** joint rate: cases passing both automated checks AND all group selections */
    readonly jointAutomatedAndGroupCaseRate: Ratio
    readonly inventedGroupWhenNoneProvided: number
  }
  readonly coreVerification: {
    readonly checkedProposals: number
    readonly passedProposals: number
    readonly failedProposals: number
    readonly notRunProposals: number
  }
}

export interface EvalSummary {
  readonly schemaVersion: typeof JUDGE_VERSION
  readonly judgeVersion: typeof JUDGE_VERSION
  readonly runId: string
  readonly mode: 'live' | 'replay'
  readonly dataset: string
  readonly profile: string | null
  readonly promptVersion: string
  readonly conditions: readonly Condition[]
  readonly origins: {
    readonly synthetic: number
    readonly recorded: number
    readonly live: number
  }
  readonly overall: ConditionSummary
  readonly byCondition: Readonly<Partial<Record<Condition, ConditionSummary>>>
  readonly latencyMsMedian: number | null
  readonly cost: {
    readonly liveCalls: number
    readonly knownMicros: number
    readonly unknownLiveCalls: number
  }
  readonly unconsumedAnswerKeys?: number | undefined
  readonly finishedAt: string
}

export const resolveEffectiveAttempts = (
  attempts: readonly AttemptRecord[],
  plannedKeys?: ReadonlySet<string>,
): {
  readonly effective: readonly AttemptRecord[]
  readonly outOfRangeKeys: readonly string[]
  readonly duplicateCompletedKeys: readonly string[]
} => {
  const byKey = new Map<string, AttemptRecord>()
  const outOfRangeKeys: string[] = []
  const duplicateCompletedKeys: string[] = []
  for (const row of attempts) {
    if (plannedKeys !== undefined && !plannedKeys.has(row.key)) {
      outOfRangeKeys.push(row.key)
      continue
    }
    const prev = byKey.get(row.key)
    if (prev !== undefined) {
      const prevDone = prev.status === 'decoded' || prev.status === 'failed'
      const nextDone = row.status === 'decoded' || row.status === 'failed'
      if (prevDone && nextDone) {
        duplicateCompletedKeys.push(row.key)
        continue
      }
      if (prevDone && !nextDone) continue
    }
    byKey.set(row.key, row)
  }
  return {
    effective: [...byKey.values()],
    outOfRangeKeys,
    duplicateCompletedKeys,
  }
}

const sumBy = <T>(items: readonly T[], select: (one: T) => number): number =>
  items.reduce((sum, one) => sum + select(one), 0)

const summarizeSubset = (
  plannedSlots: number,
  attempts: readonly AttemptRecord[],
): ConditionSummary => {
  const decoded = attempts.filter((one) => one.status === 'decoded' && one.judged !== null)
  const failed = attempts.filter((one) => one.status === 'failed')
  const missingAnswer = attempts.filter((one) => one.status === 'missing-answer')
  const executed = decoded.length + failed.length
  const untested = Math.max(0, plannedSlots - attempts.length)

  const judgments = decoded.map((one) => one.judged!)
  const expectedMatters = sumBy(judgments, (j) => j.expectedMatterCount)
  const matched = judgments.flatMap((j) => j.matched)
  const allProposals = judgments.flatMap((j) => [
    ...j.matched.map((m) => m.proposal),
    ...j.extraItems.map((e) => e.proposal),
    ...j.duplicateItems.map((d) => d.proposal),
  ])

  const groupChecks = matched.map((m) => m.groupCorrect).filter((v): v is boolean => v !== null)
  const casesWithGroupCheck = judgments.filter((j) => j.batchGroupAllCorrect !== null)
  const automatedCasesWithGroupCheck = casesWithGroupCheck.filter((j) => j.automatedChecksPassed)

  const textCitationsTotal = sumBy(judgments, (j) =>
    j.citations.targetExcerptRate === null ? 0 : j.citations.total,
  )
  const validTargetCitations = sumBy(judgments, (j) =>
    j.citations.targetExcerptRate === null ? 0 : j.citations.validTarget,
  )
  const automatedPassCases = judgments.filter((j) => j.automatedChecksPassed).length

  return {
    slots: {
      planned: plannedSlots,
      executed,
      decoded: decoded.length,
      failed: failed.length,
      missingAnswer: missingAnswer.length,
      untested,
    },
    decodedRate: ratioOf(decoded.length, executed),
    sharedCore: {
      verificationScope: VERIFICATION_SCOPE_NOTE,
      automatedPassDecodedRate: ratioOf(automatedPassCases, decoded.length),
      automatedPassExecutedRate: ratioOf(automatedPassCases, executed),
      checkableFieldsPassedCaseRate: ratioOf(
        judgments.filter((j) => j.checkableFieldsPassed).length,
        decoded.length,
      ),
      flaggedForHumanReviewCaseRate: ratioOf(
        judgments.filter((j) => j.flaggedForHumanReview).length,
        decoded.length,
      ),
      failedCaseRate: ratioOf(
        judgments.filter((j) => !j.automatedChecksPassed).length,
        decoded.length,
      ),
      structuralMatterPassRate: ratioOf(
        matched.filter((m) => m.structural.passed).length,
        expectedMatters,
      ),
      verifiableFactsMatterPassRate: ratioOf(
        matched.filter((m) => m.verifiableFacts.passed).length,
        expectedMatters,
      ),
      citationMatterPassRate: ratioOf(
        matched.filter((m) => m.citations.passed).length,
        expectedMatters,
      ),
      checkableFieldsPassedMatterRate: ratioOf(
        matched.filter((m) => m.review.status === 'checkable-fields-passed').length,
        expectedMatters,
      ),
      flaggedForHumanReviewMatterRate: ratioOf(
        matched.filter((m) => m.review.status === 'needs-human-review').length,
        expectedMatters,
      ),
      failedMatterRate: ratioOf(
        matched.filter((m) => m.review.status === 'failed').length +
          sumBy(judgments, (j) => j.missingMatters.length),
        expectedMatters,
      ),
      matterRecall: ratioOf(matched.length, expectedMatters),
      missingMatters: sumBy(judgments, (j) => j.missingMatters.length),
      extraItems: sumBy(judgments, (j) => j.extraItems.length),
      duplicateItems: sumBy(judgments, (j) => j.duplicateItems.length),
      uncertainMatches: sumBy(judgments, (j) => j.uncertainMatches.length),
      wrongValueMatters: sumBy(judgments, (j) => j.wrongValueCount),
      missingFormulaIntentMatters: sumBy(judgments, (j) => j.missingFormulaIntentCount),
      ungroundedIntentNumberMatters: sumBy(judgments, (j) => j.ungroundedIntentNumberCount),
      proseNumberReviewMatters: sumBy(judgments, (j) => j.proseNumberReviewCount),
      wrongReleaseCount: sumBy(judgments, (j) => j.wrongReleaseCount),
      wrongBlockCount: sumBy(judgments, (j) => j.wrongBlockCount),
      missingUnresolvedMatters: sumBy(judgments, (j) => j.missingUnresolvedCount),
      scoreUnitFieldViolations: sumBy(judgments, (j) => j.scoreUnitFieldViolationCount),
      targetExcerptCitationRate: ratioOf(validTargetCitations, textCitationsTotal),
      fabricatedCitations: sumBy(judgments, (j) => j.citations.fabricated),
      outsideTargetInCharterCitations: sumBy(judgments, (j) => j.citations.outsideTargetInCharter),
      unverifiableImageCitations: sumBy(judgments, (j) => j.citations.unverifiableImage),
      wrongClauseLocatorCitations: sumBy(judgments, (j) => j.citations.wrongClauseLocator),
      misalignedCitations: sumBy(judgments, (j) => j.citations.misaligned),
      sharedSpanCitations: sumBy(judgments, (j) => j.citations.sharedSpan),
    },
    batchContextOnly: {
      groupAccuracy: ratioOf(groupChecks.filter(Boolean).length, groupChecks.length),
      groupAllCorrectOnAutomatedCases: ratioOf(
        automatedCasesWithGroupCheck.filter((j) => j.batchGroupAllCorrect === true).length,
        automatedCasesWithGroupCheck.length,
      ),
      jointAutomatedAndGroupCaseRate: ratioOf(
        casesWithGroupCheck.filter(
          (j) => j.automatedChecksPassed && j.batchGroupAllCorrect === true,
        ).length,
        casesWithGroupCheck.length,
      ),
      inventedGroupWhenNoneProvided: allProposals.filter((p) => p.inventedGroupWhenNoneProvided)
        .length,
    },
    coreVerification: {
      checkedProposals: allProposals.filter((p) => p.coreVerification.status !== 'not-run').length,
      passedProposals: allProposals.filter((p) => p.coreVerification.status === 'passed').length,
      failedProposals: allProposals.filter((p) => p.coreVerification.status === 'failed').length,
      notRunProposals: allProposals.filter((p) => p.coreVerification.status === 'not-run').length,
    },
  }
}

export const summarizeEval = (input: {
  readonly manifest: EvalRunManifest
  readonly caseCount: number
  readonly attempts: readonly AttemptRecord[]
  readonly plannedKeys?: ReadonlySet<string>
  readonly unconsumedAnswerKeys?: number | undefined
  readonly finishedAt?: string
}): EvalSummary => {
  const { manifest, caseCount } = input
  const { effective } = resolveEffectiveAttempts(input.attempts, input.plannedKeys)
  const perConditionPlanned = caseCount * manifest.repeats
  const totalPlanned = perConditionPlanned * manifest.conditions.length
  const byCondition: Partial<Record<Condition, ConditionSummary>> = {}
  for (const condition of manifest.conditions) {
    byCondition[condition] = summarizeSubset(
      perConditionPlanned,
      effective.filter((one) => one.condition === condition),
    )
  }
  const latencies = effective
    .map((one) => one.latencyMs)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b)
  const liveAttempts = effective.filter((one) => one.origin === 'model')
  return {
    schemaVersion: JUDGE_VERSION,
    judgeVersion: JUDGE_VERSION,
    runId: manifest.runId,
    mode: manifest.mode,
    dataset: manifest.dataset,
    profile: manifest.profile,
    promptVersion: manifest.promptVersion,
    conditions: manifest.conditions,
    origins: {
      synthetic: effective.filter((one) => one.origin === 'synthetic').length,
      recorded: effective.filter((one) => one.origin === 'recorded').length,
      live: liveAttempts.length,
    },
    overall: summarizeSubset(totalPlanned, effective),
    byCondition,
    latencyMsMedian: latencies.length === 0 ? null : latencies[Math.floor(latencies.length / 2)]!,
    cost: {
      liveCalls: liveAttempts.length,
      knownMicros: liveAttempts.reduce<number>((sum, one) => sum + (one.costMicros ?? 0), 0),
      unknownLiveCalls: liveAttempts.filter((one) => one.costMicros === null).length,
    },
    ...(input.unconsumedAnswerKeys === undefined
      ? {}
      : { unconsumedAnswerKeys: input.unconsumedAnswerKeys }),
    finishedAt: input.finishedAt ?? new Date().toISOString(),
  }
}

export const checkResumeCompatibility = (input: {
  readonly existing: Record<string, unknown>
  readonly current: EvalRunManifest
  readonly existingAttempts: readonly AttemptRecord[]
  readonly expectedPrompts: ReadonlyMap<string, string>
}): string[] => {
  const { existing, current, existingAttempts, expectedPrompts } = input
  const issues: string[] = []
  if (existing.schemaVersion !== JUDGE_VERSION) {
    issues.push(
      `cannot resume run with schemaVersion ${String(existing.schemaVersion ?? 'legacy-v1')}; expected ${JUDGE_VERSION}`,
    )
    return issues
  }
  if (existing.judgeVersion !== JUDGE_VERSION) {
    issues.push(
      `judgeVersion mismatch: existing "${String(existing.judgeVersion ?? 'missing')}", current "${JUDGE_VERSION}"`,
    )
    return issues
  }
  if (existing.mode !== current.mode) {
    issues.push(
      `mode mismatch: existing run is "${String(existing.mode)}", current is "${current.mode}"`,
    )
  }
  if (existing.datasetSha256 !== current.datasetSha256) {
    issues.push('dataset content hash changed since the original run')
  }
  if (existing.promptVersion !== current.promptVersion) {
    issues.push(
      `promptVersion mismatch: existing "${String(existing.promptVersion)}", current "${current.promptVersion}"`,
    )
  }
  if ((existing.profile ?? null) !== current.profile) {
    issues.push(
      `profile mismatch: existing "${String(existing.profile ?? null)}", current "${String(current.profile)}"`,
    )
  }
  if ((existing.model ?? null) !== current.model) {
    issues.push(
      `model mismatch: existing "${String(existing.model ?? null)}", current "${String(current.model)}"`,
    )
  }
  if (canonicalJson(existing.requestExtras ?? {}) !== canonicalJson(current.requestExtras)) {
    issues.push('model requestExtras changed since the original run')
  }
  if (canonicalJson(existing.conditions ?? []) !== canonicalJson(current.conditions)) {
    issues.push(
      `conditions mismatch: existing ${JSON.stringify(existing.conditions ?? [])}, current ${JSON.stringify(current.conditions)}`,
    )
  }
  if (existing.repeats !== current.repeats) {
    issues.push(
      `repeats mismatch: existing ${String(existing.repeats)}, current ${String(current.repeats)}`,
    )
  }
  const plannedKeys = new Set(expectedPrompts.keys())
  const { outOfRangeKeys, duplicateCompletedKeys } = resolveEffectiveAttempts(
    existingAttempts,
    plannedKeys,
  )
  for (const key of outOfRangeKeys) {
    issues.push(`recorded attempt ${key} is outside the current run plan`)
  }
  for (const key of duplicateCompletedKeys) {
    issues.push(`recorded attempt ${key} appears more than once as a completed outcome`)
  }
  for (const row of existingAttempts) {
    const rowSchema: string = row.schemaVersion
    if (rowSchema !== JUDGE_VERSION) {
      issues.push(
        `recorded attempt ${row.key} has schemaVersion "${rowSchema}"; expected "${JUDGE_VERSION}"`,
      )
    }
    const rowJudgeVersion: string | null = row.judged?.judgeVersion ?? null
    if (rowJudgeVersion !== null && rowJudgeVersion !== JUDGE_VERSION) {
      issues.push(
        `recorded attempt ${row.key} has judgeVersion "${rowJudgeVersion}"; expected "${JUDGE_VERSION}"`,
      )
    }
    const expectedHash = expectedPrompts.get(row.key)
    if (expectedHash !== undefined && row.promptSha256 !== expectedHash) {
      issues.push(`recorded attempt ${row.key} answered a different prompt hash`)
    }
  }
  return issues
}

export const RecordedAnswerRow = Schema.Struct({
  key: Schema.String.check(Schema.isMinLength(1)),
  synthetic: Schema.optional(Schema.Boolean),
  origin: Schema.optional(Schema.NullOr(Schema.Literals(['model', 'recorded', 'synthetic']))),
  status: Schema.optional(Schema.Literals(['decoded', 'failed', 'missing-answer'])),
  answeredBy: Schema.optional(Schema.NullOr(Schema.String)),
  promptSha256: Schema.optional(Schema.NullOr(Schema.String)),
  answer: Schema.NullOr(ItemProposals),
  error: Schema.optional(Schema.NullOr(Schema.String)),
})
export type RecordedAnswerRow = typeof RecordedAnswerRow.Type
