import {
  type Asked,
  type BasisText,
  type ClaimAtHand,
  type EarlierWord,
  fieldsSaid,
  PROMPT_LOCALE,
  type PromptWords,
  said,
  type UnitAbove,
} from '@qualy/plugin-assessment/plugin'
import { type AtomicSchema, choiceLabel, displayTitle } from '@qualy/value-schema'
import { plain } from './letters.ts'
import { lineId, type Sheet, written } from './sheets.ts'

// A claim and what it is judged by, as a question carries them. What stays
// the same from claim to claim comes first, so that a provider that keeps the
// beginning of a question need not read it again.

/** a value as somebody reads it on the screen it was filed on */
export const shown = (schema: AtomicSchema, value: unknown): string => {
  if (value === undefined || value === null || value === '') return '（未填写）'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return 'enum' in schema ? choiceLabel(schema, String(value), PROMPT_LOCALE) : String(value)
}

/** what the question is judged by, by the names an answer refers to it with */
export interface NamedRule {
  readonly name: string
  readonly basis: BasisText | null
  readonly text: string
}

export const rulesOf = (rule: string | null, basis: readonly BasisText[]): readonly NamedRule[] => {
  const numbers = new Map<string, number>()
  const next = (letter: string) => {
    const n = (numbers.get(letter) ?? 0) + 1
    numbers.set(letter, n)
    return `${letter}${n}`
  }
  return [
    ...(rule === null ? [] : [{ name: 'B1', basis: null, text: rule }]),
    ...basis.map((one): NamedRule => {
      const from = one.source === null ? '' : `《${one.source}》`
      return {
        name: next(one.kind === 'clause' ? 'C' : one.scope === 'round' ? 'T' : 'R'),
        basis: one,
        text: `${from}${one.name ?? ''}${from || one.name ? ' ' : ''}${one.text}`,
      }
    }),
  ]
}

const listed = (rules: readonly NamedRule[]) =>
  rules.map(({ name, text }) => `${name} ${text}`).join('\n') || '（没有写明）'

const itemOf = ({ question, range }: ClaimAtHand, words: PromptWords) =>
  `## ${words.item}
${[...question.groups, question.title].join(' / ')}，材料的时间范围为 ${range.start} 至 ${dayBefore(range.end)}`

/** the last day the range takes in: it is kept with the first one it does not */
const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

const unitsOf = (units: readonly UnitAbove[]) =>
  units.map(({ name, kind }) => `${name}（${kind}）`).join(' > ')

const personOf = ({ subject }: ClaimAtHand, sheets: readonly Sheet[], words: PromptWords) => {
  const [name, number] = [plain(subject.name), plain(subject.businessNo ?? '')]
  const seen = sheets.flatMap(({ lines }, n) =>
    lines.flatMap(({ text }, at) => {
      const line = plain(text)
      return line.includes(name) || (number !== '' && line.includes(number)) ? [lineId(n, at)] : []
    }),
  )
  return [
    `## ${words.participant}`,
    `姓名：${subject.name}`,
    ...(subject.businessNo === null ? [] : [`${words.identifier}：${subject.businessNo}`]),
    ...(subject.units.length === 0 ? [] : [`所在单位（由外到内）：${unitsOf(subject.units)}`]),
    ...(subject.movedTo === null ? [] : [`现在所在单位：${unitsOf(subject.movedTo)}`]),
    ...(subject.kind === null ? [] : [`身份：${subject.kind}`]),
    seen.length > 0
      ? `姓名或${words.identifier}出现在这些行：${seen.slice(0, 12).join('、')}（只说明他出现过，不说明材料属于他）`
      : `文字记录中没有找到${words.participant}的姓名和${words.identifier}`,
  ].join('\n')
}

const filedOf = (claim: ClaimAtHand, asked: readonly Asked[], words: PromptWords) =>
  [
    `## ${words.entry}填写的内容`,
    ...asked.flatMap(({ key, schema, field }) =>
      field === null
        ? []
        : [
            `- ${key} ${displayTitle(schema, field.key, PROMPT_LOCALE)}：${shown(schema, field.value)}`,
          ],
    ),
    ...(claim.note ? [`备注：${claim.note}`] : []),
    ...claim.said
      .filter(({ kind }) => kind === 'asked')
      .flatMap(({ pieces }) =>
        pieces.flatMap(({ label, answer }) =>
          answer === null ? [] : [`补充说明（${label}）：${answer}`],
        ),
      ),
  ].join('\n')

const material = (sheets: readonly Sheet[]) => `## 材料\n${written(sheets)}`

export const valuesQuestion = (input: {
  readonly prompt: string
  readonly claim: ClaimAtHand
  readonly asked: readonly Asked[]
  readonly rules: readonly NamedRule[]
  readonly sheets: readonly Sheet[]
  readonly words: PromptWords
}): string => {
  const { prompt, claim, asked, rules, sheets, words } = input
  return [
    said(prompt, words),
    itemOf(claim, words),
    `## 字段\n${fieldsSaid(asked)}`,
    `## 评审依据\n${listed(rules)}`,
    personOf(claim, sheets, words),
    filedOf(claim, asked, words),
    material(sheets),
  ].join('\n\n')
}

/** a rule of the question itself explains; only what was named a condition is held against anything */
export const isCondition = ({ basis }: NamedRule) => basis?.kind === 'condition'

export const conditionsQuestion = (input: {
  readonly prompt: string
  readonly claim: ClaimAtHand
  readonly asked: readonly Asked[]
  readonly rules: readonly NamedRule[]
  readonly sheets: readonly Sheet[]
  readonly words: PromptWords
}): string => {
  const { prompt, claim, asked, rules, sheets, words } = input
  const list = (some: readonly NamedRule[]) =>
    some.map(({ name, text }) => `${name} ${text}`).join('\n') || '（没有）'
  return [
    said(prompt, words),
    itemOf(claim, words),
    `## 要求\n${list(rules.filter(isCondition))}`,
    `## 认定方法\n${list(rules.filter((rule) => !isCondition(rule)))}`,
    personOf(claim, sheets, words),
    filedOf(claim, asked, words),
    material(sheets),
  ].join('\n\n')
}

const OPINIONS: Readonly<Record<EarlierWord['kind'], string>> = {
  refused: '上一轮没有通过的原因',
  asked: '要求补充的内容',
  doubted: '存疑的地方',
  contested: '提出异议的理由',
  remarked: '前面环节的备注',
}

export const opinionName = (at: number) => `O${at + 1}`

export const answersQuestion = (input: {
  readonly prompt: string
  readonly claim: ClaimAtHand
  readonly asked: readonly Asked[]
  readonly sheets: readonly Sheet[]
  readonly words: PromptWords
}): string => {
  const { prompt, claim, asked, sheets, words } = input
  return [
    said(prompt, words),
    itemOf(claim, words),
    personOf(claim, sheets, words),
    filedOf(claim, asked, words),
    `## 之前的意见\n${claim.said
      .map(({ kind, reason, words: opinion, pieces }, at) =>
        [
          `${opinionName(at)} ${OPINIONS[kind]}：${[reason, opinion].filter(Boolean).join('。')}`,
          ...pieces.map(({ label }) => `  - ${label}`),
        ].join('\n'),
      )
      .join('\n')}`,
    material(sheets),
  ].join('\n\n')
}
