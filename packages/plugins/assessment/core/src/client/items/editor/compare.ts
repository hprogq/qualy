import {
  choiceLabel,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
} from '@qualy/value-schema'

import { FIXED_REF } from '../../../scoring/configuration.ts'
import type { ScoreTable, TableAxis } from '../../../scoring/score-table.ts'
import { trimAmount } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import { own, type StageDraft } from './draft/shape.ts'
import { tableIn } from '../table/scoring.ts'
import { worthOf } from '../../../scoring/worth.ts'
import { admittedSchemaOf, parameterSchemaOf, parameterTitle } from './draft/schema.ts'
import type { SetupPart } from '../setup/parts.ts'
import { foldingOf, maxEntriesOf, stagesOn } from './draft/writing.ts'
import type {
  BindingDraft,
  Contract,
  Draft,
  FieldDraft,
  Mode,
  RecognitionDraft,
  ScoringDraft,
} from './draft/shape.ts'
import { calculatorOf, ownContract } from './reads.ts'
import { TYPE_LABEL, boundsWords, fieldBoundsWords, stepName } from './words.ts'
import { askedOf } from '../setup/flow/steps.ts'
import * as m from '#messages'

// What is different between two compositions of one question, setting by
// setting, in the words the form uses for each.
//
// The history of a question, what is unsaved in it and what somebody
// proposes to change in it are one question asked of three pairs, so all
// three are answered here. A thing is followed by its identity - a field by
// its id, a step by its key, a determination by the parameter it feeds - so
// a renamed field reads as renamed rather than as one gone and another come.

/** one thing that is not what it was */
export interface Change {
  /** the page it is set on */
  readonly part: SetupPart
  readonly kind: 'changed' | 'added' | 'removed'
  /** what changed, by the name the form gives it */
  readonly name: string
  /** what it said and what it says; absent where neither fits in words */
  readonly from?: string
  readonly to?: string
}

/** what the identities in a composition are called in this round */
export interface Naming {
  readonly locale: string
  /** the arithmetic of the later composition, which is what its parameters are called by */
  readonly contract: Contract | null
  /** a place a question counts in, by the way to it */
  readonly group: (id: string) => string
  /** a way of scoring, by what the choice of them calls it */
  readonly method: (ref: string) => string
  readonly options: ItemOptions
}

/** the pages in their order, which is the order anything is told in */
const PARTS: readonly SetupPart[] = ['basics', 'scoring', 'fields', 'review', 'basis']

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

const listed = (parts: readonly string[]): string =>
  parts.filter((one) => one !== '').join(m.items_listSeparator())

/** one setting of a thing, by the thing's name and the setting's */
const aspect = (name: string, what: string): string => m.items_changeAspect({ name, what })

const yesNo = (value: boolean): string => (value ? m.recognition_yes : m.recognition_no)()

/** a setting said in words before and after; words that were not there are come, not changed */
const said = (part: SetupPart, name: string, from: string, to: string): readonly Change[] =>
  from === to
    ? []
    : from === ''
      ? [{ part, kind: 'added', name, to }]
      : to === ''
        ? [{ part, kind: 'removed', name, from }]
        : [{ part, kind: 'changed', name, from, to }]

/** whether what two lists have in common is still in the same order */
const reordered = (was: readonly string[], now: readonly string[]): boolean => {
  const kept = (ids: readonly string[], other: readonly string[]) =>
    ids.filter((id) => other.includes(id)).join('\n')
  return kept(was, now) !== kept(now, was)
}

// ---- what a question is ---------------------------------------------------

const MODE_WORDS: Record<Mode, () => string> = {
  review: m.items_modeReview,
  direct: m.items_modeDirect,
  automatic: m.items_modeAutomatic,
}

const channelWords = (draft: Draft): string =>
  listed([
    draft.participant ? m.items_channelParticipant() : '',
    draft.administrative ? m.items_channelAdministrative() : '',
  ])

const basics = (was: Draft, now: Draft): readonly Change[] => [
  ...said('basics', m.setup_name(), was.title.trim(), now.title.trim()),
  ...said('basics', m.items_mode(), MODE_WORDS[was.mode](), MODE_WORDS[now.mode]()),
  // one granted to everybody has no way in, which its handling has said
  ...(was.mode === 'automatic' || now.mode === 'automatic'
    ? []
    : said('basics', m.items_channels(), channelWords(was), channelWords(now))),
  ...said('basics', m.items_fieldDescription(), was.description.trim(), now.description.trim()),
]

const basis = (was: Draft, now: Draft): readonly Change[] =>
  said('basis', m.items_basis(), was.basis.trim(), now.basis.trim())

// ---- what a record is worth -----------------------------------------------

const mostWords = (draft: Draft): string => {
  const most = maxEntriesOf(draft)
  if (most === null) return m.items_maxEntriesAny()
  // a number half typed is said as it is typed
  return Number.isInteger(most) ? m.items_entriesCount({ count: most }) : draft.maxEntries.trim()
}

const foldingWords = (draft: Draft): string => {
  const folding = foldingOf(draft)
  return folding.rule === 'max'
    ? m.items_foldingMax()
    : folding.rule === 'top-n'
      ? m.items_foldingTopNOf({ count: folding.n })
      : m.items_foldingSum()
}

const amountWords = (config: unknown): string => {
  const value = (config as { value?: unknown } | null)?.value
  const typed = value === undefined || value === null ? '' : String(value).trim()
  return typed === '' ? '' : m.items_ceilingAmount({ value: trimAmount(typed) })
}

/** a value fixed for a parameter, as the parameter's own kind reads it */
export const constantWords = (
  schema: AtomicSchema | undefined,
  binding: Extract<BindingDraft, { kind: 'constant' }>,
  locale: string,
): string => {
  const value: unknown = binding.draft ?? binding.value
  if (value === undefined || value === null || value === '') return ''
  const kind = schema === undefined ? undefined : kindOf(schema)
  if (kind === 'boolean') return yesNo(value === true || value === 'true')
  if (typeof value !== 'string') return typeof value === 'number' ? String(value) : yesNo(!!value)
  return kind === 'choice' ? choiceLabel(schema as ChoiceSchema, value, locale) : value
}

/** what one record comes to by a way of scoring that says so itself, from the least to the most */
const worthWords = (calculator: { ref: string; config: unknown }): string => {
  const worth = worthOf(calculator)
  if (worth === null) return ''
  const [min, max] = [trimAmount(worth.least), trimAmount(worth.most)]
  return m.items_ceilingAmount({ value: min === max ? max : m.items_rangeBetween({ min, max }) })
}

/** what one record is worth, in every way of scoring that has it to say */
const eachWords = (calculator: { ref: string; config: unknown }): string =>
  calculator.ref === FIXED_REF ? amountWords(calculator.config) : worthWords(calculator)

// ---- two score tables -------------------------------------------------------

/** past this many cells the rest are counted rather than said */
const CELLS_SAID = 12

const conditionNamed = (axis: TableAxis): string =>
  axis.title.trim() === '' ? m.items_conditionUnnamed() : axis.title.trim()

const optionsOf = (axis: TableAxis): string => listed(axis.options.map((one) => one.label.trim()))

/** every cell of a table, by the options that pick it, which stay when they are renamed */
const cellsOf = ({ axes, amounts }: ScoreTable) =>
  new Map(
    axes[0]!.options.flatMap((row, down) =>
      (axes[1]?.options ?? [null]).map((column, across) => [
        `${row.value}\n${column?.value ?? ''}`,
        {
          name: listed([row.label.trim(), column?.label.trim() ?? '']),
          amount: amounts[down]![across]!.trim(),
        },
      ]),
    ),
  )

/**
 * What one table says differently from another: its conditions, what each may
 * be, and the amounts, cell by cell for as many as can be read. Two tables
 * told apart by different things share no cell to compare.
 */
const tableChanges = (was: ScoreTable, now: ScoreTable): readonly Change[] => {
  const part = 'scoring' as const
  const before = new Map(was.axes.map((axis) => [axis.key, axis]))
  const gone = was.axes.filter((axis) => !now.axes.some((one) => one.key === axis.key))
  const conditions = [
    ...now.axes.flatMap((axis): readonly Change[] => {
      const old = before.get(axis.key)
      const name = conditionNamed(axis)
      return old === undefined
        ? [{ part, kind: 'added', name, to: optionsOf(axis) }]
        : [
            ...said(part, m.items_changeConditionName(), conditionNamed(old), name),
            ...said(part, aspect(name, m.items_options()), optionsOf(old), optionsOf(axis)),
          ]
    }),
    ...gone.map((axis) => ({
      part,
      kind: 'removed' as const,
      name: conditionNamed(axis),
      from: optionsOf(axis),
    })),
  ]
  if (gone.length > 0 || now.axes.length !== was.axes.length) {
    return [{ part, kind: 'changed', name: m.items_calculatorTable() }, ...conditions]
  }
  const amounts = (amount: string) =>
    amount === '' ? '' : m.items_ceilingAmount({ value: trimAmount(amount) })
  const old = cellsOf(was)
  const cells = [...cellsOf(now)].flatMap(([key, cell]) =>
    said(part, cell.name, amounts(old.get(key)?.amount ?? ''), amounts(cell.amount)),
  )
  const left = cells.length - CELLS_SAID
  return [
    ...conditions,
    // one line more than fits is said rather than counted as "one more"
    ...(left > 1
      ? [
          ...cells.slice(0, CELLS_SAID),
          { part, kind: 'changed' as const, name: m.items_changeMoreCells({ count: left }) },
        ]
      : cells),
  ]
}

type Calculated = Extract<ScoringDraft, { method: 'calculated' }>

const fieldNamed = (draft: Draft, id: string | null): string => {
  const field = draft.fields.find((one) => one.id === id)
  return field === undefined ? m.items_prefillNone() : labelOf(field)
}

/** what is set about one parameter: who says its value, and what they are held to */
const parameterChanges = (
  parameter: string,
  was: { draft: Draft; scoring: Calculated },
  now: { draft: Draft; scoring: Calculated },
  naming: Naming,
): readonly Change[] => {
  const { locale } = naming
  // a table says itself what its conditions are, in each version of it
  const contractOf = (scoring: Calculated) =>
    ownContract(scoring, m.items_conditionUnnamed()) ?? naming.contract
  const contract = contractOf(now.scoring)
  const schema = parameterSchemaOf(contract, parameter)
  const schemaThen = parameterSchemaOf(contractOf(was.scoring), parameter)
  const before = own(was.scoring.bindings, parameter)
  const after = own(now.scoring.bindings, parameter)
  // a rule nobody has the contract of any more is known by what its
  // determinations were called, and past that by its own name for them
  const labelled = (scoring: Calculated, binding: BindingDraft | undefined) =>
    binding?.kind === 'recognition' ? own(scoring.recognitions, binding.handle)?.label : undefined
  const called =
    schema === undefined
      ? (labelled(now.scoring, after) ?? labelled(was.scoring, before) ?? parameter)
      : parameterTitle(contract, parameter, locale)
  const name = (
    tableIn(now.scoring) === null ? m.items_changeOfParameter : m.items_changeOfCondition
  )({ name: called })
  const sourceOf = (
    draft: Draft,
    binding: BindingDraft | undefined,
    read: AtomicSchema | undefined,
  ): string => {
    if (binding === undefined) return ''
    if (binding.kind === 'recognition') {
      return (
        draft.mode === 'direct'
          ? m.setup_byParticipant
          : draft.participant || !draft.administrative
            ? m.setup_byReviewer
            : m.setup_byStaff
      )()
    }
    const value = constantWords(read, binding, locale)
    return value === '' ? '' : m.items_constantOf({ value })
  }
  if (before?.kind !== 'recognition' || after?.kind !== 'recognition') {
    // two fixed values are read as the values, not as the word for them twice
    return before?.kind === 'constant' && after?.kind === 'constant'
      ? said(
          'fields',
          name,
          constantWords(schemaThen, before, locale),
          constantWords(schema, after, locale),
        )
      : said(
          'fields',
          name,
          sourceOf(was.draft, before, schemaThen),
          sourceOf(now.draft, after, schema),
        )
  }
  const held = own(was.scoring.recognitions, before.handle)
  const holds = own(now.scoring.recognitions, after.handle)
  if (held === undefined || holds === undefined) return []
  // a table says itself what its conditions are called and may be, and what
  // goes by them has only followed
  const titled = (scoring: Calculated) =>
    tableIn(scoring)
      ?.axes.find((axis) => axis.key === parameter)
      ?.title.trim()
  const follows =
    titled(was.scoring) === held.label.trim() && titled(now.scoring) === holds.label.trim()
  /** what somebody determines goes by a name of its own */
  const judged = m.items_changeOfJudged({ name: holds.label.trim() || called })
  const rangeOf = (one: RecognitionDraft) =>
    schema === undefined && one.refinement === null
      ? ''
      : boundsWords(admittedSchemaOf(one, schema!), locale)
  return [
    ...said(
      'fields',
      name,
      sourceOf(was.draft, before, schemaThen),
      sourceOf(now.draft, after, schema),
    ),
    ...(follows
      ? []
      : said(
          'fields',
          aspect(name, m.items_changeJudgedName()),
          held.label.trim(),
          holds.label.trim(),
        )),
    ...(held.fieldId === holds.fieldId
      ? []
      : said(
          'fields',
          aspect(judged, m.items_changePrefill()),
          fieldNamed(was.draft, held.fieldId),
          fieldNamed(now.draft, holds.fieldId),
        )),
    ...(titled(now.scoring) === undefined
      ? said('fields', aspect(judged, m.items_range()), rangeOf(held), rangeOf(holds))
      : []),
    ...said(
      'fields',
      aspect(judged, m.items_recognitionDescription()),
      held.description.trim(),
      holds.description.trim(),
    ),
  ]
}

/** where a record counts, and how much of it can */
const placing = (was: Draft, now: Draft, naming: Naming): readonly Change[] => [
  ...(was.scoreGroupId === now.scoreGroupId
    ? []
    : said(
        'scoring',
        m.items_fieldGroup(),
        naming.group(was.scoreGroupId),
        naming.group(now.scoreGroupId),
      )),
  ...(was.mode === 'automatic' || now.mode === 'automatic'
    ? []
    : [
        ...said('scoring', m.items_fieldMax(), mostWords(was), mostWords(now)),
        ...said('scoring', m.setup_folding(), foldingWords(was), foldingWords(now)),
      ]),
]

const scoring = (was: Draft, now: Draft, naming: Naming): readonly Change[] => {
  const method = m.items_scoringMethod()
  // what a newer build wrote is carried, never read
  if (was.scoring.method === 'unsupported' || now.scoring.method === 'unsupported') {
    return [
      ...(same(was.scoring, now.scoring)
        ? []
        : [{ part: 'scoring', kind: 'changed', name: method } as const]),
      ...placing(was, now, naming),
    ]
  }
  const before = calculatorOf(was)
  const after = calculatorOf(now)
  const fixed = after.ref === FIXED_REF
  const each = (now.mode === 'automatic' ? m.items_changeEachPerson : m.items_structureColEach)()
  const [had, holds] = [tableIn(was.scoring), tableIn(now.scoring)]
  const tables = had !== null && holds !== null
  const parameters =
    fixed || was.scoring.method !== 'calculated' || now.scoring.method !== 'calculated'
      ? []
      : tables
        ? // a condition that came or went is said with the table
          holds.axes.flatMap(({ key }) => (had.axes.some((one) => one.key === key) ? [key] : []))
        : before.ref === after.ref && same(before.config, after.config)
          ? [
              ...new Set([
                ...(naming.contract === null ? [] : inputOrder(naming.contract.inputSchema)),
                ...Object.keys(now.scoring.bindings),
                ...Object.keys(was.scoring.bindings),
              ]),
            ]
          : []
  return [
    ...(before.ref !== after.ref
      ? said('scoring', method, naming.method(before.ref), naming.method(after.ref))
      : !fixed && !tables && !same(before.config, after.config)
        ? [{ part: 'scoring', kind: 'changed', name: method } as const]
        : []),
    // two tables are gone through cell by cell instead
    ...(fixed || before.ref !== after.ref
      ? said('scoring', each, eachWords(before), eachWords(after))
      : []),
    ...(tables ? tableChanges(had, holds) : []),
    ...parameters.flatMap((parameter) =>
      parameterChanges(
        parameter,
        { draft: was, scoring: was.scoring as Calculated },
        { draft: now, scoring: now.scoring as Calculated },
        naming,
      ),
    ),
    ...placing(was, now, naming),
  ]
}

// ---- what is asked ----------------------------------------------------------

const labelOf = (field: FieldDraft): string =>
  field.label.trim() === '' ? m.items_fieldUnnamed() : field.label.trim()

/** the fields a determination starts from, whose settings are said where it is set */
const linkedFields = (draft: Draft): ReadonlySet<string> =>
  new Set(
    draft.scoring.method === 'calculated'
      ? Object.values(draft.scoring.recognitions).flatMap((one) =>
          one.fieldId === null ? [] : [one.fieldId],
        )
      : [],
  )

const fieldChanges = (was: FieldDraft, now: FieldDraft, linked: boolean): readonly Change[] => {
  const name = m.items_changeOfField({ name: labelOf(now) })
  const need = (field: FieldDraft) => (field.required ? m.items_fieldRequired : m.items_optional)()
  if (was.type !== now.type) {
    return [
      ...said('fields', m.items_changeFieldName(), labelOf(was), labelOf(now)),
      ...said(
        'fields',
        aspect(name, m.items_fieldType()),
        TYPE_LABEL[was.type](),
        TYPE_LABEL[now.type](),
      ),
    ]
  }
  return [
    ...said('fields', m.items_changeFieldName(), labelOf(was), labelOf(now)),
    ...said('fields', aspect(name, m.items_changeNeed()), need(was), need(now)),
    ...(linked
      ? []
      : said(
          'fields',
          aspect(name, m.items_columnRequirement()),
          fieldBoundsWords(was),
          fieldBoundsWords(now),
        )),
    ...(now.type === 'attachment'
      ? said(
          'fields',
          aspect(name, m.items_fieldMaxSize()),
          was.maxSizeMb.trim(),
          now.maxSizeMb.trim(),
        )
      : []),
    ...(now.type === 'text'
      ? said('fields', aspect(name, m.items_fieldPattern()), was.pattern.trim(), now.pattern.trim())
      : []),
    ...(now.type === 'date'
      ? said(
          'fields',
          aspect(name, m.items_dateInRange()),
          yesNo(was.inMaterialRange),
          yesNo(now.inMaterialRange),
        )
      : []),
    ...said(
      'fields',
      aspect(name, m.items_fieldHint()),
      was.description.trim(),
      now.description.trim(),
    ),
  ]
}

const form = (was: Draft, now: Draft): readonly Change[] => {
  const before = new Map(was.fields.map((field) => [field.id, field]))
  const linkedThen = linkedFields(was)
  const linkedNow = linkedFields(now)
  const ids = (draft: Draft) => draft.fields.map((field) => field.id)
  const shown = (draft: Draft) =>
    draft.summaryFieldIds.length === 0
      ? m.items_summaryAuto()
      : listed(draft.summaryFieldIds.map((id) => fieldNamed(draft, id)))
  return [
    ...now.fields.flatMap((field): readonly Change[] => {
      const old = before.get(field.id)
      return old === undefined
        ? [
            {
              part: 'fields',
              kind: 'added',
              name: m.items_changeOfField({ name: labelOf(field) }),
              to: TYPE_LABEL[field.type](),
            },
          ]
        : fieldChanges(old, field, linkedThen.has(field.id) && linkedNow.has(field.id))
    }),
    ...was.fields.flatMap((field): readonly Change[] =>
      now.fields.some((one) => one.id === field.id)
        ? []
        : [
            {
              part: 'fields',
              kind: 'removed',
              name: m.items_changeOfField({ name: labelOf(field) }),
            },
          ],
    ),
    ...(reordered(ids(was), ids(now))
      ? [{ part: 'fields', kind: 'changed', name: m.items_changeFieldOrder() } as const]
      : []),
    ...(same(was.summaryFieldIds, now.summaryFieldIds)
      ? []
      : said('fields', m.items_summaryBlock(), shown(was), shown(now))),
  ]
}

// ---- who reviews it -----------------------------------------------------------

const route = (
  chain: 'review' | 'escalation',
  was: readonly StageDraft[],
  now: readonly StageDraft[],
  options: ItemOptions,
): readonly Change[] => {
  const part = 'review' as const
  const before = new Map(was.map((stage) => [stage.key, stage]))
  const named = (stage: StageDraft) =>
    (chain === 'review' ? m.items_changeOfStep : m.items_changeOfAgain)({ name: stepName(stage) })
  const takes = (stage: StageDraft): string => {
    const asked = askedOf(stage, options)
    return asked === null ? m.question_stepNobody() : `${asked.where}${listed(asked.roles)}`
  }
  const rule = (stage: StageDraft) =>
    (stage.participation === 'all' ? m.items_stageEveryone : m.items_stageAnyone)()
  return [
    ...now.flatMap((stage): readonly Change[] => {
      const name = named(stage)
      const old = before.get(stage.key)
      return old === undefined
        ? [{ part, kind: 'added', name, to: takes(stage) }]
        : [
            ...said(part, m.items_stageLabel(), stepName(old), stepName(stage)),
            ...said(part, aspect(name, m.items_changeReviewers()), takes(old), takes(stage)),
            ...(chain === 'escalation'
              ? said(part, aspect(name, m.items_stageParticipation()), rule(old), rule(stage))
              : []),
          ]
    }),
    ...was.flatMap((stage): readonly Change[] =>
      now.some((one) => one.key === stage.key)
        ? []
        : [{ part, kind: 'removed', name: named(stage) }],
    ),
    ...(reordered(
      was.map((stage) => stage.key),
      now.map((stage) => stage.key),
    )
      ? [
          {
            part,
            kind: 'changed',
            name: (chain === 'review' ? m.items_changeStepOrder : m.items_changeAgainOrder)(),
          } as const,
        ]
      : []),
  ]
}

/**
 * Everything `now` says differently from `was`, page by page as it is set there.
 *
 * A part the later composition no longer has - the form and the routes of a
 * question that became one granted to everybody - is not gone through line
 * by line: the change of its handling is what took it away, and says so.
 */
export const compareDrafts = (was: Draft, now: Draft, naming: Naming): readonly Change[] => {
  const steps = (draft: Draft, chain: StageDraft['chain']) =>
    draft.mode === 'review' ? stagesOn(draft, chain) : []
  const filed = was.mode === 'automatic' ? { ...was, fields: [], summaryFieldIds: [] } : was
  const changes: readonly Change[] = [
    ...basics(was, now),
    ...scoring(was, now, naming),
    ...basis(was, now),
    ...(now.mode === 'automatic' ? [] : form(filed, now)),
    ...(now.mode === 'review'
      ? [
          ...route('review', steps(was, 'normal'), steps(now, 'normal'), naming.options),
          ...route(
            'escalation',
            steps(was, 'escalation'),
            steps(now, 'escalation'),
            naming.options,
          ),
        ]
      : []),
  ]
  return PARTS.flatMap((part) => changes.filter((one) => one.part === part))
}
