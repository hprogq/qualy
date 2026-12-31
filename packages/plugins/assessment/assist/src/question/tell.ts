import { isDeepStrictEqual } from 'node:util'
import {
  canonicalDecimal,
  choiceLabel,
  displayTitle,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
} from '@qualy/value-schema'
import type { ScoringFormula } from '@qualy/plugin-assessment-formula/plugin'
import { FIXED_REF, type ItemFrame, type PolicyStage } from '@qualy/plugin-assessment/plugin'
import { LOOKUP_REF, tableInputSchema, tableOf } from '@qualy/plugin-assessment/score-table'
import type {
  DeterminedFacts,
  Difference,
  FieldFacts,
  QuestionFacts,
  ScoreFacts,
  StepFacts,
} from '../item-card.ts'
import { countedOf, filedBy } from './compose.ts'
import type { Input, SaidCounts, SaidQuestion } from './language.ts'
import { ownLimits } from './limits.ts'
import { fieldId, type FormField, type Question } from './question.ts'

// A question said by the names people know: for the card somebody decides
// on, and for a model, which is told no more than the card would show.

/** what the ids in a question are called in its round */
export interface Names {
  /** the way to a group, from below the outermost one */
  readonly group: (id: string) => readonly string[]
  readonly role: (id: string) => string | undefined
  readonly unit: (id: string) => string | undefined
}

export const namesOf = ({
  groups,
  roles,
  orgTypes,
}: Pick<ItemFrame, 'groups' | 'roles' | 'orgTypes'>): Names => {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const wayTo = (id: string): readonly string[] => {
    const group = byId.get(id)
    if (!group) return []
    const above = group.parentGroupId === null ? [] : wayTo(group.parentGroupId)
    return [...above, group.name]
  }
  const role = new Map(roles.map(({ id, name }) => [id, name]))
  const unit = new Map(orgTypes.map(({ id, name }) => [id, name]))
  return {
    group: (id) => {
      const way = wayTo(id)
      return way.length > 1 ? way.slice(1) : way
    },
    role: (id) => role.get(id),
    unit: (id) => unit.get(id),
  }
}

const settingWords = (schema: AtomicSchema, value: unknown): string | boolean =>
  typeof value === 'boolean'
    ? value
    : kindOf(schema) === 'choice'
      ? choiceLabel(schema as ChoiceSchema, String(value), '')
      : String(value)

const scoreOf = (
  { scoring: { calculator, sources } }: Question,
  formula: ScoringFormula | null,
): ScoreFacts => {
  const { ref, config } = calculator
  if (ref === FIXED_REF) {
    const { value } = (config ?? {}) as { value?: unknown }
    const amount = canonicalDecimal(String(value ?? ''))
    return amount === null ? { by: 'other' } : { by: 'fixed', amount }
  }
  const table = ref === LOOKUP_REF ? tableOf(config) : null
  if (table)
    return {
      by: 'table',
      conditions: table.axes.map(({ title, options }) => ({
        name: title.trim(),
        options: options.map(({ label }) => label.trim()),
      })),
      amounts: table.amounts.map((row) => row.map((amount) => canonicalDecimal(amount) ?? amount)),
    }
  if (!formula) return { by: 'other' }
  const { properties } = formula.parameters
  return {
    by: 'formula',
    name: formula.name,
    version: formula.versionNo,
    settings: inputOrder(formula.parameters).flatMap((key) => {
      const source = Object.hasOwn(sources, key) ? sources[key] : undefined
      const schema = properties[key]!
      return source?.kind === 'constant'
        ? [{ name: displayTitle(schema, key, ''), value: settingWords(schema, source.value) }]
        : []
    }),
  }
}

/** what the arithmetic of a question has to be told, where that is known here */
const inputsOf = (
  { scoring: { calculator } }: Question,
  formula: ScoringFormula | null,
): readonly { readonly key: string; readonly schema: AtomicSchema }[] => {
  const table = calculator.ref === LOOKUP_REF ? tableOf(calculator.config) : null
  const input = table ? tableInputSchema(table) : formula?.parameters
  return input ? inputOrder(input).map((key) => ({ key, schema: input.properties[key]! })) : []
}

const determinedOf = (
  question: Question,
  formula: ScoringFormula | null,
): readonly DeterminedFacts[] =>
  inputsOf(question, formula).flatMap(({ key, schema }) => {
    const { sources } = question.scoring
    const source = Object.hasOwn(sources, key) ? sources[key] : undefined
    return source?.kind === 'recognition'
      ? [
          {
            id: key,
            name: source.label.trim() || displayTitle(schema, key, ''),
            ...ownLimits(source.refinement, schema),
            asked: source.fieldId !== null,
          },
        ]
      : []
  })

const fieldFacts = (field: FormField, conditions: ReadonlySet<string>): FieldFacts => ({
  id: fieldId(field),
  label: field.label,
  type: field.type,
  required: field.required === true,
  hint: field.description ?? null,
  options: (field.options ?? []).flatMap(({ label, enabled }) =>
    enabled === false ? [] : [label],
  ),
  files: field.type === 'attachment' ? (field.maxCount ?? 1) : null,
  inMaterialPeriod: field.inMaterialRange === true,
  condition: conditions.has(fieldId(field)),
})

const stepFacts =
  (names: Names, escalation: boolean) =>
  ({ label = '', selector, quorum }: PolicyStage): StepFacts => {
    const roles = selector.kind === 'roleAt' ? selector.roleIds : [selector.roleId]
    return {
      name: label.trim(),
      who: roles.flatMap((id) => names.role(id) ?? []),
      at: selector.kind === 'roleAt' ? (names.unit(selector.nodeTypeId) ?? '') : null,
      all: escalation && quorum.type === 'all',
    }
  }

export const factsOf = (
  question: Question,
  names: Names,
  formula: ScoringFormula | null,
): QuestionFacts => {
  const { review, scoring } = question
  const conditions = new Set(
    Object.values(scoring.sources).flatMap((source) =>
      source.kind === 'recognition' && source.fieldId !== null ? [source.fieldId] : [],
    ),
  )
  return {
    title: question.title,
    group: names.group(question.groupId),
    filedBy: filedBy(question),
    entries: question.most,
    counted: countedOf(scoring),
    description: question.description || null,
    basis: question.basis || null,
    score: scoreOf(question, formula),
    determined: determinedOf(question, formula),
    fields: question.fields.map((field) => fieldFacts(field, conditions)),
    review:
      review === 'none'
        ? null
        : {
            steps: review.normal.map(stepFacts(names, false)),
            escalation: review.escalation.map(stepFacts(names, true)),
          },
  }
}

// ---- for a model ---------------------------------------------------------------

const saidStep = ({ name, who, at, all }: StepFacts) => ({
  name,
  role: who,
  ...(at === null ? {} : { at }),
  ...(all ? { all } : {}),
})
export const saidReview = (review: QuestionFacts['review']): SaidQuestion['review'] =>
  review
    ? {
        steps: review.steps.map(saidStep),
        ...(review.escalation.length ? { escalation: review.escalation.map(saidStep) } : {}),
      }
    : { none: true }

/** what is not as the formula has it, for an input determined entry by entry */
const saidInput = (
  { id, name, least, most, asked }: DeterminedFacts,
  { parameters: { properties } }: ScoringFormula,
): Input => ({
  ...(name === displayTitle(properties[id]!, id, '') ? {} : { name }),
  ...(least === null ? {} : { least: Number(least) }),
  ...(most === null ? {} : { most: Number(most) }),
  ...(asked ? {} : { asked }),
})

const saidScore = (
  { score, determined }: QuestionFacts,
  { scoring: { sources } }: Question,
  formula: ScoringFormula | null,
): SaidQuestion['score'] => {
  if (score.by === 'fixed') return { fixed: Number(score.amount) }
  if (score.by === 'table')
    return {
      table: {
        conditions: score.conditions.map((condition, at) => ({
          ...condition,
          ...(determined[at]?.asked === false ? { asked: false } : {}),
        })),
        amounts: score.amounts.map((row) => row.map(Number)),
      },
    }
  if (score.by === 'other' || !formula) return {}
  // by the names its source gives them, which is how one is set again
  const settings = Object.entries(sources).flatMap(([key, source]) =>
    source.kind === 'constant' ? [[key, source.value as string | number | boolean] as const] : [],
  )
  const called = settings.flatMap(([key]) => {
    const title = displayTitle(formula.parameters.properties[key]!, key, '')
    return title === key ? [] : [[key, title] as const]
  })
  const inputs = determined.flatMap((one) => {
    const said = saidInput(one, formula)
    return Object.keys(said).length ? [[one.id, said] as const] : []
  })
  return {
    formula: {
      functionId: formula.functionId,
      name: formula.name,
      version: formula.versionNo,
      ...(formula.description ? { about: formula.description } : {}),
      ...(settings.length ? { settings: Object.fromEntries(settings) } : {}),
      ...(called.length ? { called: Object.fromEntries(called) } : {}),
      ...(inputs.length ? { inputs: Object.fromEntries(inputs) } : {}),
    },
  }
}

/** a question in the words a model would propose one in, with what it goes by */
/** how many entries somebody may have, and how many of them count */
export const saidCounts = (
  most: number | null,
  counted: number | null,
): typeof SaidCounts.Type => ({
  entries: most ?? 0,
  ...(counted === null ? {} : { counted }),
})

export const saidOf = (
  { itemId, version, state }: Pick<SaidQuestion, 'itemId' | 'version' | 'state'>,
  question: Question,
  facts: QuestionFacts,
  formula: ScoringFormula | null,
): SaidQuestion => ({
  itemId,
  version,
  state,
  title: facts.title,
  groupId: question.groupId,
  filedBy: facts.filedBy,
  ...saidCounts(facts.entries, facts.counted),
  ...(facts.description === null ? {} : { description: facts.description }),
  ...(facts.basis === null ? {} : { basis: facts.basis }),
  score: saidScore(facts, question, formula),
  fields: facts.fields.map(
    ({ id, label, type, required, hint, options, files, inMaterialPeriod, condition }) => ({
      id,
      label,
      type,
      required,
      ...(hint === null ? {} : { hint }),
      // the ones of a condition are the score's to say
      ...(options.length && !condition ? { options } : {}),
      ...(files === null ? {} : { files }),
      ...(inMaterialPeriod ? { inMaterialPeriod } : {}),
      ...(condition ? { ofScore: true } : {}),
    }),
  ),
  review: saidReview(facts.review),
})

// ---- what a change comes to -------------------------------------------------------

/** past this many cells the rest are counted rather than said */
const CELLS_SAID = 12

type Table = Extract<ScoreFacts, { by: 'table' }>
const cellsOf = ({ conditions, amounts }: Table) =>
  new Map(
    amounts.flatMap((row, down) =>
      row.map((amount, across) => {
        const column = conditions[1]?.options[across]
        const where = [conditions[0]!.options[down]!, ...(column === undefined ? [] : [column])]
        return [JSON.stringify(where), { where, amount }] as const
      }),
    ),
  )

const scoreDifferences = (was: ScoreFacts, now: ScoreFacts): readonly Difference[] => {
  if (isDeepStrictEqual(was, now)) return []
  if (was.by === 'fixed' && now.by === 'fixed')
    return [{ of: 'amount', where: [], was: was.amount, now: now.amount }]
  const names = ({ conditions }: Table) => conditions.map(({ name }) => name)
  if (was.by !== 'table' || now.by !== 'table' || !isDeepStrictEqual(names(was), names(now)))
    return [{ of: 'score', was, now }]
  const [before, after] = [cellsOf(was), cellsOf(now)]
  const cells = [...new Map([...after, ...before])].flatMap(([key, { where }]) => {
    const [had, has] = [before.get(key)?.amount ?? null, after.get(key)?.amount ?? null]
    return had === has ? [] : [{ of: 'amount' as const, where, was: had, now: has }]
  })
  // nothing but the order of its rows or columns
  return cells.length ? cells : [{ of: 'score', was, now }]
}

/** what is determined otherwise, or determined where nothing else on the card says so */
const determinedDifferences = (
  was: readonly DeterminedFacts[],
  now: readonly DeterminedFacts[],
): readonly Difference[] =>
  now.flatMap((one): readonly Difference[] => {
    const before = was.find(({ id }) => id === one.id) ?? null
    const plain = one.asked && one.least === null && one.most === null
    return (before ? isDeepStrictEqual(before, one) : plain)
      ? []
      : [{ of: 'determined', was: before, now: one }]
  })

const fieldDifferences = (
  was: readonly FieldFacts[],
  now: readonly FieldFacts[],
): readonly Difference[] => {
  // what a condition may be is said with the score
  const compared = (field: FieldFacts) => (field.condition ? { ...field, options: [] } : field)
  return [
    ...now.flatMap((field): readonly Difference[] => {
      const before = was.find(({ id }) => id === field.id)
      if (!before) return [{ of: 'field', was: null, now: field }]
      return isDeepStrictEqual(compared(before), compared(field))
        ? []
        : [{ of: 'field', was: before, now: field }]
    }),
    ...was
      .filter(({ id }) => !now.some((field) => field.id === id))
      .map((field): Difference => ({ of: 'field', was: field, now: null })),
  ]
}

/** everything that is not what it was, in the order the form has it */
export const differencesOf = (
  was: QuestionFacts,
  now: QuestionFacts,
): { readonly differences: readonly Difference[]; readonly more: number } => {
  const words = (of: 'title' | 'description' | 'basis'): readonly Difference[] =>
    was[of] === now[of] ? [] : [{ of, was: was[of], now: now[of] }]
  const number = (of: 'entries' | 'counted'): readonly Difference[] =>
    was[of] === now[of] ? [] : [{ of, was: was[of], now: now[of] }]
  const route = (of: 'steps' | 'escalation'): readonly Difference[] => {
    const [had, has] = [was.review?.[of] ?? null, now.review?.[of] ?? null]
    return isDeepStrictEqual(had, has) ? [] : [{ of, was: had, now: has }]
  }
  const score = scoreDifferences(was.score, now.score)
  // one more than fits is said rather than counted as one more
  const fits = score.length <= CELLS_SAID + 1
  return {
    differences: [
      ...words('title'),
      ...(isDeepStrictEqual(was.group, now.group)
        ? []
        : [{ of: 'group' as const, was: was.group, now: now.group }]),
      ...(was.filedBy === now.filedBy
        ? []
        : [{ of: 'filedBy' as const, was: was.filedBy, now: now.filedBy }]),
      ...words('description'),
      ...words('basis'),
      ...(fits ? score : score.slice(0, CELLS_SAID)),
      ...determinedDifferences(was.determined, now.determined),
      ...number('entries'),
      ...number('counted'),
      ...fieldDifferences(was.fields, now.fields),
      ...route('steps'),
      ...route('escalation'),
    ],
    more: fits ? 0 : score.length - CELLS_SAID,
  }
}
