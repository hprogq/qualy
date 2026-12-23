import { isDeepStrictEqual } from 'node:util'
import {
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  IN_MATERIAL_RANGE,
  MAX_SCALE,
  canonicalDecimal,
  choiceLabel,
  displayTitle,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
  type DateSchema,
  type DecimalSchema,
  type IntegerSchema,
  type TextSchema,
} from '@qualy/value-schema'
import type { ScoringFormula } from '@qualy/plugin-assessment-formula/plugin'
import { FIXED_REF, ownSteps, type ReviewPolicy } from '@qualy/plugin-assessment/plugin'
import {
  LOOKUP_REF,
  TABLE_COLUMNS_MOST,
  TABLE_ROWS_MOST,
  tableInputSchema,
  tableIssues,
  tableOf,
  type ScoreTable,
} from '@qualy/plugin-assessment/score-table'
import type { FiledBy } from '../item-card.ts'
import type { Field, Input, Patch, Proposal, Score } from './language.ts'
import { keptWithin, limitsOf } from './limits.ts'
import { named } from './named.ts'
import {
  blank,
  fieldId,
  FILED,
  GRANTED,
  SUM,
  type FormField,
  type Question,
  type Scoring,
  type Source,
} from './question.ts'

// A question made out of what a model said about one.
//
// A new one is a blank one that everything is changed about, so there is one
// way to put a part of a question together and not two. Whatever a change
// leaves out stays as it is, down to what a model was never told of.
//
// Nothing here is chosen on the way: what cannot be made of the words given
// is handed back as a list, all of it at once.

/** what stands in the way of a question, for whoever proposed it to put right */
export interface Problem {
  readonly problem: string
  readonly [detail: string]: unknown
}
export type Say = (problem: string, detail?: Readonly<Record<string, unknown>>) => void

/** what had to be looked up first */
export interface Grounds {
  readonly formula?: ScoringFormula | undefined
  readonly review?: ReviewPolicy | 'none' | undefined
  /** the rule in the words of whoever gave it */
  readonly basis?: string | undefined
}

export interface Composed {
  readonly question: Question
  readonly problems: readonly Problem[]
}

const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined
/** what is said of it, without what is not */
const present = (parts: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== undefined))

// ---- the form ---------------------------------------------------------------

/** the fields a determination starts from */
const linkedIn = ({ sources }: Scoring): ReadonlySet<string> =>
  new Set(
    Object.values(sources).flatMap((source) =>
      source.kind === 'recognition' && source.fieldId !== null ? [source.fieldId] : [],
    ),
  )
/** proof is what a form ends with */
const beforeFiles = (fields: readonly FormField[]): number =>
  fields.findLastIndex((field) => field.type !== 'attachment') + 1

const namesIn = (fields: readonly FormField[]): ReadonlySet<string> =>
  new Set(fields.flatMap((field) => [fieldId(field), field.key]))

const optionsOf = (labels: readonly string[], had: FormField['options'] = []) => {
  const taken = new Set(had.map((option) => option.value))
  return labels.map((label) => {
    const held = had.find((option) => option.label.trim() === label)
    if (held) return held
    const value = named('o', taken, 'option', label)
    taken.add(value)
    return { id: value, value, label }
  })
}

/** how many files a proof takes where nothing is said of it */
const FILES = 3

const fieldFrom = (given: Field, taken: ReadonlySet<string>): FormField => {
  const { label, type, required, hint = '', options = [], files, inMaterialPeriod } = given
  const id = named('f', taken, 'field', type, label)
  return {
    id,
    key: id,
    type,
    label,
    ...(hint.trim() === '' ? {} : { description: hint.trim() }),
    ...(required ? { required: true } : {}),
    ...(type === 'choice' ? { options: optionsOf(options) } : {}),
    ...(type === 'decimal' ? { maxScale: 2 } : {}),
    ...(type === 'date' && inMaterialPeriod ? { inMaterialRange: true } : {}),
    ...(type === 'attachment' ? { maxCount: files ?? FILES } : {}),
  }
}

/** whether a field asks for just what another would, whatever either is known by */
const asks = (one: FormField, other: FormField): boolean => {
  const said = ({ id: _id, key: _key, options, ...rest }: FormField) => ({
    ...rest,
    options: options?.map(({ label }) => label),
  })
  return isDeepStrictEqual(said(one), said(other))
}

const withFields = (question: Question, patch: Patch, was: Question, say: Say): Question => {
  const { addFields = [], changeFields = [], removeFields = [] } = patch
  if (!addFields.length && !changeFields.length && !removeFields.length) return question
  const linked = linkedIn(question.scoring)
  let fields = [...question.fields]
  const at = (id: string) => fields.findIndex((field) => fieldId(field) === id)
  for (const id of removeFields) {
    const place = at(id)
    if (linked.has(id)) say('field-of-the-score', { field: fields[place]?.label })
    else if (place >= 0) fields.splice(place, 1)
    // one that went with what it stated is gone as was asked
    else if (!was.fields.some((field) => fieldId(field) === id)) say('no-such-field', { id })
  }
  for (const { id, label, required, hint, options, files, inMaterialPeriod } of changeFields) {
    const field = fields[at(id)]
    if (!field) {
      say('no-such-field', { id })
      continue
    }
    if (options && (linked.has(id) || field.type !== 'choice')) {
      say(linked.has(id) ? 'field-of-the-score' : 'not-a-choice', { field: field.label })
      continue
    }
    const { description: _description, required: _required, ...rest } = field
    const words = hint === undefined ? (field.description ?? '') : hint.trim()
    fields[at(id)] = {
      ...rest,
      ...(label === undefined ? {} : { label }),
      ...(words === '' ? {} : { description: words }),
      ...((required ?? field.required) ? { required: true } : {}),
      ...(options ? { options: optionsOf(options, field.options) } : {}),
      ...(field.type === 'attachment' && files !== undefined ? { maxCount: files } : {}),
      ...(field.type === 'date' && inMaterialPeriod !== undefined
        ? { inMaterialRange: inMaterialPeriod }
        : {}),
    }
  }
  for (const given of addFields) {
    const same = fields.findIndex((field) => field.label.trim() === given.label)
    const there = fields[same]
    if (there && linked.has(fieldId(there))) {
      // the score asks for it already; how to fill it in is still worth keeping
      if (given.hint?.trim()) fields[same] = { ...there, description: given.hint.trim() }
      continue
    }
    if (given.type === 'choice' && !given.options?.length) {
      say('options-missing', { field: given.label })
      continue
    }
    const field = fieldFrom(given, namesIn([...question.fields, ...fields]))
    if (there) {
      if (!asks(there, field)) say('asked-twice', { field: given.label })
      continue
    }
    const last = fields.findLastIndex(
      (one) => one.type !== 'attachment' && !linked.has(fieldId(one)),
    )
    fields.splice(field.type === 'attachment' ? fields.length : last + 1, 0, field)
  }
  const left = new Set(fields.map(fieldId))
  return { ...question, fields, listed: question.listed.filter((id) => left.has(id)) }
}

// ---- what an entry is worth --------------------------------------------------

/** one thing the arithmetic has to be told about an entry */
interface Asked {
  readonly key: string
  readonly title: string
  readonly schema: AtomicSchema
  /** how it is to be on this question, as far as anybody says so */
  readonly said?: Input | undefined
}

/**
 * The field an entry states it in: of its kind and within its bounds, under
 * the words and the name of the one that was there. One of another kind is
 * another field, whatever it is called.
 */
const fieldFor = (
  { title, schema, key, said }: Asked,
  held: FormField | undefined,
  linked: boolean,
  taken: ReadonlySet<string>,
): FormField => {
  const type = kindOf(schema)
  const stays = linked && held?.type === type
  const id = stays ? fieldId(held) : named('f', taken, 'asked', key, title, type)
  const base: FormField = {
    id,
    key: stays ? held.key : id,
    type,
    label: said?.name ?? held?.label ?? title,
    ...(held?.description === undefined ? {} : { description: held.description }),
    ...(!stays || held.required ? { required: true } : {}),
  }
  switch (type) {
    case 'text': {
      const { minLength, maxLength, pattern } = schema as TextSchema
      return { ...base, ...present({ minLength, maxLength, pattern }) }
    }
    case 'integer': {
      const { minimum, maximum } = schema as IntegerSchema
      return {
        ...base,
        ...(minimum > Number.MIN_SAFE_INTEGER ? { min: minimum } : {}),
        ...(maximum < Number.MAX_SAFE_INTEGER ? { max: maximum } : {}),
      }
    }
    case 'decimal': {
      const bounds = schema as DecimalSchema
      return {
        ...base,
        maxScale: bounds[MAX_SCALE],
        ...present({ min: bounds[DECIMAL_MINIMUM], max: bounds[DECIMAL_MAXIMUM] }),
      }
    }
    case 'choice': {
      const choice = schema as ChoiceSchema
      const had = stays ? (held.options ?? []) : []
      return {
        ...base,
        options: choice.enum.map((value) => ({
          id: had.find((option) => option.value === value)?.id ?? value,
          value,
          label: choiceLabel(choice, value, ''),
        })),
      }
    }
    case 'date': {
      const bounds = schema as DateSchema
      return {
        ...base,
        ...present({
          min: bounds[DATE_MINIMUM],
          max: bounds[DATE_MAXIMUM],
          inMaterialRange: bounds[IN_MATERIAL_RANGE],
        }),
      }
    }
    case 'boolean':
      return base
  }
}

/** what a reviewer may choose from, over the options there are now */
const narrowed = (
  refinement: AtomicSchema | null,
  before: AtomicSchema | undefined,
  now: AtomicSchema,
): AtomicSchema | null => {
  if (refinement === null || !('enum' in refinement) || !('enum' in now)) return refinement
  if (isDeepStrictEqual(before, now)) return refinement
  const left = refinement.enum.filter((value) => now.enum.includes(value))
  const all = before && 'enum' in before ? before.enum : now.enum
  return left.length === 0 || all.every((value) => refinement.enum.includes(value))
    ? null
    : { ...refinement, enum: left }
}

/**
 * The question scored by this. What the arithmetic asked for before and
 * still does stays as it was set, but for what is said of it now; what is
 * new is stated by whoever files and determined by a reviewer; and a field
 * that was only there for something no longer asked for goes with it.
 */
const seated = (
  question: Question,
  calculator: Scoring['calculator'],
  asked: readonly Asked[],
  say: Say,
  /** the ones that are the same for every entry; what was fixed stays so without it */
  settings?: Readonly<Record<string, unknown>>,
  before: Readonly<Record<string, AtomicSchema>> = {},
): Question => {
  const { sources: sourced, aggregator } = question.scoring
  const linked = linkedIn(question.scoring)
  const fields = [...question.fields]
  const sources: Record<string, Source> = {}
  for (const one of asked) {
    const { key, title, schema, said = {} } = one
    const held = own(sourced, key)
    if (settings ? Object.hasOwn(settings, key) : held?.kind === 'constant') {
      sources[key] = settings ? { kind: 'constant', value: settings[key] } : held!
      continue
    }
    const was = held?.kind === 'recognition' ? held : undefined
    const at = fields.findIndex((field) =>
      was
        ? fieldId(field) === was.fieldId
        : field.label.trim() === (said.name ?? title) && !linked.has(fieldId(field)),
    )
    // what was narrowed for a value of another kind says nothing of this one
    const had = was?.refinement && kindOf(was.refinement) === kindOf(schema) ? was.refinement : null
    const refinement = keptWithin(schema, narrowed(had, own(before, key), schema), said)
    if (refinement === undefined) {
      say('limits-do-not-fit', { input: key, ...limitsOf(schema) })
      continue
    }
    const known = (stays: boolean) => ({
      kind: 'recognition' as const,
      id: stays ? was!.id : null,
      label: said.name ?? (stays ? was!.label : title),
      refinement,
    })
    // left to the reviewer: as is said now, or as somebody set it up
    if (said.asked === false || (said.asked === undefined && was && at < 0)) {
      sources[key] = { ...known(was !== undefined), fieldId: null }
      continue
    }
    const field = fieldFor(
      { ...one, schema: refinement ?? schema },
      fields[at],
      was !== undefined,
      namesIn(question.fields),
    )
    const id = fieldId(field)
    sources[key] = { ...known(was !== undefined && (at < 0 || id === was.fieldId)), fieldId: id }
    if (at < 0) fields.splice(beforeFiles(fields), 0, field)
    else fields[at] = field
  }
  const scoring: Scoring = { calculator, aggregator, sources }
  const left = linkedIn(scoring)
  const { stored: _stored, ...as } = question.scoring
  const next = fields.filter((field) => !linked.has(fieldId(field)) || left.has(fieldId(field)))
  if (isDeepStrictEqual(as, scoring) && isDeepStrictEqual(next, question.fields)) return question
  const kept = new Set(next.map(fieldId))
  return {
    ...question,
    scoring,
    fields: next,
    listed: question.listed.filter((id) => kept.has(id)),
  }
}

/** an amount in the spelling scoring takes, or the one it had where it is the same */
const spelled = (amount: number, was: string | undefined): string => {
  const words = canonicalDecimal(String(amount)) ?? String(amount)
  return was !== undefined && canonicalDecimal(was) === words ? was : words
}
/** whether scoring can keep this amount as it is */
export const isAmount = (amount: number): boolean => {
  const words = canonicalDecimal(String(amount))
  return words !== null && /^-?\d{1,8}(?:\.\d{1,4})?$/.test(words)
}

const tableFrom = (
  { conditions, amounts }: NonNullable<Score['table']>,
  was: ScoreTable | null,
): ScoreTable => {
  const keys = new Set(was?.axes.map(({ key }) => key))
  const axes = conditions.map(({ name, options }) => {
    const held = was?.axes.find(({ title }) => title.trim() === name)
    const key = held?.key ?? named('c', keys, 'condition', name)
    keys.add(key)
    const values = new Set(held?.options.map(({ value }) => value))
    return {
      key,
      title: name,
      options: options.map((label) => {
        const option = held?.options.find((one) => one.label.trim() === label)
        const value = option?.value ?? named('o', values, 'option', name, label)
        values.add(value)
        return { value, label }
      }),
    }
  })
  // which cell of the earlier table one of this is, by what picks it
  const cell = (axis: number, option: number): number => {
    const { key, options } = axes[axis] ?? {}
    if (key === undefined) return was?.axes[axis] ? -1 : 0
    const held = was?.axes[axis]
    return held?.key === key
      ? held.options.findIndex(({ value }) => value === options![option]?.value)
      : -1
  }
  return {
    axes,
    amounts: amounts.map((row, down) =>
      row.map((amount, across) => spelled(amount, was?.amounts[cell(0, down)]?.[cell(1, across)])),
    ),
  }
}

const repeated = (words: readonly string[]): string | undefined =>
  words.find((word, at) => words.indexOf(word) !== at)

/** whether these words make a table, said by what they would have to be */
const isTable = ({ conditions, amounts }: NonNullable<Score['table']>, say: Say): boolean => {
  const [rows, columns] = conditions
  if (!rows || conditions.length > 2) {
    say('one-or-two-conditions', { given: conditions.length })
    return false
  }
  const twice = repeated(conditions.map(({ name }) => name))
  if (twice !== undefined) say('condition-repeated', { condition: twice })
  let sound = twice === undefined
  for (const { name, options } of conditions) {
    const again = repeated(options)
    if (options.length && again === undefined) continue
    sound = false
    say(again === undefined ? 'options-missing' : 'option-repeated', {
      condition: name,
      ...(again === undefined ? {} : { option: again }),
    })
  }
  const [down, across] = [rows.options.length, columns?.options.length ?? 1]
  if (down > TABLE_ROWS_MOST || across > TABLE_COLUMNS_MOST) {
    say('table-too-large', { rows: TABLE_ROWS_MOST, columns: TABLE_COLUMNS_MOST })
    return false
  }
  if (amounts.length !== down || amounts.some((row) => row.length !== across)) {
    say('amounts-do-not-fit', {
      rows: down,
      amountsPerRow: across,
      given: amounts.map((row) => row.length),
    })
    return false
  }
  const odd = amounts.flat().filter((amount) => !isAmount(amount))
  if (odd.length) say('not-an-amount', { amounts: odd })
  return sound && !odd.length
}

/** a fixed input as the arithmetic takes it: a decimal in words, a choice by its value */
const settingOf = (schema: AtomicSchema, value: string | number | boolean): unknown => {
  const kind = kindOf(schema)
  if (kind === 'decimal') return typeof value === 'number' ? String(value) : value
  if (kind !== 'choice' || typeof value !== 'string') return value
  const { enum: values } = schema as ChoiceSchema
  return values.includes(value)
    ? value
    : (values.find((one) => choiceLabel(schema as ChoiceSchema, one, '') === value) ?? value)
}

const scored = (question: Question, score: Score, { formula }: Grounds, say: Say): Question => {
  const { calculator } = question.scoring
  const { fixed, table } = score
  if ([fixed, table, score.formula].filter((way) => way !== undefined).length !== 1) {
    say('one-way-of-scoring')
    return question
  }
  if (fixed !== undefined) {
    if (!isAmount(fixed)) say('not-an-amount', { amounts: [fixed] })
    const { value } = (calculator.config ?? {}) as { value?: unknown }
    const was = calculator.ref === FIXED_REF && typeof value === 'string' ? value : undefined
    return seated(question, { ref: FIXED_REF, config: { value: spelled(fixed, was) } }, [], say)
  }
  if (table !== undefined) {
    if (!isTable(table, say)) return question
    const was = calculator.ref === LOOKUP_REF ? tableOf(calculator.config) : null
    const next = tableFrom(table, was)
    const left = tableIssues(next)
    if (left.length) {
      say('not-a-table', { reasons: left.map(({ code }) => code) })
      return question
    }
    const { properties } = tableInputSchema(next)
    return seated(
      question,
      { ref: LOOKUP_REF, config: next },
      next.axes.map(({ key, title }, at) => ({
        key,
        title,
        schema: properties[key]!,
        said: { asked: table.conditions[at]!.asked },
      })),
      say,
      undefined,
      was ? tableInputSchema(was).properties : {},
    )
  }
  // why there is none was said where it was looked for
  if (!formula) return question
  const { properties } = formula.inputSchema
  const { settings: given = {}, inputs = {} } = score.formula ?? {}
  const unknown = Object.keys({ ...given, ...inputs }).filter(
    (key) => !Object.hasOwn(properties, key),
  )
  if (unknown.length) {
    say('no-such-input', { given: unknown, inputs: Object.keys(properties) })
    return question
  }
  const both = Object.keys(inputs).filter((key) => Object.hasOwn(given, key))
  if (both.length) say('fixed-and-determined', { inputs: both })
  return seated(
    question,
    formula.calculator,
    inputOrder(formula.inputSchema).map((key) => ({
      key,
      title: displayTitle(properties[key]!, key, ''),
      schema: properties[key]!,
      said: own(inputs, key),
    })),
    say,
    Object.fromEntries(
      Object.entries(given).map(([key, value]) => [key, settingOf(properties[key]!, value)]),
    ),
  )
}

// ---- who files, how many count, who reviews ------------------------------------

const CHANNELS: Readonly<Record<FiledBy, Question['channels']>> = {
  participants: ['participant'],
  staff: ['administrative'],
  both: ['participant', 'administrative'],
  nobody: [],
}
export const filedBy = ({ itemType, channels }: Question): FiledBy =>
  itemType === GRANTED
    ? 'nobody'
    : channels.length > 1
      ? 'both'
      : channels[0] === 'administrative'
        ? 'staff'
        : 'participants'

/** how many entries count, the highest; null where another kind of rule says so */
export const countedOf = ({ aggregator: { ref, config } }: Scoring): number | null => {
  const { n } = (config ?? {}) as { n?: unknown }
  return ref === 'sum@1' ? 0 : ref === 'max@1' ? 1 : ref === 'top-n-sum@1' ? Number(n) : null
}

const withCounts = (question: Question, { entries, counted }: Patch): Question => {
  const { scoring } = question
  const most = entries === undefined ? question.most : entries === 0 ? null : entries
  // the three highest of at most three are all of them
  const wanted = counted !== undefined && most !== null && counted >= most ? 0 : counted
  const aggregator =
    wanted === undefined || counted === countedOf(scoring)
      ? scoring.aggregator
      : wanted === 0
        ? SUM
        : wanted === 1
          ? { ref: 'max@1', config: {} }
          : { ref: 'top-n-sum@1', config: { n: wanted } }
  return { ...question, most, scoring: { ...scoring, aggregator } }
}

const reviewed = (question: Question, review: ReviewPolicy | 'none'): Question => {
  if (review === 'none') return { ...question, review }
  const had = question.review === 'none' ? { normal: [], escalation: [] } : question.review
  const taken = new Set([...had.normal, ...had.escalation].map(({ id }) => id))
  return {
    ...question,
    review: ownSteps(review, had, ({ label = '' }, route, at) => {
      const id = named('s', taken, 'step', route, at, label)
      taken.add(id)
      return id
    }),
  }
}

/** a question everybody is given: there is nothing to file and nobody to check it */
const granted = (question: Question): Question => ({
  ...question,
  channels: [],
  most: 1,
  fields: [],
  listed: [],
  review: 'none',
  scoring: { ...question.scoring, aggregator: SUM },
})

/** a question with everything a change says, and nothing else, different */
export const changed = (was: Question, patch: Patch, grounds: Grounds): Composed => {
  const problems: Problem[] = []
  const say: Say = (problem, detail) => problems.push({ problem, ...detail })
  let next: Question = {
    ...was,
    title: patch.title ?? was.title,
    groupId: patch.groupId ?? was.groupId,
    description: patch.description?.trim() ?? was.description,
    basis: grounds.basis ?? was.basis,
  }
  if (patch.filedBy !== undefined && patch.filedBy !== filedBy(was)) {
    const channels = CHANNELS[patch.filedBy]
    next = { ...next, channels, itemType: channels.length ? FILED : GRANTED }
  }
  if (patch.score) next = scored(next, patch.score, grounds, say)
  next = withCounts(withFields(next, patch, was, say), patch)
  if (grounds.review) next = reviewed(next, grounds.review)
  const { itemType, channels, review, scoring } = next
  if (itemType === GRANTED) {
    if (scoring.calculator.ref !== FIXED_REF) say('fixed-amount-only')
    if (patch.addFields?.length) say('nothing-to-file')
    return { question: granted(next), problems }
  }
  if (review !== 'none' && review.normal.length && channels.includes('administrative'))
    if (!review.escalation.length) say('escalation-needed')
  return { question: next, problems }
}

export const composed = (
  { title, groupId, fields, ...rest }: Proposal,
  grounds: Grounds,
): Composed => changed(blank(title, groupId), { ...rest, addFields: fields }, grounds)
