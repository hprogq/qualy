import type {
  BasisText,
  ClaimAtHand,
  ClaimField,
  Determination,
  EarlierWord,
  UnitAbove,
} from '@qualy/plugin-assessment/plugin'
import { choiceLabel, displayDescription, displayTitle, kindOf } from '@qualy/value-schema'
import type { AtomicKind, AtomicSchema } from '@qualy/value-schema'
import { plain } from './letters.ts'
import { lineId, type Sheet, written } from './sheets.ts'
import { LOCALE, said, type Words } from './words.ts'

// A claim and what it is judged by, as a question carries them. What stays
// the same from claim to claim comes first, so that a provider that keeps the
// beginning of a question need not read it again.

/** everything a question names a value by: the filed fields, then what a reviewer settles by themselves */
export interface Asked {
  readonly key: string
  readonly schema: AtomicSchema
  readonly field: ClaimField | null
  /** the determination this value is proposed for */
  readonly determination: Determination | null
}

/** whole numbers and others are one kind of thing to whoever reads them */
const familyOf = (schema: AtomicSchema) => {
  const kind = kindOf(schema)
  return kind === 'integer' ? 'decimal' : kind
}

export const askedOf = ({ fields, determinations }: ClaimAtHand['question']): readonly Asked[] => {
  const taken = new Set<string>()
  const filed = fields.map((field, n): Asked => {
    const determination =
      determinations.find(
        ({ from, schema }) => from === field.key && familyOf(schema) === familyOf(field.schema),
      ) ?? null
    if (determination) taken.add(determination.id)
    return { key: `f${n + 1}`, schema: field.schema, field, determination }
  })
  const settled = determinations
    .filter(({ id }) => !taken.has(id))
    .map((determination, n): Asked => ({
      key: `d${n + 1}`,
      schema: determination.schema,
      field: null,
      determination,
    }))
  return [...filed, ...settled]
}

/**
 * Whether what was filed as words is a number of something: letters and
 * figures with a few strokes between them. One figure off is another one,
 * which nobody who understands words would say of them.
 */
export const isCode = (value: unknown): boolean => {
  // with a space in it, it is words with a year behind them as often as not
  const code = String(value ?? '').trim()
  return /^[a-z0-9][a-z0-9./#_-]{3,}$/i.test(code) && (code.match(/\d/g)?.length ?? 0) >= 3
}

const KINDS: Readonly<Record<AtomicKind, string>> = {
  text: '文字',
  integer: '数字',
  decimal: '数字',
  choice: '选项',
  boolean: '是或否',
  date: '日期',
}

const optionsOf = (schema: AtomicSchema): readonly string[] =>
  'enum' in schema ? schema.enum.map((value) => choiceLabel(schema, value, LOCALE)) : []

const kindSaid = ({ schema, field }: Asked): string => {
  const kind = kindOf(schema)
  if (kind === 'choice') return `${KINDS.choice}：${optionsOf(schema).join('、')}`
  return kind === 'text' && field && isCode(field.value) ? '编号' : KINDS[kind]
}

/** a value as somebody reads it on the screen it was filed on */
export const shown = (schema: AtomicSchema, value: unknown): string => {
  if (value === undefined || value === null || value === '') return '（未填写）'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return 'enum' in schema ? choiceLabel(schema, String(value), LOCALE) : String(value)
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

const itemOf = ({ question, range }: ClaimAtHand, words: Words) =>
  `## ${words.item}
${[...question.groups, question.title].join(' / ')}，材料的时间范围为 ${range.start} 至 ${dayBefore(range.end)}`

/** the last day the range takes in: it is kept with the first one it does not */
const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

const unitsOf = (units: readonly UnitAbove[]) =>
  units.map(({ name, kind }) => `${name}（${kind}）`).join(' > ')

const personOf = ({ subject }: ClaimAtHand, sheets: readonly Sheet[], words: Words) => {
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

const filedOf = (claim: ClaimAtHand, asked: readonly Asked[], words: Words) =>
  [
    `## ${words.entry}填写的内容`,
    ...asked.flatMap(({ key, schema, field }) =>
      field === null
        ? []
        : [`- ${key} ${displayTitle(schema, field.key, LOCALE)}：${shown(schema, field.value)}`],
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

const fieldsOf = (asked: readonly Asked[]) =>
  asked
    .map((one) => {
      const title = displayTitle(one.schema, one.field?.key ?? one.key, LOCALE)
      // what is said to whoever files, and to whoever determines it
      const help = [one.schema, one.determination?.schema]
        .flatMap((schema) => (schema && displayDescription(schema, LOCALE)) || [])
        .filter((said, n, all) => all.indexOf(said) === n)
        .join('；')
      return `- ${one.key} ${title}（${kindSaid(one)}${help ? `，${help}` : ''}）`
    })
    .join('\n')

export const valuesQuestion = (input: {
  readonly prompt: string
  readonly claim: ClaimAtHand
  readonly asked: readonly Asked[]
  readonly rules: readonly NamedRule[]
  readonly sheets: readonly Sheet[]
  readonly words: Words
}): string => {
  const { prompt, claim, asked, rules, sheets, words } = input
  return [
    said(prompt, words),
    itemOf(claim, words),
    `## 字段\n${fieldsOf(asked)}`,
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
  readonly words: Words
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
  readonly words: Words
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
