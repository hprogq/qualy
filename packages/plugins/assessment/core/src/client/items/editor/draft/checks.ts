import {
  assignmentPlan,
  type AtomicKind,
  type AtomicSchema,
  type ChoiceSchema,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  displayTitle,
  inputOrder,
  kindOf,
  MAX_SCALE,
  normalizeAtomicSchema,
} from '@qualy/value-schema'
import { checkField, draftFromValue } from '@qualy/web-value-form/model'
import { MAX_ENTRIES_PER_ITEM, MAX_STAGES_PER_ROUTE } from '../../../../api/limits.ts'
import type { StageDraft } from '../../StageSheet.tsx'
import type { ItemOptions } from '../../options.ts'
import { tableIn, tableProblems } from '../../table/scoring.ts'
import type { EditorProblem } from './problem.ts'
import { attachmentLimitsHold, fieldSchemaOf, parameterSchemaOf } from './schema.ts'
import {
  type Contract,
  type Draft,
  type FieldDraft,
  linkOf,
  own,
  type ScoringDraft,
} from './shape.ts'
import { stagesOn } from './writing.ts'

// What the screen itself finds wrong with a draft as it is typed.

/** whether a field as typed can be added or kept */
export const fieldComplete = (field: FieldDraft): boolean =>
  field.label.trim() !== '' &&
  (field.type !== 'choice' ||
    (field.options.some((one) => one.enabled) &&
      field.options.every((one) => !one.enabled || one.label.trim() !== '')))

/** whether a step says who reviews and where; its name is judged apart */
export const stageSettled = (stage: StageDraft, options: ItemOptions): boolean =>
  stage.kind === 'roleAt'
    ? stage.nodeTypeId !== '' && options.roles.some((role) => stage.roleIds.includes(role.id))
    : options.roles.some((role) => role.id === stage.roleId)

/**
 * What stops one step from standing in a chain, one reason per control.
 *
 * The same judgment the panel makes before it lets a step in and the list
 * makes of a step that is already stored, so a step is never complete in one
 * place and wanting in the other.
 */
export const stageIssuesOf = (
  stage: StageDraft,
  options: ItemOptions,
): readonly ('label' | 'level' | 'roles' | 'role')[] => [
  ...(stage.label.trim() === '' ? (['label'] as const) : []),
  ...(stage.kind === 'roleAt' && stage.nodeTypeId === '' ? (['level'] as const) : []),
  ...(stage.kind === 'roleAt' && !options.roles.some((role) => stage.roleIds.includes(role.id))
    ? (['roles'] as const)
    : []),
  ...(stage.kind === 'nearestRole' && !options.roles.some((role) => role.id === stage.roleId)
    ? (['role'] as const)
    : []),
]

/** whether a narrowing still fits inside what the parameter admits */
export const narrowingFits = (
  refinement: AtomicSchema | null,
  parameter: AtomicSchema,
): boolean => {
  if (refinement === null) return true
  try {
    return (
      assignmentPlan(normalizeAtomicSchema(refinement), normalizeAtomicSchema(parameter)).kind ===
      'direct'
    )
  } catch {
    return false
  }
}

/** a bound typed in a box: blank, or a number that fits the parameter */
export const boundProblem = (
  kind: AtomicKind,
  side: 'min' | 'max',
  typed: string,
  parameter: AtomicSchema,
): 'unreadable' | 'widens' | 'inverted' | null => {
  const text = typed.trim()
  if (text === '') return null
  if (kind === 'integer') {
    if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text))) return 'unreadable'
    const source = parameter as { minimum: number; maximum: number }
    const value = Number(text)
    if (side === 'min' ? value < source.minimum : value > source.maximum) return 'widens'
    return null
  }
  if (kind === 'decimal') {
    if (!/^-?\d+(\.\d+)?$/.test(text)) return 'unreadable'
    const source = parameter as { [DECIMAL_MINIMUM]?: string; [DECIMAL_MAXIMUM]?: string }
    const value = Number(text)
    const low = source[DECIMAL_MINIMUM]
    const high = source[DECIMAL_MAXIMUM]
    if (side === 'min' && low !== undefined && value < Number(low)) return 'widens'
    if (side === 'max' && high !== undefined && value > Number(high)) return 'widens'
    return null
  }
  if (kind === 'date') {
    // the parameter itself draws no window, so a date can only be unreadable
    // or inverted; "widens" has nothing to widen past
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'unreadable'
    return null
  }
  if (kind === 'text') {
    if (!/^\d+$/.test(text)) return 'unreadable'
    const source = parameter as { minLength?: number; maxLength?: number }
    const value = Number(text)
    if (side === 'min' && value < (source.minLength ?? 0)) return 'widens'
    if (side === 'max' && source.maxLength !== undefined && value > source.maxLength)
      return 'widens'
    return null
  }
  return null
}

/** the two ends a number may lie between, as a schema states them */
const rangeOf = (schema: AtomicSchema): { min?: string; max?: string; scale?: number } => {
  const kind = kindOf(schema)
  if (kind === 'integer') {
    const { minimum, maximum } = schema as { minimum: number; maximum: number }
    return {
      ...(minimum > Number.MIN_SAFE_INTEGER ? { min: String(minimum) } : {}),
      ...(maximum < Number.MAX_SAFE_INTEGER ? { max: String(maximum) } : {}),
    }
  }
  if (kind === 'decimal') {
    const held = schema as {
      [MAX_SCALE]: number
      [DECIMAL_MINIMUM]?: string
      [DECIMAL_MAXIMUM]?: string
    }
    return {
      ...(held[DECIMAL_MINIMUM] === undefined ? {} : { min: held[DECIMAL_MINIMUM] }),
      ...(held[DECIMAL_MAXIMUM] === undefined ? {} : { max: held[DECIMAL_MAXIMUM] }),
      scale: held[MAX_SCALE],
    }
  }
  if (kind === 'text') {
    const held = schema as { minLength?: number; maxLength?: number }
    return {
      ...(held.minLength === undefined ? {} : { min: String(held.minLength) }),
      ...(held.maxLength === undefined ? {} : { max: String(held.maxLength) }),
    }
  }
  return {}
}

/**
 * What is wrong with a fixed value, as a code and the numbers its sentence
 * needs. The reason words are the value layer's own - the same ones the
 * server's compiler reports with a `constant-` in front - so a value judged
 * here and a value judged there land on one sentence.
 */
export const constantProblemOf = (
  schema: AtomicSchema,
  reason: string,
): { code: string; values?: Record<string, string | number> } => {
  const range = rangeOf(schema)
  switch (reason) {
    case 'required':
      return { code: 'constant-required' }
    case 'not-an-integer':
      return { code: 'constant-not-integer' }
    case 'not-a-decimal':
    case 'format':
      return { code: kindOf(schema) === 'date' ? 'constant-not-date' : 'constant-not-number' }
    case 'minimum':
    case 'maximum':
    case DECIMAL_MINIMUM:
    case DECIMAL_MAXIMUM:
      if (range.min !== undefined && range.max !== undefined) {
        return { code: 'constant-out-of-range', values: { min: range.min, max: range.max } }
      }
      return range.min !== undefined
        ? { code: 'constant-below-min', values: { min: range.min } }
        : { code: 'constant-above-max', values: { max: range.max ?? '' } }
    case MAX_SCALE:
      return { code: 'constant-scale', values: { scale: range.scale ?? 0 } }
    case 'minLength':
      return { code: 'constant-too-short', values: { min: range.min ?? '' } }
    case 'maxLength':
      return { code: 'constant-too-long', values: { max: range.max ?? '' } }
    case 'enum':
      return { code: 'constant-not-offered' }
    case 'pattern':
      return { code: 'constant-pattern' }
    default:
      return { code: 'constant-invalid' }
  }
}

interface Checked {
  readonly draft: Draft
  readonly options: ItemOptions
  readonly contract: Contract | null
  /** the contract could not be read at all: a refusal or an outage */
  readonly contractRefused: boolean
  readonly locale: string
}

/** everything the screen finds wrong, in the order the form asks for it */
export const problemsOf = (input: Checked): readonly EditorProblem[] => [
  ...basicsProblems(input.draft),
  ...formProblems(input),
  ...scoringProblems(input),
  ...routeProblems(input),
  ...countProblems(input.draft),
]

const basicsProblems = (draft: Draft): readonly EditorProblem[] => [
  ...when(draft.title.trim() === '', {
    block: 'basics',
    code: 'title-required',
    tone: 'pending',
  }),
  ...when(draft.scoreGroupId === '', {
    block: 'basics',
    code: 'group-required',
    tone: 'pending',
  }),
  ...when(draft.mode !== 'automatic' && !draft.participant && !draft.administrative, {
    block: 'channels',
    code: 'channels-required',
    tone: 'pending',
  }),
]

const when = (wrong: boolean, problem: EditorProblem): readonly EditorProblem[] =>
  wrong ? [problem] : []

/**
 * A condition of a score table is called and offers what the table says.
 * What the table has not said yet is said to be missing there, once, and
 * not again of everything that goes by it.
 */
const unsaidIn = (scoring: ScoringDraft) => {
  const axes = tableIn(scoring)?.axes
  const axisOf = (parameter: string | undefined) => axes?.find((axis) => axis.key === parameter)
  return {
    name: (parameter: string | undefined): boolean => axisOf(parameter)?.title.trim() === '',
    options: (parameter: string): boolean =>
      axisOf(parameter)?.options.every((option) => option.label.trim() === '') === true,
  }
}

/** the fields of the form, one thing said of each at most */
const formProblems = ({ draft, contract }: Checked): readonly EditorProblem[] => {
  const unsaid = unsaidIn(draft.scoring)
  const found = new Map<string, EditorProblem>()
  const say = (field: FieldDraft, code: string, reason?: string) =>
    found.set(field.key, {
      block: 'form',
      code,
      entity: { kind: 'field', key: field.key },
      subject: field.label.trim(),
      tone: 'error',
      ...(reason === undefined ? {} : { reason }),
    })
  for (const field of draft.mode === 'automatic' ? [] : draft.fields) {
    const link = linkOf(draft, contract, field.id)
    if (field.label.trim() === '') {
      if (!unsaid.name(link?.parameter)) say(field, 'field-unnamed')
      continue
    }
    const fault = fieldFault(field, link !== undefined)
    if (fault !== null) say(field, fault)
  }
  // the server's own reading of the form, where it differs from the pen's:
  // a date window the round cannot hold, say
  for (const { path, reason } of contract?.form.issues ?? []) {
    const at = /^formConfig\.fields\[(\d+)\]$/.exec(path)
    const field = at === null ? undefined : draft.fields[Number(at[1])]
    if (field === undefined || reason === 'field-unnamed' || found.has(field.key)) continue
    say(field, FORM_ISSUES[reason] ?? 'field-invalid', reason)
  }
  return [...found.values()]
}

/** the server's reasons about a field that have a sentence of their own */
export const FORM_ISSUES: Readonly<Record<string, string>> = {
  'date-window-empty': 'field-date-window',
  'field-duplicate': 'field-duplicate',
}

/** the first thing wrong with a field that has a name */
const fieldFault = (field: FieldDraft, linked: boolean): string | null => {
  if (field.type === 'attachment') return attachmentLimitsHold(field) ? null : 'field-invalid'
  // what a linked field takes is the determination's to say; its own list and
  // bounds are not what a participant will see
  if (linked) return null
  if (field.type === 'choice') {
    const offered = field.options.filter(({ enabled }) => enabled).map(({ label }) => label.trim())
    if (offered.length === 0) return 'field-options'
    if (offered.includes('')) return 'field-option-unnamed'
    if (new Set(offered).size < offered.length) return 'field-option-duplicate'
  }
  if ((field.type === 'integer' || field.type === 'decimal') && inverted(field.min, field.max)) {
    return 'field-range-inverted'
  }
  if (field.type === 'text' && inverted(field.minLength, field.maxLength)) {
    return 'field-range-inverted'
  }
  const schema = fieldSchemaOf(field)
  try {
    if (schema !== null) normalizeAtomicSchema(schema)
    return null
  } catch {
    return 'field-invalid'
  }
}

const inverted = (low: string, high: string): boolean =>
  low.trim() !== '' && high.trim() !== '' && Number(low) > Number(high)

const scoringProblems = (input: Checked): readonly EditorProblem[] => {
  const { contract } = input
  const { scoring, fixedValue } = input.draft
  if (scoring.method === 'fixed') {
    const amount = fixedValue.trim()
    return amount === ''
      ? [{ block: 'method', code: 'fixed-value-required', tone: 'pending' }]
      : when(!/^-?\d+(\.\d+)?$/.test(amount), {
          block: 'method',
          code: 'fixed-value-invalid',
          tone: 'error',
        })
  }
  if (scoring.method !== 'calculated') return []
  if (!scoring.configured) {
    return [{ block: 'method', code: 'calculator-unset', tone: 'pending' }]
  }
  if (contract === null) {
    return when(input.contractRefused, { block: 'method', code: 'contract-refused', tone: 'error' })
  }
  const table = tableIn(scoring)
  return [
    ...(table === null ? [] : tableProblems(table)),
    ...inputOrder(contract.inputSchema).flatMap((parameter) =>
      parameterProblems(input, contract, scoring, parameter),
    ),
    ...Object.keys(scoring.bindings)
      .filter((parameter) => !Object.hasOwn(contract.inputSchema.properties, parameter))
      .sort()
      .map((parameter): EditorProblem => ({
        block: 'parameters',
        code: 'binding-orphan',
        entity: { kind: 'parameter', parameter },
        subject: parameter,
        tone: 'error',
      })),
  ]
}

/** what the arithmetic takes in one place: a fixed value, or a determination */
const parameterProblems = (
  { draft, locale }: Checked,
  contract: Contract,
  scoring: Extract<ScoringDraft, { method: 'calculated' }>,
  parameter: string,
): readonly EditorProblem[] => {
  const unsaid = unsaidIn(scoring)
  const schema = parameterSchemaOf(contract, parameter)!
  const about = {
    block: 'parameters',
    entity: { kind: 'parameter', parameter },
    subject: displayTitle(schema, parameter, locale),
  } as const
  const unset: EditorProblem = { ...about, code: 'parameter-unset', tone: 'pending' }
  const binding = own(scoring.bindings, parameter)
  if (binding === undefined) return [unset]
  if (binding.kind === 'constant') {
    if (unsaid.options(parameter)) return []
    // judged whole: a value the formula would refuse is refused here,
    // with the range the refusal is about, rather than at the save
    const typed = binding.draft ?? draftFromValue(schema, binding.value)
    const reason = checkField(schema, typed)
    // one not given yet waits; one that does not fit is wrong
    const tone = reason === 'required' ? 'pending' : 'error'
    return reason === undefined ? [] : [{ ...about, ...constantProblemOf(schema, reason), tone }]
  }
  const recognition = own(scoring.recognitions, binding.handle)
  if (recognition === undefined) return [unset]
  if (draft.mode === 'automatic') {
    return [{ ...about, code: 'recognition-in-automatic', tone: 'error' }]
  }
  const { label, refinement, fieldId } = recognition
  const fact = {
    block: 'recognitions',
    entity: { kind: 'recognition', handle: binding.handle },
    subject: label,
  } as const
  const found: EditorProblem[] = []
  if (label.trim() === '' && !unsaid.name(parameter)) {
    found.push({ ...fact, code: 'recognition-unnamed', subject: about.subject, tone: 'error' })
  }
  // nothing to narrow until the table offers something
  if (!unsaid.options(parameter)) {
    if (!narrowingFits(refinement, schema)) {
      found.push({ ...fact, code: 'refinement-widens', tone: 'error' })
    } else if (
      kindOf(schema) === 'choice' &&
      refinement !== null &&
      (refinement as ChoiceSchema).enum.length === 0
    ) {
      found.push({ ...fact, code: 'refinement-empty', tone: 'error' })
    }
  }
  if (fieldId !== null && !draft.fields.some((field) => field.id === fieldId)) {
    found.push({ ...fact, code: 'link-field-missing', tone: 'error' })
  } else if (draft.mode === 'direct' && fieldId === null) {
    found.push({ ...fact, code: 'recognition-unlinked', tone: 'pending' })
  }
  return found
}

/** the two ways through review, and every step on them */
const routeProblems = ({ draft, options }: Checked): readonly EditorProblem[] => {
  if (draft.mode !== 'review') return []
  const [normal, escalation] = [stagesOn(draft, 'normal'), stagesOn(draft, 'escalation')]
  const tooMany = (block: 'review' | 'escalation', route: readonly StageDraft[]) =>
    when(route.length > MAX_STAGES_PER_ROUTE, {
      block,
      code: 'stages-too-many',
      tone: 'error',
      values: { max: MAX_STAGES_PER_ROUTE },
    })
  const last = escalation.at(-1)
  return [
    // nothing staff record walks the ordinary route
    ...when(draft.participant && normal.length === 0, {
      block: 'review',
      code: 'stages-required',
      tone: 'pending',
    }),
    // a recorded fact is only ever contested on the escalation route, so a
    // question that records facts needs one (the save says the same)
    ...when(draft.administrative && escalation.length === 0, {
      block: 'escalation',
      code: 'escalation-required',
      tone: 'pending',
    }),
    ...draft.stages.flatMap((stage) => stepProblems(stage, options)),
    ...tooMany('review', normal),
    ...tooMany('escalation', escalation),
    // A panel hands its outcome on as an opinion, so it cannot be where the
    // escalation route ends (§32.66): the last voice has to be one voice.
    // Chosen there anyway - as the last step, or left last by a removal or a
    // move - it waits for the step after it rather than being changed.
    ...(last === undefined || last.participation !== 'all'
      ? []
      : [
          {
            block: 'escalation',
            code: 'stage-panel-last',
            entity: { kind: 'stage', key: last.key },
            subject: last.label.trim(),
            tone: 'pending',
          } satisfies EditorProblem,
        ]),
  ]
}

const stepProblems = (stage: StageDraft, options: ItemOptions): readonly EditorProblem[] => {
  const wanting = stageIssuesOf(stage, options)
  const about = {
    block: stage.chain === 'normal' ? 'review' : 'escalation',
    entity: { kind: 'stage', key: stage.key },
    tone: 'error',
  } as const
  return [
    ...when(wanting.includes('label'), { ...about, code: 'stage-unnamed' }),
    ...when(
      wanting.some((one) => one !== 'label'),
      { ...about, code: 'stage-unset', subject: stage.label.trim() },
    ),
  ]
}

const WHOLE = /^[1-9]\d*$/

/** how many times somebody may file, and how the claims add up */
const countProblems = ({ mode, maxEntries, folding, topN }: Draft): readonly EditorProblem[] => {
  if (mode === 'automatic') return []
  const most = maxEntries.trim()
  return [
    ...when(most !== '' && (!WHOLE.test(most) || Number(most) > MAX_ENTRIES_PER_ITEM), {
      block: 'counts',
      code: 'max-entries-invalid',
      tone: 'error',
      values: { max: MAX_ENTRIES_PER_ITEM },
    }),
    ...when(folding === 'top-n' && !WHOLE.test(topN.trim()), {
      block: 'counts',
      code: 'top-n-invalid',
      tone: 'error',
    }),
  ]
}
