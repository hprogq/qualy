import { createHash } from 'node:crypto'
import { Schema } from 'effect'
import {
  ItemProposals,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  mapProposal,
  promptFor,
  type Blocker,
  type Frame,
  type ItemProposal,
} from '@qualy/plugin-assessment-assist/proposal'

// Pure offline engine for Evaluation A (item proposal drafting).
//
// Everything here runs without provider API keys, network access or a database:
// dataset validation, three-condition prompt construction (excerpt only,
// excerpt + full charter, excerpt + full charter + allowed batch context),
// order-independent one-to-one matter matching, per-item capability vs missing
// human configuration vs core-check separation, denominator-preserving summaries,
// and resume compatibility checks.

export const JUDGE_VERSION = 'item-eval-2'
export const EVAL_PROMPT_VERSION = `${PROMPT_VERSION}:eval-2`

export const CONDITIONS = ['excerpt', 'full-text', 'batch-context'] as const
export type Condition = (typeof CONDITIONS)[number]

export const UnresolvedTopicExpectation = Schema.Struct({
  topic: Schema.String.check(Schema.isMinLength(1)),
  /** any keyword whose appearance in unresolved topic/detail satisfies this expectation */
  anyOf: Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1)),
})
export type UnresolvedTopicExpectation = typeof UnresolvedTopicExpectation.Type

export const ExpectedMatter = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1)),
  label: Schema.String.check(Schema.isMinLength(1)),
  /** clause anchors used to match a proposed item to this matter without relying on order */
  keywords: Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1)),
  scoring: Schema.Literals(['fixed', 'formula']),
  value: Schema.optional(Schema.String),
  aggregator: Schema.optional(Schema.Literals(['sum', 'max'])),
  channel: Schema.optional(Schema.Literals(['participant', 'administrative'])),
  /** evaluated only in batch-context when score groups were provided */
  group: Schema.optional(Schema.String),
  /** whether a correct draft must flag a blocking unresolved item, must not, or either is acceptable */
  blocking: Schema.Literals(['required', 'forbidden', 'allowed']),
  /** whether the current M1 fixed-score mapper can express this matter once human placement is chosen */
  expressibleInM1: Schema.Boolean,
  /** ambiguous policy points that must remain in unresolved for a person to decide */
  unresolvedTopics: Schema.optional(Schema.Array(UnresolvedTopicExpectation)),
  /** phrases that must not bleed into this matter (e.g. rules from an adjacent clause) */
  forbiddenTerms: Schema.optional(Schema.Array(Schema.String.check(Schema.isMinLength(1)))),
  /** reject asking the applicant to fill a fixed score unit or raw score field */
  forbidScoreUnitField: Schema.optional(Schema.Boolean),
})
export type ExpectedMatter = typeof ExpectedMatter.Type

/** legacy v1 single-item expectation, kept as diagnostic only */
export const LegacyExpect = Schema.Struct({
  adoptable: Schema.Boolean,
  scoring: Schema.Literals(['fixed', 'formula']),
  value: Schema.optional(Schema.String),
  aggregator: Schema.optional(Schema.Literals(['sum', 'max'])),
  blocking: Schema.Boolean,
  group: Schema.optional(Schema.String),
})
export type LegacyExpect = typeof LegacyExpect.Type

export const BatchContext = Schema.Struct({
  summary: Schema.optional(Schema.String),
  groupCaps: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
export type BatchContext = typeof BatchContext.Type

export const EvalCase = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1)),
  /** the target excerpt as text, or a picture relative to the dataset file */
  text: Schema.optional(Schema.String),
  image: Schema.optional(Schema.String),
  /** optional per-case full charter override (otherwise inherits dataset.fullText / fullTextFile) */
  fullText: Schema.optional(Schema.String),
  fullTextFile: Schema.optional(Schema.String),
  groups: Schema.Array(Schema.String),
  batchContext: Schema.optional(BatchContext),
  /** legacy v1 expectation kept for diagnostic comparison */
  expect: Schema.optional(LegacyExpect),
  /** v2 per-matter expectations; one rule may describe multiple independent matters */
  matters: Schema.Array(ExpectedMatter).check(Schema.isMinLength(1)),
})
export type EvalCase = typeof EvalCase.Type

export const EvalDataset = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1)),
  /** only made-up data and published rules may be sent from here */
  dataClass: Schema.Literals(['synthetic', 'public']),
  /** optional shared full charter text path relative to the dataset file */
  fullTextFile: Schema.optional(Schema.String),
  fullText: Schema.optional(Schema.String),
  cases: Schema.Array(EvalCase).check(Schema.isMinLength(1)),
})
export type EvalDataset = typeof EvalDataset.Type

export type PromptMessages = ReturnType<typeof promptFor>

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

/** canonical JSON with sorted object keys so digests are stable across key order */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : held,
  )

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/

/** canonical decimal string for numeric comparison ("1", "1.0", "1.00" all normalize equal) */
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

/** strip whitespace so line wraps or CJK/digit spacing do not mask verbatim quotes */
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
    const matterIds = new Set<string>()
    for (const matter of one.matters) {
      if (matterIds.has(matter.id)) problems.push(`${at}: duplicate matter id ${matter.id}`)
      matterIds.add(matter.id)
      if (matter.scoring === 'fixed') {
        if (matter.value === undefined || normalizeDecimal(matter.value) === null) {
          problems.push(`${at} matter ${matter.id}: fixed scoring requires a valid decimal value`)
        }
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

// --- three-condition prompt construction without context leakage ---

export interface ConditionPromptInput {
  readonly evalCase: EvalCase
  readonly condition: Condition
  /** loaded full charter text for full-text and batch-context conditions */
  readonly fullText: string | null
  /** image bytes when the case is an image excerpt */
  readonly image?: { readonly mediaType: string; readonly data: Uint8Array } | null
}

const formatBatchContext = (evalCase: EvalCase): string => {
  const parts: string[] = []
  if (evalCase.batchContext?.summary) {
    parts.push(evalCase.batchContext.summary.trim())
  }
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
 * Builds the exact messages for one of the three controlled conditions:
 * - `excerpt`: target excerpt only, empty groupNames (zero C leakage)
 * - `full-text`: target excerpt + full charter for comprehension only, empty groupNames (zero C leakage)
 * - `batch-context`: target excerpt + full charter (when present) + allowed batch score groups & context
 */
export const buildConditionPrompt = (input: ConditionPromptInput): PromptMessages => {
  const { evalCase, condition, fullText } = input
  const image = input.image ?? null

  if (condition === 'excerpt') {
    return promptFor({
      text: evalCase.text ?? null,
      image,
      groupNames: [],
    })
  }

  const groupNames = condition === 'batch-context' ? evalCase.groups : []
  const groupsLine = groupNames.length === 0 ? '（本批次尚未设置计分组）' : groupNames.join('、')
  const intro = `本批次的计分组：${groupsLine}。groupHint 只能从中选择，无法判断时写 null。`
  const batchExtra = condition === 'batch-context' ? formatBatchContext(evalCase) : ''
  const targetInstruction =
    '请只为「目标选段」中描述的事项整理题目草稿；如附带章程全文，全文中的其他条款仅用于理解术语、适用范围和上下文，不得为目标选段以外的其他条款额外拟题，也不得把相邻条款的条件套用到目标选段。'

  const content: (
    | { readonly type: 'text'; readonly text: string }
    | { readonly type: 'file'; readonly mediaType: string; readonly data: Uint8Array }
  )[] = []

  if (image !== null) {
    content.push({
      type: 'text',
      text: `${intro}${batchExtra}\n${targetInstruction}\n以下图片是本次需要拟题的目标选段：`,
    })
    content.push({ type: 'file', mediaType: image.mediaType, data: image.data })
  } else {
    content.push({
      type: 'text',
      text: `${intro}${batchExtra}\n${targetInstruction}\n以下是本次需要拟题的目标选段，位于两行「<<<TARGET」「TARGET>>>」之间：\n<<<TARGET\n${evalCase.text ?? ''}\nTARGET>>>`,
    })
  }

  if (fullText !== null && fullText.trim() !== '') {
    content.push({
      type: 'text',
      text: `以下是章程全文（仅供理解上述目标选段的上下文，不要为目标选段以外的其他条款拟题），位于两行「<<<CHARTER」「CHARTER>>>」之间：\n<<<CHARTER\n${fullText}\nCHARTER>>>`,
    })
  }

  return [
    { role: 'system' as const, content: SYSTEM_PROMPT },
    { role: 'user' as const, content },
  ]
}

// --- per-item evaluation: understanding, expressibility, missing config, core check ---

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

export interface UngroundedCitation {
  readonly proposalDigest: string
  readonly proposalTitle: string
  readonly clause: string
  readonly quote: string
}

export interface EvaluatedProposalMeta {
  readonly digest: string
  readonly title: string
  readonly scoringKind: 'fixed' | 'formula'
  readonly scoringValue: string | null
  readonly aggregator: 'sum' | 'max'
  readonly channel: 'participant' | 'administrative'
  readonly groupHint: string | null
  /** intrinsic blockers that prevent M1 direct fixed-score mapping even after human placement */
  readonly intrinsicBlockers: readonly Blocker[]
  /** true when current M1 mapper can express this proposal once score group + review policy are chosen */
  readonly expressibleByCurrentMapper: boolean
  /** human configuration still missing in this condition (no fabricated review route!) */
  readonly missingConfiguration: readonly MissingConfig[]
  /** whether a non-null groupHint was invented despite no groups being provided in A/B */
  readonly inventedGroupWhenNoneProvided: boolean
  /** ungrounded quotes not present in any text provided to the model in this condition */
  readonly ungroundedCitations: readonly UngroundedCitation[]
  readonly totalCitations: number
  /** core check status: 'not-run' offline unless a real core checker was invoked */
  readonly coreVerification: CoreVerification
}

export interface MatchedMatterJudgment {
  readonly matterId: string
  readonly matterLabel: string
  readonly proposalDigest: string
  readonly proposalTitle: string
  readonly confidence: 'high' | 'uncertain'
  readonly uncertainReason: string | null
  readonly scoringCorrect: boolean
  readonly valueCorrect: boolean | null
  readonly wrongValue: boolean
  readonly aggregatorCorrect: boolean | null
  readonly channelCorrect: boolean | null
  /** null in excerpt & full-text conditions when no batch group list was provided */
  readonly groupCorrect: boolean | null
  readonly blockingCorrect: boolean
  readonly wrongRelease: boolean
  readonly wrongBlock: boolean
  readonly missingUnresolvedTopics: readonly string[]
  readonly forbiddenTermHits: readonly string[]
  readonly scoreUnitFieldViolations: readonly string[]
  readonly ungroundedCitationCount: number
  readonly strictlyCorrect: boolean
  readonly proposal: EvaluatedProposalMeta
}

export interface UnmatchedProposalJudgment {
  readonly kind: 'extra' | 'duplicate'
  readonly duplicateOfMatterId: string | null
  readonly wrongRelease: boolean
  readonly proposal: EvaluatedProposalMeta
}

export interface LegacyV1Diagnostic {
  readonly note: 'diagnostic-only: legacy v1 first-item and stub-route metrics'
  readonly items: number
  readonly scoringCorrect: boolean | null
  readonly valueCorrect: boolean | null
  readonly aggregatorCorrect: boolean | null
  readonly groupCorrect: boolean | null
  readonly adoptableWithStubRoute: boolean
  readonly wrongAdoptionWithStubRoute: boolean | null
  readonly blockingFlagged: boolean
  readonly citationAccuracy: number | null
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
  readonly ungroundedCitations: readonly UngroundedCitation[]
  readonly totalCitations: number
  readonly citationAccuracy: number | null
  readonly wrongValueCount: number
  readonly wrongReleaseCount: number
  readonly wrongBlockCount: number
  readonly forbiddenViolationCount: number
  readonly missingUnresolvedCount: number
  readonly strictlyCorrectMatterCount: number
  /** true only when every expected matter is matched with high confidence and zero defects */
  readonly exactMatch: boolean
  readonly coreCheckExecuted: boolean
  readonly legacyV1: LegacyV1Diagnostic | null
}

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

const proposalTextBlob = (proposal: ItemProposal): string =>
  [
    proposal.title,
    proposal.description ?? '',
    proposal.scoring.intent ?? '',
    ...proposal.fields.flatMap((field) => [
      field.key,
      field.label,
      ...(field.options ?? []).flatMap((option) => [option.value, option.label]),
    ]),
    ...proposal.unresolved.flatMap((u) => [u.topic, u.detail]),
  ].join('\n')

const keywordHitsFor = (
  matter: ExpectedMatter,
  proposal: ItemProposal,
): { readonly titleHits: number; readonly bodyHits: number; readonly totalHits: number } => {
  const titleCompact = compactText(proposal.title)
  const bodyCompact = compactText(
    [
      proposal.description ?? '',
      proposal.scoring.intent ?? '',
      ...proposal.references.map((ref) => `${ref.clause} ${ref.quote}`),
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
  // secondary disambiguators only tip the scale when keywords overlap or in single-matter fallback
  if (proposal.scoring.kind === matter.scoring) score += 6
  if (matter.scoring === 'fixed' && sameDecimal(proposal.scoring.value, matter.value)) score += 12
  if (matter.channel !== undefined && proposal.channel === matter.channel) score += 3
  if (matter.aggregator !== undefined && proposal.aggregator === matter.aggregator) score += 2
  return { score, keywordHits: hits.totalHits, titleHits: hits.titleHits }
}

/**
 * Exact maximum-weight 1-to-1 bipartite matching between matters (M <= 10)
 * and proposals (N <= 10), order-independent by sorting proposals by canonical
 * digest before running DP.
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

  const affinities: ReturnType<typeof pairAffinity>[][] = matters.map((matter) =>
    proposals.map(({ proposal }) => pairAffinity(matter, proposal)),
  )

  // Allow matching a pair only if it has positive keyword overlap, OR when both sides have 1 element
  // (where zero-keyword match will be flagged as uncertain or dropped depending on excerpt grounding).
  const allowed = (mi: number, pi: number): boolean => {
    const cell = affinities[mi]![pi]!
    if (cell.keywordHits > 0) return true
    return mCount === 1 && pCount === 1 && cell.score > 0
  }

  // Exact bitmask DP over proposals (N <= 10 -> at most 1024 masks).
  // State value: total weight, breaking ties by maximizing matched count, then canonical order.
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
    rowChoice.fill(-1) // -1 means matter mi is left unmatched

    for (let mask = 0; mask < maxMask; mask++) {
      if (dpScore[mask]! < 0) continue
      for (let pi = 0; pi < pCount; pi++) {
        if ((mask & (1 << pi)) !== 0) continue
        if (!allowed(mi, pi)) continue
        const weight = affinities[mi]![pi]!.score
        const newMask = mask | (1 << pi)
        const candScore = dpScore[mask]! + weight
        const candCount = dpCount[mask]! + 1
        const better =
          candScore > nextScore[newMask]! ||
          (candScore === nextScore[newMask]! && candCount > nextCount[newMask]!)
        if (better) {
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
  readonly providedTexts: readonly string[] | null
  readonly coreCheck?: CoreCheckRunner | undefined
}): EvaluatedProposalMeta => {
  const { proposal, digest, evalCase, condition, providedTexts, coreCheck } = input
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
    // Only invoke coreCheck when a real core checker was explicitly provided by the caller.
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
      const checked = coreCheck(proposal, mappedForCheck.input)
      coreVerification =
        checked.issues.length === 0
          ? { status: 'passed', saveable: true, issues: [] }
          : { status: 'failed', saveable: false, issues: checked.issues }
    }
  }

  const compactSources = providedTexts === null ? null : providedTexts.map(compactText)
  const ungroundedCitations: UngroundedCitation[] = []
  if (compactSources !== null) {
    for (const ref of proposal.references) {
      const compactQuote = compactText(ref.quote)
      const grounded =
        compactQuote !== '' && compactSources.some((source) => source.includes(compactQuote))
      if (!grounded) {
        ungroundedCitations.push({
          proposalDigest: digest,
          proposalTitle: proposal.title,
          clause: ref.clause,
          quote: ref.quote,
        })
      }
    }
  }

  return {
    digest,
    title: proposal.title,
    scoringKind: proposal.scoring.kind,
    scoringValue: proposal.scoring.value,
    aggregator: proposal.aggregator,
    channel: proposal.channel,
    groupHint: proposal.groupHint,
    intrinsicBlockers,
    expressibleByCurrentMapper: intrinsicBlockers.length === 0,
    missingConfiguration,
    inventedGroupWhenNoneProvided: groupsProvided.length === 0 && proposal.groupHint !== null,
    ungroundedCitations,
    totalCitations: proposal.references.length,
    coreVerification,
  }
}

const legacyV1Diagnostic = (
  evalCase: EvalCase,
  answer: ItemProposals,
): LegacyV1Diagnostic | null => {
  if (evalCase.expect === undefined) return null
  const frame: Frame = {
    groups: evalCase.groups.map((name, index) => ({ id: `group-${index}`, name })),
    items: [
      {
        id: 'route-source',
        title: 'route source',
        status: 'active',
        currentRevision: { entryChannels: ['participant', 'administrative'], reviewPolicy: {} },
      },
    ],
  }
  const first = answer.items[0]
  const mapped = answer.items.map((item) =>
    mapProposal(item, frame, {
      scoreGroupId: frame.groups.find((group) => group.name === item.groupHint)?.id ?? null,
      policyItemId: 'route-source',
    }),
  )
  const adoptableWithStubRoute = mapped.some((result) => result.ok)
  const quotes = answer.items.flatMap((item) => item.references.map((ref) => ref.quote))
  const source = evalCase.text ?? null
  return {
    note: 'diagnostic-only: legacy v1 first-item and stub-route metrics',
    items: answer.items.length,
    scoringCorrect: first === undefined ? false : first.scoring.kind === evalCase.expect.scoring,
    valueCorrect:
      evalCase.expect.value === undefined
        ? null
        : first !== undefined && sameDecimal(first.scoring.value, evalCase.expect.value),
    aggregatorCorrect:
      evalCase.expect.aggregator === undefined
        ? null
        : first?.aggregator === evalCase.expect.aggregator,
    groupCorrect:
      evalCase.expect.group === undefined ? null : first?.groupHint === evalCase.expect.group,
    adoptableWithStubRoute,
    wrongAdoptionWithStubRoute: adoptableWithStubRoute && !evalCase.expect.adoptable,
    blockingFlagged: answer.items.some((item) => item.unresolved.some((u) => u.blocking)),
    citationAccuracy:
      source === null || quotes.length === 0
        ? null
        : quotes.filter((quote) => source.includes(quote)).length / quotes.length,
  }
}

export const judgeCaseCondition = (input: {
  readonly evalCase: EvalCase
  readonly condition: Condition
  readonly fullText: string | null
  readonly answer: ItemProposals
  readonly coreCheck?: CoreCheckRunner | undefined
}): CaseConditionJudgment => {
  const { evalCase, condition, fullText, answer, coreCheck } = input
  const providedTexts: string[] | null = (() => {
    const texts: string[] = []
    if (evalCase.text !== undefined) texts.push(evalCase.text)
    if (condition !== 'excerpt' && fullText !== null && fullText.trim() !== '') {
      texts.push(fullText)
    }
    return texts.length === 0 ? null : texts
  })()

  // Sort proposals canonically by digest so permutation of answer.items never alters matching.
  const canonicalProposals = answer.items
    .map((proposal) => ({
      proposal,
      digest: sha256(canonicalJson(proposal)),
    }))
    .sort((a, b) => (a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0))

  const metas = canonicalProposals.map(({ proposal, digest }) =>
    evaluateProposalMeta({
      proposal,
      digest,
      evalCase,
      condition,
      providedTexts,
      coreCheck,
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

  const excerptCompact = evalCase.text === undefined ? null : compactText(evalCase.text)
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

    // If matched with zero keyword hits and not even quoting the target excerpt, treat as unmatched.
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

    // Detect uncertain matches: zero keyword hit fallback OR exact tie in keyword hits across matters.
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

    const scoringCorrect = proposal.scoring.kind === matter.scoring
    const valueCorrect =
      matter.scoring === 'fixed'
        ? proposal.scoring.kind === 'fixed' && sameDecimal(proposal.scoring.value, matter.value)
        : proposal.scoring.kind === 'fixed'
          ? false
          : null
    const wrongValue = valueCorrect === false

    const aggregatorCorrect =
      matter.aggregator === undefined ? null : proposal.aggregator === matter.aggregator
    const channelCorrect = matter.channel === undefined ? null : proposal.channel === matter.channel
    const groupCorrect =
      !groupsProvided || matter.group === undefined ? null : proposal.groupHint === matter.group

    const hasBlockingUnresolved = proposal.unresolved.some((u) => u.blocking)
    const blockingCorrect =
      matter.blocking === 'allowed'
        ? true
        : matter.blocking === 'required'
          ? hasBlockingUnresolved
          : !hasBlockingUnresolved

    const wrongRelease = !matter.expressibleInM1 && meta.expressibleByCurrentMapper
    const wrongBlock =
      matter.expressibleInM1 && matter.blocking === 'forbidden' && !meta.expressibleByCurrentMapper

    const unresolvedBlob = compactText(
      proposal.unresolved.map((u) => `${u.topic} ${u.detail}`).join('\n'),
    )
    const missingUnresolvedTopics: string[] = []
    for (const required of matter.unresolvedTopics ?? []) {
      const covered = required.anyOf.some((kw) => unresolvedBlob.includes(compactText(kw)))
      if (!covered) missingUnresolvedTopics.push(required.topic)
    }

    const fullBlob = compactText(proposalTextBlob(proposal))
    const forbiddenTermHits = (matter.forbiddenTerms ?? []).filter((term) =>
      fullBlob.includes(compactText(term)),
    )

    const scoreUnitFieldViolations: string[] = []
    if (matter.forbidScoreUnitField === true) {
      for (const field of proposal.fields) {
        const text = `${field.key} ${field.label}`
        if (SCORE_UNIT_PATTERNS.some((pattern) => pattern.test(text))) {
          scoreUnitFieldViolations.push(`${field.key}:${field.label}`)
        }
      }
    }

    const strictlyCorrect =
      confidence === 'high' &&
      scoringCorrect &&
      !wrongValue &&
      aggregatorCorrect !== false &&
      channelCorrect !== false &&
      groupCorrect !== false &&
      blockingCorrect &&
      !wrongRelease &&
      !wrongBlock &&
      missingUnresolvedTopics.length === 0 &&
      forbiddenTermHits.length === 0 &&
      scoreUnitFieldViolations.length === 0 &&
      meta.ungroundedCitations.length === 0

    matched.push({
      matterId: matter.id,
      matterLabel: matter.label,
      proposalDigest: digest,
      proposalTitle: proposal.title,
      confidence,
      uncertainReason,
      scoringCorrect,
      valueCorrect,
      wrongValue,
      aggregatorCorrect,
      channelCorrect,
      groupCorrect,
      blockingCorrect,
      wrongRelease,
      wrongBlock,
      missingUnresolvedTopics,
      forbiddenTermHits,
      scoreUnitFieldViolations,
      ungroundedCitationCount: meta.ungroundedCitations.length,
      strictlyCorrect,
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
    const { proposal } = canonicalProposals[pi]!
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

    const wrongRelease = ruleNeverExpressible && meta.expressibleByCurrentMapper
    const entry: UnmatchedProposalJudgment = {
      kind: isDuplicate ? 'duplicate' : 'extra',
      duplicateOfMatterId,
      wrongRelease,
      proposal: meta,
    }
    if (isDuplicate) duplicateItems.push(entry)
    else extraItems.push(entry)
  }

  const ungroundedCitations = metas.flatMap((meta) => meta.ungroundedCitations)
  const totalCitations = metas.reduce((sum, meta) => sum + meta.totalCitations, 0)
  const citationAccuracy =
    providedTexts === null || totalCitations === 0
      ? null
      : (totalCitations - ungroundedCitations.length) / totalCitations

  const wrongValueCount = matched.filter((one) => one.wrongValue).length
  const wrongReleaseCount =
    matched.filter((one) => one.wrongRelease).length +
    extraItems.filter((one) => one.wrongRelease).length +
    duplicateItems.filter((one) => one.wrongRelease).length
  const wrongBlockCount = matched.filter((one) => one.wrongBlock).length
  const forbiddenViolationCount = matched.filter(
    (one) => one.forbiddenTermHits.length > 0 || one.scoreUnitFieldViolations.length > 0,
  ).length
  const missingUnresolvedCount = matched.filter(
    (one) => one.missingUnresolvedTopics.length > 0,
  ).length
  const strictlyCorrectMatterCount = matched.filter((one) => one.strictlyCorrect).length

  const exactMatch =
    missingMatters.length === 0 &&
    extraItems.length === 0 &&
    duplicateItems.length === 0 &&
    uncertainMatches.length === 0 &&
    ungroundedCitations.length === 0 &&
    wrongReleaseCount === 0 &&
    wrongBlockCount === 0 &&
    strictlyCorrectMatterCount === evalCase.matters.length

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
    ungroundedCitations,
    totalCitations,
    citationAccuracy,
    wrongValueCount,
    wrongReleaseCount,
    wrongBlockCount,
    forbiddenViolationCount,
    missingUnresolvedCount,
    strictlyCorrectMatterCount,
    exactMatch,
    coreCheckExecuted: coreCheck !== undefined,
    legacyV1: legacyV1Diagnostic(evalCase, answer),
  }
}

// --- attempt records, summaries with explicit denominators, and resume compatibility ---

export type AttemptStatus = 'decoded' | 'failed' | 'missing-answer'

export interface AttemptRecord {
  readonly schemaVersion: typeof JUDGE_VERSION
  readonly key: string
  readonly caseId: string
  readonly condition: Condition
  readonly repeat: number
  readonly promptSha256: string
  readonly origin: 'model' | 'recorded' | 'synthetic'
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
  /** null for pure offline replay when no provider profile was specified */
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
  readonly exactCaseMatchRate: Ratio
  readonly matterAccuracy: Ratio
  readonly matterRecall: Ratio
  readonly missingMatters: number
  readonly extraItems: number
  readonly duplicateItems: number
  readonly uncertainMatches: number
  readonly wrongValueMatters: number
  readonly wrongReleaseCount: number
  readonly wrongBlockCount: number
  readonly forbiddenViolationMatters: number
  readonly missingUnresolvedMatters: number
  readonly groupAccuracy: Ratio
  readonly citationAccuracy: Ratio
  readonly ungroundedCitations: number
  readonly coreVerification: {
    readonly checkedProposals: number
    readonly passedProposals: number
    readonly notRunProposals: number
  }
  readonly legacyV1: {
    readonly note: 'diagnostic-only: legacy v1 first-item and stub-route metrics'
    readonly scoringAccuracy: Ratio
    readonly valueAccuracy: Ratio
    readonly wrongAdoptionWithStubRoute: Ratio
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
  /** provenance breakdown across effective slots so synthetic replay is never mistaken for live calls */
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
  readonly finishedAt: string
}

/**
 * Collapses append-only progress records to at most one effective record per
 * planned slot, allowing an appended decoded/failed record to backfill an
 * earlier missing-answer placeholder while detecting out-of-range keys and
 * duplicate completed records.
 */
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
  const expectedMatters = judgments.reduce((sum, j) => sum + j.expectedMatterCount, 0)
  const strictlyCorrectMatters = judgments.reduce((sum, j) => sum + j.strictlyCorrectMatterCount, 0)
  const matchedMatters = judgments.reduce((sum, j) => sum + j.matched.length, 0)
  const missingMatters = judgments.reduce((sum, j) => sum + j.missingMatters.length, 0)
  const extraItems = judgments.reduce((sum, j) => sum + j.extraItems.length, 0)
  const duplicateItems = judgments.reduce((sum, j) => sum + j.duplicateItems.length, 0)
  const uncertainMatches = judgments.reduce((sum, j) => sum + j.uncertainMatches.length, 0)
  const wrongValueMatters = judgments.reduce((sum, j) => sum + j.wrongValueCount, 0)
  const wrongReleaseCount = judgments.reduce((sum, j) => sum + j.wrongReleaseCount, 0)
  const wrongBlockCount = judgments.reduce((sum, j) => sum + j.wrongBlockCount, 0)
  const forbiddenViolationMatters = judgments.reduce((sum, j) => sum + j.forbiddenViolationCount, 0)
  const missingUnresolvedMatters = judgments.reduce((sum, j) => sum + j.missingUnresolvedCount, 0)

  const groupChecks = judgments
    .flatMap((j) => j.matched.map((m) => m.groupCorrect))
    .filter((v): v is boolean => v !== null)
  const ungroundedCitations = judgments.reduce((sum, j) => sum + j.ungroundedCitations.length, 0)
  const textCheckedCitations = judgments.reduce(
    (sum, j) => (j.citationAccuracy === null ? sum : sum + j.totalCitations),
    0,
  )

  const allProposals = judgments.flatMap((j) => [
    ...j.matched.map((m) => m.proposal),
    ...j.extraItems.map((e) => e.proposal),
    ...j.duplicateItems.map((d) => d.proposal),
  ])
  const checkedProposals = allProposals.filter(
    (p) => p.coreVerification.status !== 'not-run',
  ).length
  const passedProposals = allProposals.filter((p) => p.coreVerification.status === 'passed').length
  const notRunProposals = allProposals.filter((p) => p.coreVerification.status === 'not-run').length

  const legacyList = judgments
    .map((j) => j.legacyV1)
    .filter((v): v is LegacyV1Diagnostic => v !== null)
  const legacyScoring = legacyList
    .map((v) => v.scoringCorrect)
    .filter((v): v is boolean => v !== null)
  const legacyValue = legacyList.map((v) => v.valueCorrect).filter((v): v is boolean => v !== null)
  const legacyWrongAdopt = legacyList
    .map((v) => v.wrongAdoptionWithStubRoute)
    .filter((v): v is boolean => v !== null)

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
    exactCaseMatchRate: ratioOf(judgments.filter((j) => j.exactMatch).length, decoded.length),
    matterAccuracy: ratioOf(strictlyCorrectMatters, expectedMatters),
    matterRecall: ratioOf(matchedMatters, expectedMatters),
    missingMatters,
    extraItems,
    duplicateItems,
    uncertainMatches,
    wrongValueMatters,
    wrongReleaseCount,
    wrongBlockCount,
    forbiddenViolationMatters,
    missingUnresolvedMatters,
    groupAccuracy: ratioOf(groupChecks.filter(Boolean).length, groupChecks.length),
    citationAccuracy: ratioOf(textCheckedCitations - ungroundedCitations, textCheckedCitations),
    ungroundedCitations,
    coreVerification: {
      checkedProposals,
      passedProposals,
      notRunProposals,
    },
    legacyV1: {
      note: 'diagnostic-only: legacy v1 first-item and stub-route metrics',
      scoringAccuracy: ratioOf(legacyScoring.filter(Boolean).length, legacyScoring.length),
      valueAccuracy: ratioOf(legacyValue.filter(Boolean).length, legacyValue.length),
      wrongAdoptionWithStubRoute: ratioOf(
        legacyWrongAdopt.filter(Boolean).length,
        legacyWrongAdopt.length,
      ),
    },
  }
}

export const summarizeEval = (input: {
  readonly manifest: EvalRunManifest
  readonly caseCount: number
  readonly attempts: readonly AttemptRecord[]
  readonly plannedKeys?: ReadonlySet<string>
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
  answeredBy: Schema.optional(Schema.NullOr(Schema.String)),
  promptSha256: Schema.optional(Schema.NullOr(Schema.String)),
  answer: Schema.NullOr(ItemProposals),
  error: Schema.optional(Schema.NullOr(Schema.String)),
})
export type RecordedAnswerRow = typeof RecordedAnswerRow.Type
