import { choiceLabel, type ChoiceSchema, kindOf } from '@qualy/value-schema'
import { MAX_STAGES_PER_ROUTE } from '../../../../api/limits.ts'
import { tableIn } from '../../table/scoring.ts'
import { constantProblemOf, FORM_ISSUES } from './checks.ts'
import type { EditorProblem } from './problem.ts'
import { parameterSchemaOf, parameterTitle } from './schema.ts'
import { type Contract, type Draft, own, type ScoringDraft } from './shape.ts'

// The server's reasons, put where the things they are about are drawn.
//
// Every issue carries a path into the configuration that was submitted. The
// path is read back into the draft it was written from - the parameter, the
// determination, the field, the step - so that what the server found wrong
// is said in the very slot a local check would have used, in the same
// sentence where the two agree. What cannot be placed is not dropped: it is
// returned apart, for the screen to say on its own.

/** one thing the server found, as it says it */
export interface ServerIssue {
  readonly path: string
  readonly reason: string
  readonly handle?: string
  /** how many claims it is about, when it is about claims */
  readonly count?: number
  /** the values it is about, where there are any to name */
  readonly values?: readonly string[]
}

/**
 * What a determination already holds, and so may not be narrowed away from:
 * values somebody has determined, and values a round still open may settle on.
 */
export interface Standing {
  readonly recognitionId: string
  readonly records: number
  readonly openRounds: number
  readonly determined: readonly string[]
  readonly pending: readonly string[]
}

/** why a claim that already stands would not fit what is being composed */
const STRANDS: Readonly<Record<string, string>> = {
  'strands-determined-value': 'recognition-strands-value',
  'strands-determination-missing': 'recognition-strands-missing',
  'strands-open-round': 'recognition-strands-round',
  'strands-determination-removed': 'recognition-strands-removed',
}

interface Submitted {
  readonly draft: Draft
  readonly contract: Contract | null
  readonly locale: string
  /** the names other plugins keep something of it under */
  readonly parts?: readonly string[]
}

type Calculated = Extract<ScoringDraft, { method: 'calculated' }>

export const problemsFromIssues = ({
  issues,
  ...submitted
}: Submitted & { readonly issues: readonly ServerIssue[] }): {
  readonly placed: readonly EditorProblem[]
  readonly loose: readonly { path: string; reason: string }[]
} => {
  const placed: EditorProblem[] = [...strandedClaims(submitted, issues)]
  const loose: { path: string; reason: string }[] = []
  for (const issue of issues) {
    if (issue.reason === 'strands-existing-recognition') continue
    const found = PLACES.map((place) => place(submitted, issue)).find((one) => one !== undefined)
    if (found === 'unsaid') continue
    if (found === undefined || found === 'nowhere') {
      loose.push({ path: issue.path, reason: issue.reason })
    } else {
      placed.push({ ...found, tone: 'error', reason: issue.reason })
    }
  }
  return { placed, loose }
}

/** where a reason is said; nothing when the path is not this part's, `nowhere` when it is and there is no such place, and `unsaid` where it says nothing new */
type Place = (
  submitted: Submitted,
  issue: ServerIssue,
) => Omit<EditorProblem, 'tone' | 'reason'> | 'nowhere' | 'unsaid' | undefined

const calculatedIn = ({ draft }: Submitted): Calculated | null =>
  draft.scoring.method === 'calculated' ? draft.scoring : null

/**
 * Claims named one by one say nothing a screen can use; they are counted
 * only when nothing said which determination they hang on.
 */
const strandedClaims = (
  submitted: Submitted,
  issues: readonly ServerIssue[],
): readonly EditorProblem[] => {
  const count = issues.filter(({ reason }) => reason === 'strands-existing-recognition').length
  if (count === 0 || issues.some(({ reason }) => STRANDS[reason] !== undefined)) return []
  const determinations = Object.keys(calculatedIn(submitted)?.recognitions ?? {})
  return [
    {
      block: determinations.length > 0 ? 'recognitions' : 'parameters',
      code: 'recognition-strands',
      tone: 'error',
      reason: 'strands-existing-recognition',
      values: { count },
    },
  ]
}

/** the row a determination is set on, or nothing when the composition has it no longer */
const determinationRow = (submitted: Submitted, handle: string | undefined) => {
  const recognition =
    handle === undefined ? undefined : calculatedIn(submitted)?.recognitions[handle]
  if (handle === undefined || recognition === undefined) return undefined
  // where filing takes effect at once there is no list of determinations:
  // the field IS the determination, so that is the row the fault is on
  const { mode, fields } = submitted.draft
  const filed =
    mode === 'direct' ? fields.find((field) => field.id === recognition.fieldId) : undefined
  return filed === undefined
    ? ({
        block: 'recognitions',
        entity: { kind: 'recognition', handle },
        subject: recognition.label.trim(),
      } as const)
    : ({
        block: 'form',
        entity: { kind: 'field', key: filed.key },
        subject: filed.label.trim(),
      } as const)
}

/** the words determined values go by, under the parameter their determination feeds */
const valueWords = (
  submitted: Submitted,
  handle: string | undefined,
  values: readonly string[],
): string => {
  const { contract, locale } = submitted
  const bindings = calculatedIn(submitted)?.bindings ?? {}
  const parameter =
    handle === undefined
      ? undefined
      : Object.entries(bindings).find(
          ([, binding]) => binding.kind === 'recognition' && binding.handle === handle,
        )?.[0]
  const schema = parameter === undefined ? undefined : parameterSchemaOf(contract, parameter)
  const named = values.map((value) =>
    schema !== undefined && kindOf(schema) === 'choice'
      ? choiceLabel(schema as ChoiceSchema, value, locale)
      : value,
  )
  return new Intl.ListFormat(locale, { style: 'short', type: 'conjunction' }).format(named)
}

const ofBinding: Place = (submitted, { path, reason }) => {
  const scoring = calculatedIn(submitted)
  const parameter = /^scoringConfig\.bindings\.(.+)$/.exec(path)?.[1]
  if (parameter === undefined || scoring === null) return undefined
  const { contract, locale } = submitted
  const about = {
    block: 'parameters',
    entity: { kind: 'parameter', parameter },
    subject: parameterTitle(contract, parameter, locale),
  } as const
  const schema = parameterSchemaOf(contract, parameter)
  if (reason.startsWith('constant-') && schema !== undefined) {
    return { ...about, ...constantProblemOf(schema, reason.slice('constant-'.length)) }
  }
  if (reason === 'binding-missing' || reason === 'recognition-unknown') {
    return { ...about, code: 'parameter-unset' }
  }
  if (reason.startsWith('refinement-') || reason.startsWith('recognition-')) {
    const binding = own(scoring.bindings, parameter)
    const row = determinationRow(
      submitted,
      binding?.kind === 'recognition' ? binding.handle : undefined,
    )
    if (row !== undefined) {
      const code = reason === 'recognition-reused' ? 'recognition-reused' : 'refinement-widens'
      return { ...row, code }
    }
  }
  return {
    ...about,
    code: reason === 'binding-unknown-parameter' ? 'binding-orphan' : 'parameter-refused',
  }
}

const DETERMINATION_CODES: Readonly<Record<string, string>> = {
  'recognition-unattainable': 'recognition-unattainable',
  'default-field-unknown': 'link-field-missing',
  'default-field-not-guaranteed': 'link-not-guaranteed',
  'recognition-unbound': 'recognition-unbound',
}

const ofDetermination: Place = (submitted, issue): ReturnType<Place> => {
  const { path, reason } = issue
  const byId = /^scoringConfig\.recognitions\.([^.[\]]+)$/.exec(path)?.[1]
  const byIndex = /^scoringConfig\.recognitions\[(\d+)\]/.exec(path)?.[1]
  if (byId === undefined && byIndex === undefined) return undefined
  const recognitions = calculatedIn(submitted)?.recognitions ?? {}
  const handles = Object.keys(recognitions)
  const handle =
    issue.handle ??
    (byId === undefined
      ? handles[Number(byIndex)]
      : handles.find((one) => one === byId || recognitions[one]?.id === byId))
  const row = determinationRow(submitted, handle)
  const strands = STRANDS[reason]
  if (strands !== undefined) {
    const count = issue.count ?? 1
    // a determination the composition no longer has cannot be pointed at:
    // it is said over the parameters, where it was taken away
    if (reason === 'strands-determination-removed' || row === undefined) {
      return { block: 'parameters', code: 'recognition-strands-removed', values: { count } }
    }
    const names = valueWords(submitted, handle, issue.values ?? [])
    const fresh = handle !== undefined && recognitions[handle]?.id === null
    const code =
      strands === 'recognition-strands-value' && names === ''
        ? 'recognition-strands'
        : strands === 'recognition-strands-round' && fresh
          ? 'recognition-strands-round-new'
          : strands
    return { ...row, code, values: { count, names } }
  }
  if (row === undefined) return 'nowhere'
  // A form with something unfinished in it is not read at all, and then every
  // link into it is said to lead nowhere. Whether the field is there is seen
  // here, and what is unfinished is said where it is.
  const linked = handle === undefined ? null : recognitions[handle]?.fieldId
  if (reason === 'default-field-unknown' && submitted.draft.fields.some(({ id }) => id === linked))
    return 'unsaid'
  return {
    ...row,
    code:
      DETERMINATION_CODES[reason] ??
      (reason.startsWith('default-')
        ? 'link-mismatch'
        : reason.startsWith('refinement-')
          ? 'refinement-widens'
          : 'recognition-refused'),
  }
}

const FIELD_CODES: Readonly<Record<string, string>> = {
  ...FORM_ISSUES,
  'field-unnamed': 'field-unnamed',
  'field-type-change-requires-new-id': 'field-retyped',
}

const ofField: Place = ({ draft: { fields } }, { path, reason }) => {
  const byIndex = /^formConfig\.fields\[(\d+)\]/.exec(path)?.[1]
  const byKey = /^formConfig\.fields\.([^.[\]]+)$/.exec(path)?.[1]
  const field =
    byIndex !== undefined ? fields[Number(byIndex)] : fields.find(({ key }) => key === byKey)
  if (field === undefined) return undefined
  return {
    block: 'form',
    code: FIELD_CODES[reason] ?? 'field-invalid',
    entity: { kind: 'field', key: field.key },
    subject: field.label.trim(),
  }
}

const STEP_CODES: Readonly<Record<string, string>> = {
  'policy-label-invalid': 'stage-unnamed',
  'policy-node-type-required': 'stage-unset',
  'policy-roles-required': 'stage-unset',
  'policy-role-required': 'stage-unset',
}

const ofStep: Place = ({ draft }, { path, reason }) => {
  const [, chain, index] =
    /^reviewPolicy\.(normal|escalation)\.stages\[(\d+)\](?:\.(.+))?$/.exec(path) ?? []
  const stage = draft.stages.filter((one) => one.chain === chain)[Number(index)]
  if (stage === undefined) return undefined
  return {
    block: stage.chain === 'normal' ? 'review' : 'escalation',
    code:
      STEP_CODES[reason] ?? (reason.startsWith('policy-quorum') ? 'stage-quorum' : 'stage-refused'),
    entity: { kind: 'stage', key: stage.key },
    subject: stage.label.trim(),
  }
}

const ofRoute: Place = (_, { path, reason }) => {
  if (!path.startsWith('reviewPolicy')) return undefined
  // said on the route it is about, not always on the first one
  const route = /^reviewPolicy\.(normal|escalation)\b/.exec(path)?.[1]
  const block = route === 'escalation' ? 'escalation' : 'review'
  if (path === 'reviewPolicy.normal.stages' && reason === 'policy-stages-required') {
    return { block, code: 'stages-required' }
  }
  if (path === 'reviewPolicy.escalation.stages' && reason === 'policy-escalation-required') {
    return { block, code: 'escalation-required' }
  }
  return reason === 'policy-stages-too-many' && route !== undefined
    ? { block, code: 'stages-too-many', values: { max: MAX_STAGES_PER_ROUTE } }
    : { block, code: 'policy-refused' }
}

/** the plugin that something refused is kept by, and where in that it is */
export const partIssue = (path: string, parts: readonly string[]) => {
  const part = parts.find((key) => path.startsWith(`parts.${key}.`))
  return part === undefined ? undefined : { part, at: path.slice(`parts.${part}.`.length) }
}

/** what exactly is wrong with it, whoever keeps it says where it stands */
const ofPart: Place = ({ parts = [] }, { path }) => {
  const found = partIssue(path, parts)
  return found && { block: 'basis', code: 'part-refused', entity: { kind: 'part', ...found } }
}

/** everything that is one setting, or refused as a whole */
const ofSetting: Place = ({ draft }, { path, reason }) => {
  if (path === 'entryChannels') {
    const frozen = reason === 'entry-channels-frozen'
    return { block: 'channels', code: frozen ? 'channels-frozen' : 'channels-required' }
  }
  if (path === 'scoreGroupId') return { block: 'group', code: 'group-gone' }
  if (path === 'itemType') {
    const frozen = reason === 'item-type-frozen'
    return { block: 'mode', code: frozen ? 'mode-frozen' : 'mode-unavailable' }
  }
  if (path.startsWith('displayConfig.entrySummary')) {
    return { block: 'summary', code: 'summary-invalid' }
  }
  if (path.startsWith('scoringConfig.aggregator') || path.startsWith('aggregator')) {
    return { block: 'counts', code: 'folding-refused' }
  }
  const nobody = reason === 'recognition-without-determiner'
  if (path.startsWith('scoringConfig.recognitions')) {
    return {
      block: 'recognitions',
      code: nobody ? 'recognition-in-automatic' : 'recognitions-refused',
    }
  }
  if (path.startsWith('scoringConfig.bindings')) {
    return { block: 'parameters', code: 'parameters-refused' }
  }
  if (path.startsWith('scoringConfig') || path.startsWith('calculator')) {
    return {
      block: tableIn(draft.scoring) === null ? 'method' : 'table',
      code:
        reason === 'calculator-not-installed'
          ? 'calculator-gone'
          : nobody
            ? 'recognition-in-automatic'
            : 'calculator-refused',
    }
  }
  // the whole form, or a configuration too large to keep - which only the
  // form can make it, since every other part is capped where it is typed
  if (path === 'formConfig' || path === 'formConfig.fields' || path === 'config') {
    return { block: 'form', code: 'form-refused' }
  }
  return undefined
}

/** the first that knows the path has it */
const PLACES: readonly Place[] = [
  ofBinding,
  ofDetermination,
  ofField,
  ofStep,
  ofRoute,
  ofPart,
  ofSetting,
]
