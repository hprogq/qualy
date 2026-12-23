import {
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  IN_MATERIAL_RANGE,
  MAX_SCALE,
  assignmentPlan,
  choiceLabel,
  displayDescription,
  displayTitle,
  inputOrder,
  kindOf,
  normalizeAtomicSchema,
  type AtomicKind,
  type AtomicSchema,
  type ChoiceSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import {
  checkField,
  draftFromValue,
  materializeField,
  type FieldDraft as ValueDraft,
} from '@qualy/web-value-form/model'
import { MAX_ENTRIES_PER_ITEM, MAX_STAGES_PER_ROUTE } from '../../../api.ts'
import { SUMMARY_FIELDS_MOST, summaryFieldIdsOf } from '../../../entry/summary.ts'
import { readPolicy, type PolicyStage, type ReviewPolicy } from '../../../review/policy.ts'
import type { QuestionContent } from '../../../surfaces.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { StageDraft } from '../StageSheet.tsx'
import type { ItemOptions } from '../options.ts'
import { tableIn, tableProblems } from '../table/scoring.ts'

// One question as the editor holds it, and the two readings between that and
// what the api stores.
//
// The editor speaks three concepts and nothing else: how a record comes to
// be (the mode and the doors), what the arithmetic needs (parameters, each
// a fixed value or a determination), and what the form asks (fields, some
// of them the filing side of a determination). Everything the api stores -
// item types, review policies, recognitions, bindings, default field ids -
// is written from those three and read back into them, so a person composing
// a question never meets a stored concept they did not choose.
//
// The model is plain data and pure functions: nothing here renders, fetches
// or runs an effect, which is what lets the same reading be tested without a
// screen and reused by every panel of the editor.

/** how a question's records come to be */
export type Mode = 'review' | 'direct' | 'automatic'

export type FieldType =
  | 'text'
  | 'date'
  | 'integer'
  | 'decimal'
  | 'choice'
  | 'boolean'
  | 'attachment'

/** one option of a choice field; a person edits the label and nothing else */
export interface OptionDraft {
  id: string
  value: string
  label: string
  enabled: boolean
}

/**
 * One field as the editor holds it: every setting of every kind, flat, so
 * that changing a field's kind keeps what the kinds share and a consumer
 * never has to narrow a union to read a label.
 */
export interface FieldDraft {
  id: string
  key: string
  type: FieldType
  label: string
  description: string
  required: boolean
  minLength: string
  maxLength: string
  pattern: string
  min: string
  max: string
  /** date only: whether the answer must fall inside the round's material window */
  inMaterialRange: boolean
  maxScale: string
  options: OptionDraft[]
  maxCount: string
  maxSizeMb: string
  accept: string
}

/**
 * One determination the arithmetic will read.
 *
 * `id` is the server's identity once it has one and null while the fact is
 * still being composed - a new one is addressed by its handle until a save
 * mints it. `refinement` narrows what may be determined; null means exactly
 * what the parameter admits. `fieldId` names the form field whose filing is
 * the determination's starting point, when there is one, and `brought` says
 * that field came with the determination and has not been saved: it is the
 * determination's to take away again.
 */
export interface RecognitionDraft {
  id: string | null
  label: string
  description: string
  refinement: AtomicSchema | null
  fieldId: string | null
  brought?: boolean
}

/** what feeds one calculator parameter */
export type BindingDraft =
  | { kind: 'constant'; value: unknown; draft?: ValueDraft }
  | { kind: 'recognition'; handle: string }

/** what a condition of a score table was set to, from before it was taken out of the table */
export interface ConditionSeat {
  readonly binding: BindingDraft
  readonly recognition?: RecognitionDraft
  /** the field it started from, and the place that had on the form */
  readonly field?: FieldDraft
  readonly at?: number
}

/** the stored versioned language, carried whole */
export interface StoredScoringV2 {
  version: 2
  calculator: { ref: string; config: unknown }
  aggregator: { ref: string; config: unknown }
  recognitions: Record<
    string,
    { label: string; refinement: unknown; defaultFromFieldId: string | null }
  >
  bindings: Record<string, unknown>
}

export type ScoringDraft =
  /** the legacy language: a fixed amount, and nothing else */
  | { language: 'v1' }
  | {
      language: 'v2'
      /** what the server stored, byte for byte; null once this pen wrote it */
      original: StoredScoringV2 | null
      calculator: { ref: string; config: unknown }
      recognitions: Record<string, RecognitionDraft>
      bindings: Record<string, BindingDraft>
      touched: boolean
      /** whether the chosen calculator's own editor has produced a configuration yet */
      configured: boolean
      /** conditions taken out of a score table, for as long as they may still come back */
      aside?: Readonly<Record<string, ConditionSeat>>
    }
  /** a language written by a newer build: carried, never authored */
  | { language: 'unsupported'; original: unknown; version: unknown }

export interface Draft {
  title: string
  scoreGroupId: string
  description: string
  /** the clause of the rules this question scores by, word for word */
  basis: string
  maxEntries: string
  folding: 'sum' | 'max' | 'top-n'
  topN: string
  mode: Mode
  /** the two doors; both may stand open */
  participant: boolean
  administrative: boolean
  fields: FieldDraft[]
  summaryFieldIds: string[]
  fixedValue: string
  scoring: ScoringDraft
  stages: StageDraft[]
}

/** the calculator's contract as the server compiled it, once it has */
export interface Contract {
  readonly inputSchema: NormalizedInputSchema
  readonly outputSchema: AtomicSchema
  readonly form: {
    readonly valid: boolean
    readonly issues: readonly { readonly path: string; readonly reason: string }[]
  }
  readonly bindableFields: readonly {
    readonly fieldId: string
    readonly payloadKey: string
    readonly schema: unknown
    readonly always: boolean
  }[]
}

// ---- identities ---------------------------------------------------------

/**
 * A field's permanent name. The key is where the answer sits in a payload
 * and the id is what says it is still the same field next revision; they
 * are minted equal and never change. Not a counter: `f1` is a name the next
 * question would mint as well.
 */
export const nextKey = (): string =>
  `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** the permanent name of an option somebody adds, and its value until it is lent one */
export const nextOptionKey = (): string =>
  `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** a step's permanent name, saved with the policy */
export const nextStageId = (): string =>
  `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** the form without one of its fields, wherever else that field was named */
export const withoutField = (draft: Draft, fieldId: string): Draft => ({
  ...draft,
  fields: draft.fields.filter((one) => one.id !== fieldId),
  summaryFieldIds: draft.summaryFieldIds.filter((id) => id !== fieldId),
})

/** a handle for a determination nobody has saved yet */
export const handleFor = (parameter: string) => `draft:${parameter}`

export const blankField = (type: FieldType, key: string): FieldDraft => ({
  id: key,
  key,
  type,
  label: '',
  description: '',
  required: false,
  minLength: '',
  maxLength: '',
  pattern: '',
  min: '',
  max: '',
  inMaterialRange: false,
  maxScale: type === 'decimal' ? '2' : '',
  options: [],
  maxCount: '1',
  maxSizeMb: '',
  accept: '',
})

export const blankStage = (options: ItemOptions, chain: 'normal' | 'escalation'): StageDraft => ({
  key: nextStageId(),
  label: '',
  kind: 'roleAt',
  nodeTypeId: options.orgTypes[0]?.id ?? '',
  roleIds: [],
  roleId: options.roles[0]?.id ?? '',
  participation: 'any',
  chain,
})

const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined

const said = (value: unknown): string =>
  value === undefined || value === null ? '' : String(value)

// ---- reading what is stored --------------------------------------------

export const modeOf = (item: ItemDto | null): Mode => {
  if (item === null) return 'review'
  if (item.itemType === 'constant') return 'automatic'
  const policy = item.currentRevision?.reviewPolicy as { mode?: unknown } | null | undefined
  return policy?.mode === 'none' ? 'direct' : 'review'
}

const fieldOf = (raw: Record<string, unknown>): FieldDraft => {
  const type = (raw['type'] as FieldType | undefined) ?? 'text'
  const base = blankField(type, String(raw['key'] ?? ''))
  return {
    ...base,
    // a form saved before identities existed is not rewritten to gain
    // them: its key is its identity, which is what it always was
    id: String(raw['id'] ?? raw['key'] ?? ''),
    label: said(raw['label']),
    description: said(raw['description']),
    required: raw['required'] === true,
    minLength: said(raw['minLength']),
    maxLength: said(raw['maxLength']),
    pattern: said(raw['pattern']),
    min: said(raw['min']),
    max: said(raw['max']),
    inMaterialRange: raw['inMaterialRange'] === true,
    maxScale:
      type === 'decimal' ? (raw['maxScale'] === undefined ? '2' : said(raw['maxScale'])) : '',
    options: Array.isArray(raw['options'])
      ? (raw['options'] as Record<string, unknown>[]).map((option) => ({
          id: said(option['id'] ?? option['value']),
          value: said(option['value']),
          label: said(option['label']),
          enabled: option['enabled'] !== false,
        }))
      : [],
    maxCount: raw['maxCount'] === undefined ? '1' : said(raw['maxCount']),
    // exactly, not rounded: a megabyte is a power of two, so the division
    // and the multiplication that undoes it are both exact
    maxSizeMb:
      raw['maxFileBytes'] === undefined ? '' : String(Number(raw['maxFileBytes']) / (1024 * 1024)),
    accept: Array.isArray(raw['accept']) ? (raw['accept'] as string[]).join(', ') : '',
  }
}

/**
 * A choice narrowing as the value layer will read it: labels only for the
 * values it still admits. A label left behind for a value that was taken
 * out is not a narrowing the profile accepts, and a stored one must not
 * read back as "exceeds the formula".
 */
const tidyChoice = (schema: AtomicSchema | null): AtomicSchema | null => {
  if (schema === null || !('enum' in schema)) return schema
  const held = schema as ChoiceSchema & { 'x-qualy-enumLabels'?: Record<string, string> }
  const labels = held['x-qualy-enumLabels']
  if (labels === undefined) return schema
  const kept = Object.fromEntries(
    Object.entries(labels).filter(([value]) => held.enum.includes(value)),
  )
  return { ...held, 'x-qualy-enumLabels': kept }
}

const scoringDraftOf = (stored: unknown): ScoringDraft => {
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) {
    return { language: 'v1' }
  }
  if (!Object.hasOwn(stored, 'version')) return { language: 'v1' }
  const version = (stored as { version?: unknown }).version
  if (version !== 2) return { language: 'unsupported', original: stored, version }
  const original = stored as unknown as StoredScoringV2
  return {
    language: 'v2',
    original,
    calculator: original.calculator,
    configured: true,
    // the stored form is keyed by identity; the draft form by handle, and
    // an existing fact's handle is that identity
    recognitions: Object.fromEntries(
      Object.entries(original.recognitions ?? {}).map(([id, one]) => {
        const refinement = tidyChoice((one.refinement ?? null) as AtomicSchema | null)
        return [
          id,
          {
            id,
            label: one.label,
            // the words under a determination ride on its narrowing's
            // annotation layer, where the arithmetic never reads them
            description: said(refinement?.description),
            refinement,
            fieldId: one.defaultFromFieldId,
          },
        ]
      }),
    ),
    bindings: Object.fromEntries(
      Object.entries(original.bindings ?? {}).map(([parameter, binding]) => {
        const held = binding as { kind?: unknown; value?: unknown; recognitionId?: unknown }
        return [
          parameter,
          held.kind === 'recognition'
            ? { kind: 'recognition' as const, handle: String(held.recognitionId) }
            : { kind: 'constant' as const, value: held.value },
        ]
      }),
    ),
    touched: false,
  }
}

/** two routes as the pen holds them, one list with each step saying which it is on */
export const stagesFrom = (policy: ReviewPolicy, options: ItemOptions): StageDraft[] => {
  const drafted =
    (chain: StageDraft['chain']) =>
    ({ id, label = '', selector, quorum }: PolicyStage): StageDraft => ({
      key: id,
      label,
      kind: selector.kind,
      nodeTypeId: options.orgTypes[0]?.id ?? '',
      roleIds: [],
      roleId: options.roles[0]?.id ?? '',
      ...(selector.kind === 'roleAt'
        ? { nodeTypeId: selector.nodeTypeId, roleIds: [...selector.roleIds] }
        : { roleId: selector.roleId }),
      participation: quorum.type === 'all' ? 'all' : 'any',
      chain,
    })
  return [...policy.normal.map(drafted('normal')), ...policy.escalation.map(drafted('escalation'))]
}

/** the stored policy back into the pen, whichever version wrote it */
export const stagesOf = (stored: unknown, options: ItemOptions): StageDraft[] =>
  stagesFrom(readPolicy(stored), options)

/** the stored question back into the pen; nothing is invented for a new one */
export const draftOf = (
  item: ItemDto | null,
  groups: readonly { id: string }[],
  options: ItemOptions,
): Draft => {
  const revision = item?.currentRevision ?? null
  const config = revision as {
    entryChannels?: readonly string[]
    formConfig?: unknown
    scoringConfig?: unknown
    reviewPolicy?: unknown
    displayConfig?: unknown
  } | null
  const rawFields = (config?.formConfig as { fields?: unknown } | null | undefined)?.fields
  const fields = Array.isArray(rawFields)
    ? (rawFields as Record<string, unknown>[]).map(fieldOf)
    : []
  const scoring = config?.scoringConfig as
    | {
        calculator?: { config?: { value?: string } }
        aggregator?: { ref?: string; config?: { n?: number } }
      }
    | undefined
  const aggregatorRef = scoring?.aggregator?.ref ?? 'sum@1'
  const channels = config?.entryChannels ?? []
  const mode = modeOf(item)
  return {
    title: item?.title ?? '',
    scoreGroupId:
      item !== null && item.scoreGroupId !== '' ? item.scoreGroupId : (groups[0]?.id ?? ''),
    description: said((config?.displayConfig as { description?: unknown })?.description),
    basis: said((config?.displayConfig as { basis?: unknown })?.basis),
    maxEntries: item === null ? '1' : item.maxEntries === null ? '' : String(item.maxEntries),
    folding: aggregatorRef === 'max@1' ? 'max' : aggregatorRef === 'top-n-sum@1' ? 'top-n' : 'sum',
    topN: String(scoring?.aggregator?.config?.n ?? 2),
    mode,
    // a new question opens with participants filing; a stored one says
    // which doors it has, and an automatic one has none to say
    participant: item === null ? true : channels.includes('participant'),
    administrative: item === null ? false : channels.includes('administrative'),
    fields,
    summaryFieldIds: summaryFieldIdsOf(config?.displayConfig).filter((id) =>
      fields.some((field) => field.id === id),
    ),
    // the stored spelling, verbatim: rendering an amount for reading would
    // rewrite "2.00" as "2" on the next save, a change nobody made
    // what a record is worth is decided by a person, so nothing is assumed
    fixedValue: scoring?.calculator?.config?.value ?? '',
    scoring: scoringDraftOf(config?.scoringConfig),
    stages: stagesOf(config?.reviewPolicy, options),
  }
}

/** what a table's conditions were set to before a save is not what they may come back as after it */
const withoutAside = (draft: Draft): Draft => {
  if (draft.scoring.language !== 'v2' || draft.scoring.aside === undefined) return draft
  const { aside: _aside, ...scoring } = draft.scoring
  return { ...draft, scoring }
}

/**
 * The identities a save minted, carried into a composition that went on
 * being edited while the save was out.
 *
 * A determination the sent composition addressed by a handle has an id
 * now, found through the parameter that reads it in what was stored. The
 * composition keeps everything written since; only those handles become
 * the ids, so the next save names the determinations this one created
 * rather than creating them again.
 */
export const withMintedIds = (composed: Draft, sent: Draft, stored: unknown): Draft => {
  const current = withoutAside(composed)
  if (current.scoring.language !== 'v2' || sent.scoring.language !== 'v2') return current
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return current
  if (!Object.hasOwn(stored, 'version') || (stored as { version?: unknown }).version !== 2) {
    return current
  }
  const storedBindings = (stored as { bindings?: Record<string, unknown> }).bindings
  const minted = new Map<string, string>()
  for (const [parameter, binding] of Object.entries(sent.scoring.bindings)) {
    if (binding.kind !== 'recognition') continue
    if (own(sent.scoring.recognitions, binding.handle)?.id !== null) continue
    const now = own(storedBindings, parameter) as
      | { kind?: unknown; recognitionId?: unknown }
      | undefined
    if (now?.kind === 'recognition' && typeof now.recognitionId === 'string') {
      minted.set(binding.handle, now.recognitionId)
    }
  }
  const { recognitions, bindings } = current.scoring
  // only a determination still waiting for its id takes one
  const renamed = (handle: string): string | undefined =>
    own(recognitions, handle)?.id === null ? minted.get(handle) : undefined
  if (![...minted.keys()].some((handle) => renamed(handle) !== undefined)) return current
  return {
    ...current,
    scoring: {
      ...current.scoring,
      recognitions: Object.fromEntries(
        Object.entries(recognitions).map(([handle, one]) => {
          const id = renamed(handle)
          if (id === undefined) return [handle, one]
          // the field that came with it was saved with it, and stands by itself now
          const { brought: _brought, ...determination } = one
          return [id, { ...determination, id }]
        }),
      ),
      bindings: Object.fromEntries(
        Object.entries(bindings).map(([parameter, binding]) => {
          if (binding.kind !== 'recognition') return [parameter, binding]
          const id = renamed(binding.handle)
          return [parameter, id === undefined ? binding : { kind: 'recognition', handle: id }]
        }),
      ),
    },
  }
}

/**
 * The same arithmetic with determinations of its own.
 *
 * An identity belongs to one question for as long as its determination is
 * part of it: a copy of a question starts without any, and one put back from
 * an earlier version keeps only those that are still there. Every other is
 * set up afresh, under a handle the next save mints an id for.
 */
export const withOwnDeterminations = (draft: Draft, kept: ReadonlySet<string>): Draft => {
  if (draft.scoring.language !== 'v2') return draft
  const { recognitions, bindings } = draft.scoring
  const renamed = new Map(
    Object.entries(bindings).flatMap(([parameter, binding]) => {
      if (binding.kind !== 'recognition') return []
      const id = own(recognitions, binding.handle)?.id
      return id !== null && id !== undefined && kept.has(id)
        ? []
        : [[binding.handle, handleFor(parameter)] as const]
    }),
  )
  if (renamed.size === 0) return draft
  return {
    ...draft,
    scoring: {
      ...draft.scoring,
      original: null,
      touched: true,
      recognitions: Object.fromEntries(
        Object.entries(recognitions).map(([handle, one]) => {
          const next = renamed.get(handle)
          return next === undefined ? [handle, one] : [next, { ...one, id: null }]
        }),
      ),
      bindings: Object.fromEntries(
        Object.entries(bindings).map(([parameter, binding]) =>
          binding.kind === 'recognition' && renamed.has(binding.handle)
            ? [parameter, { kind: 'recognition' as const, handle: renamed.get(binding.handle)! }]
            : [parameter, binding],
        ),
      ),
    },
  }
}

/** whether the pen holds all of a question, which one it cannot read it does not */
export const copyable = (draft: Draft): boolean => draft.scoring.language !== 'unsupported'

/** the longest a question's name may be, as the server takes it */
export const TITLE_MOST = 100

/**
 * Another question set up the way this one is.
 *
 * Everything carries over but what belongs to one question alone: its
 * determinations and its steps are known by names of their own, and it is
 * called a copy - in the words `named` has for one - until somebody names it.
 */
export const copyOf = (draft: Draft, named: (title: string) => string): Draft => {
  const title = draft.title.trim()
  const over = Math.max(0, named(title).length - TITLE_MOST)
  return {
    ...withOwnDeterminations(draft, new Set()),
    title: title === '' ? '' : named(over === 0 ? title : title.slice(0, -over).trimEnd()),
    stages: draft.stages.map((stage) => ({ ...stage, key: nextStageId() })),
  }
}

/** a version of a question as its history keeps it */
export type QuestionVersion = NonNullable<ItemDto['currentRevision']>

/**
 * One version of a question as the pen held it.
 *
 * What a version does not hold - the name, the section, how many records a
 * person may file - is as the question has it now. Whether it was granted
 * to everybody is read from its having no way in, since the kind a question
 * is of is not kept with its versions either.
 */
export const draftOfVersion = (
  item: ItemDto,
  version: QuestionVersion,
  groups: readonly { id: string }[],
  options: ItemOptions,
): Draft =>
  draftOf(
    {
      ...item,
      itemType:
        version.entryChannels.length === 0
          ? 'constant'
          : item.itemType === 'constant'
            ? 'evidence'
            : item.itemType,
      currentRevision: version,
    },
    groups,
    options,
  )

/** the determinations a question has as it is saved, by their identities */
const determinationsOf = (item: ItemDto): ReadonlySet<string> => {
  const recognitions = (item.currentRevision?.scoringConfig as { recognitions?: unknown } | null)
    ?.recognitions
  return new Set(
    typeof recognitions === 'object' && recognitions !== null ? Object.keys(recognitions) : [],
  )
}

/** an earlier version put back into the pen, to be saved as the next one */
export const broughtBack = (
  draft: Draft,
  item: ItemDto,
  version: QuestionVersion,
  groups: readonly { id: string }[],
  options: ItemOptions,
): Draft => {
  const { title, scoreGroupId, maxEntries } = draft
  return withOwnDeterminations(
    { ...draftOfVersion(item, version, groups, options), title, scoreGroupId, maxEntries },
    determinationsOf(item),
  )
}

/** a question as somebody proposes it to be, in the pen: all of it, down to its name */
export const draftProposed = (
  item: ItemDto,
  { config, ...plain }: QuestionContent,
  groups: readonly { id: string }[],
  options: ItemOptions,
): Draft =>
  withOwnDeterminations(
    draftOf(
      {
        ...item,
        ...plain,
        currentRevision: { ...item.currentRevision, ...config } as QuestionVersion,
      },
      groups,
      options,
    ),
    determinationsOf(item),
  )

// ---- schemas of fields and determinations -------------------------------

/**
 * One field's type as a value schema, mirroring the driver's own reading so
 * the editor can prove a binding before the server does.
 */
export const fieldSchemaOf = (field: FieldDraft): AtomicSchema | null => {
  const words = {
    title: field.label,
    ...(field.description.trim() === '' ? {} : { description: field.description.trim() }),
  }
  switch (field.type) {
    case 'text': {
      const shortest = Math.max(Number(field.minLength) || 0, field.required ? 1 : 0)
      return {
        type: 'string',
        ...(shortest > 0 ? { minLength: shortest } : {}),
        ...(field.maxLength.trim() === '' ? {} : { maxLength: Number(field.maxLength) }),
        ...(field.pattern.trim() === '' ? {} : { pattern: field.pattern.trim() }),
        ...words,
      }
    }
    case 'integer':
      return {
        type: 'integer',
        minimum: field.min.trim() === '' ? Number.MIN_SAFE_INTEGER : Number(field.min),
        maximum: field.max.trim() === '' ? Number.MAX_SAFE_INTEGER : Number(field.max),
        ...words,
      }
    case 'decimal':
      return {
        type: 'string',
        format: 'qualy-decimal',
        [MAX_SCALE]: Number(field.maxScale) >= 0 ? Number(field.maxScale) : 2,
        ...(field.min.trim() === '' ? {} : { [DECIMAL_MINIMUM]: field.min.trim() }),
        ...(field.max.trim() === '' ? {} : { [DECIMAL_MAXIMUM]: field.max.trim() }),
        ...words,
      }
    case 'choice': {
      const offered = field.options.filter((option) => option.enabled)
      return {
        type: 'string',
        enum: offered.map((option) => option.value),
        'x-qualy-enumLabels': Object.fromEntries(offered.map((one) => [one.value, one.label])),
        ...words,
      }
    }
    case 'boolean':
      return { type: 'boolean', ...words }
    case 'date':
      return { type: 'string', format: 'date', ...words }
    case 'attachment':
      return null
  }
}

/** the field kind a schema kind is filed as */
export const fieldTypeOf = (kind: AtomicKind): FieldType => kind

/** the bounds the arithmetic itself admits for one parameter */
export const parameterSchemaOf = (
  contract: Contract | null,
  parameter: string,
): AtomicSchema | undefined =>
  contract === null ? undefined : own(contract.inputSchema.properties, parameter)

/** what a determination admits: its narrowing, else exactly its parameter */
export const admittedSchemaOf = (
  recognition: RecognitionDraft | undefined,
  parameter: AtomicSchema,
): AtomicSchema => recognition?.refinement ?? parameter

/** as long as an option's name may be */
const OPTION_ID_MOST = 63

/**
 * What the options lent to a field are called: as the field calls them
 * already, for a value lent by the arithmetic does not make an option a
 * different option, and one it has not had by the value it is born with.
 * Nothing is made up here, so a composition says the same thing however
 * often it is read.
 */
const namedAsIn = (field: FieldDraft) => {
  const taken = new Set(field.options.map((one) => one.id))
  return (value: string): string => {
    const had = field.options.find((one) => one.value === value)
    if (had !== undefined) return had.id
    let id = value.length <= OPTION_ID_MOST ? value : 'option'
    for (let n = 2; taken.has(id); n++) id = `option-${n}`
    taken.add(id)
    return id
  }
}

/**
 * A field shaped to carry a determination: the type and bounds of what is
 * admitted, and for a choice, options wearing the arithmetic's own values.
 */
export const fieldFromSchema = (
  schema: AtomicSchema,
  base: FieldDraft,
  locale: string,
): FieldDraft => {
  const kind = kindOf(schema)
  const next: FieldDraft = {
    ...blankField(fieldTypeOf(kind), base.key),
    ...base,
    type: fieldTypeOf(kind),
  }
  const bounds = schema as {
    minimum?: unknown
    maximum?: unknown
    minLength?: unknown
    maxLength?: unknown
    pattern?: unknown
    [MAX_SCALE]?: unknown
    [DECIMAL_MINIMUM]?: unknown
    [DECIMAL_MAXIMUM]?: unknown
  }
  switch (kind) {
    case 'text':
      return {
        ...next,
        minLength: said(bounds.minLength),
        maxLength: said(bounds.maxLength),
        pattern: said(bounds.pattern),
      }
    case 'integer':
      return { ...next, min: said(bounds.minimum), max: said(bounds.maximum) }
    case 'decimal':
      return {
        ...next,
        maxScale: said(bounds[MAX_SCALE]) === '' ? '2' : said(bounds[MAX_SCALE]),
        min: said(bounds[DECIMAL_MINIMUM]),
        max: said(bounds[DECIMAL_MAXIMUM]),
      }
    case 'choice': {
      const choice = schema as ChoiceSchema
      const named = namedAsIn(base)
      return {
        ...next,
        options: choice.enum.map((value) => ({
          id: named(value),
          value,
          label: choiceLabel(choice, value, locale),
          enabled: true,
        })),
      }
    }
    case 'boolean':
    case 'date':
      return next
  }
}

/**
 * The narrowing a determination carries, said as a schema: what the
 * parameter admits with the bounds a person set on top. Null when nothing
 * was narrowed and nothing was said, which is "exactly the parameter".
 */
export const refinementOf = (
  parameter: AtomicSchema,
  narrowing: {
    readonly min?: string
    readonly max?: string
    readonly minLength?: string
    readonly maxLength?: string
    readonly options?: readonly { value: string; label: string; enabled: boolean }[]
    /** date only: whether the round's material window binds it */
    readonly inMaterialRange?: boolean
  },
  description: string,
): AtomicSchema | null => {
  const kind = kindOf(parameter)
  const words = description.trim() === '' ? {} : { description: description.trim() }
  const body = ((): AtomicSchema | null => {
    switch (kind) {
      case 'integer': {
        const source = parameter as { minimum: number; maximum: number }
        const min =
          narrowing.min?.trim() === '' || narrowing.min === undefined
            ? source.minimum
            : Number(narrowing.min)
        const max =
          narrowing.max?.trim() === '' || narrowing.max === undefined
            ? source.maximum
            : Number(narrowing.max)
        if (min === source.minimum && max === source.maximum) return null
        return { type: 'integer', minimum: min, maximum: max }
      }
      case 'decimal': {
        const source = parameter as {
          [MAX_SCALE]: number
          [DECIMAL_MINIMUM]?: string
          [DECIMAL_MAXIMUM]?: string
        }
        const min =
          narrowing.min?.trim() === '' || narrowing.min === undefined
            ? source[DECIMAL_MINIMUM]
            : narrowing.min.trim()
        const max =
          narrowing.max?.trim() === '' || narrowing.max === undefined
            ? source[DECIMAL_MAXIMUM]
            : narrowing.max.trim()
        if (min === source[DECIMAL_MINIMUM] && max === source[DECIMAL_MAXIMUM]) return null
        return {
          type: 'string',
          format: 'qualy-decimal',
          [MAX_SCALE]: source[MAX_SCALE],
          ...(min === undefined ? {} : { [DECIMAL_MINIMUM]: min }),
          ...(max === undefined ? {} : { [DECIMAL_MAXIMUM]: max }),
        }
      }
      case 'text': {
        const source = parameter as { minLength?: number; maxLength?: number; pattern?: string }
        const min =
          narrowing.minLength?.trim() === '' || narrowing.minLength === undefined
            ? source.minLength
            : Number(narrowing.minLength)
        const max =
          narrowing.maxLength?.trim() === '' || narrowing.maxLength === undefined
            ? source.maxLength
            : Number(narrowing.maxLength)
        if (min === source.minLength && max === source.maxLength) return null
        return {
          type: 'string',
          ...(min === undefined ? {} : { minLength: min }),
          ...(max === undefined ? {} : { maxLength: max }),
          ...(source.pattern === undefined ? {} : { pattern: source.pattern }),
        }
      }
      case 'choice': {
        const source = parameter as ChoiceSchema
        const options = narrowing.options ?? []
        const kept = options.filter((one) => one.enabled)
        const labelsMoved = options.some((one) => one.label !== choiceLabel(source, one.value, ''))
        if (kept.length === source.enum.length && !labelsMoved) return null
        return {
          type: 'string',
          enum: kept.map((one) => one.value),
          'x-qualy-enumLabels': Object.fromEntries(kept.map((one) => [one.value, one.label])),
        }
      }
      case 'date': {
        const source = parameter as {
          [DATE_MINIMUM]?: string
          [DATE_MAXIMUM]?: string
          [IN_MATERIAL_RANGE]?: boolean
        }
        const min =
          narrowing.min?.trim() === '' || narrowing.min === undefined
            ? undefined
            : narrowing.min.trim()
        const max =
          narrowing.max?.trim() === '' || narrowing.max === undefined
            ? undefined
            : narrowing.max.trim()
        const bound = narrowing.inMaterialRange ?? source[IN_MATERIAL_RANGE] === true
        if (min === undefined && max === undefined && !bound) return null
        return {
          type: 'string',
          format: 'date',
          ...(min === undefined ? {} : { [DATE_MINIMUM]: min }),
          ...(max === undefined ? {} : { [DATE_MAXIMUM]: max }),
          ...(bound ? { [IN_MATERIAL_RANGE]: true } : {}),
        }
      }
      case 'boolean':
        return null
    }
  })()
  if (body === null) return description.trim() === '' ? null : { ...parameter, ...words }
  return { ...body, ...words }
}

/**
 * The words under a determination, carried on its narrowing's annotation
 * layer: a narrowing keeps them beside its bounds, and a determination that
 * narrows nothing carries them on a copy of the parameter itself.
 */
export const describedRefinement = (
  parameter: AtomicSchema,
  refinement: AtomicSchema | null,
  description: string,
): AtomicSchema | null => {
  const words = description.trim()
  if (refinement === null) return words === '' ? null : { ...parameter, description: words }
  const { description: _dropped, ...body } = refinement as AtomicSchema & { description?: string }
  const bare = body as AtomicSchema
  if (words === '' && JSON.stringify(bare) === JSON.stringify(parameter)) return null
  return words === '' ? bare : { ...bare, description: words }
}

// ---- writing what is stored ---------------------------------------------

/** the doors a question opens, as the api spells them */
export const channelsOf = (draft: Draft): readonly ('participant' | 'administrative')[] =>
  draft.mode === 'automatic'
    ? []
    : [
        ...(draft.participant ? (['participant'] as const) : []),
        ...(draft.administrative ? (['administrative'] as const) : []),
      ]

/** the kind of question the api is asked to keep, from what the editor says */
export const itemTypeOf = (draft: Draft, item: ItemDto | null): string => {
  if (draft.mode === 'automatic') return 'constant'
  // a question that asks nothing was once its own kind; one that still asks
  // nothing keeps it, so an old question is not retyped by being opened
  if (item?.itemType === 'declaration' && draft.fields.length === 0) return 'declaration'
  return 'evidence'
}

/** one route's steps, in the order they are walked */
export const stagesOn = (draft: Draft, chain: 'normal' | 'escalation'): readonly StageDraft[] =>
  draft.stages.filter((one) => one.chain === chain)

/**
 * The unit kinds a route being composed asks the roster for, once each in
 * its order - or null where the route cannot miss anybody and there is
 * nothing to ask (§32.93): a question nobody reviews, a route nobody's claim
 * walks (the ordinary one without participants filing, an empty escalation
 * one or a question with no way in at all), or a step that finds its person
 * wherever they sit. The server's own reading of a saved question counts the
 * same routes the same way.
 */
export const levelsAsked = (
  draft: Draft,
  chain: 'normal' | 'escalation',
): readonly string[] | null => {
  if (draft.mode !== 'review') return null
  const channels = channelsOf(draft)
  const stages = stagesOn(draft, chain)
  if (chain === 'normal' ? !channels.includes('participant') : channels.length === 0) return null
  if (stages.length === 0) return null
  const levels: string[] = []
  for (const stage of stages) {
    if (stage.kind !== 'roleAt' || stage.nodeTypeId === '') return null
    if (!levels.includes(stage.nodeTypeId)) levels.push(stage.nodeTypeId)
  }
  return levels
}

// A panel is written as it was chosen, wherever it stands. One left as the
// last escalation step is a step the chain still owes a successor, said as
// such on the chain and holding the save (see `problemsOf`); writing it as
// "any" instead changed a choice nobody had taken back.
const storedStage = (stage: StageDraft): PolicyStage => ({
  id: stage.key,
  ...(stage.label.trim() !== '' ? { label: stage.label.trim() } : {}),
  selector:
    stage.kind === 'roleAt'
      ? { kind: 'roleAt', nodeTypeId: stage.nodeTypeId, roleIds: stage.roleIds }
      : { kind: 'nearestRole', roleId: stage.roleId },
  // the ordinary route has no panels at all (§32.66)
  quorum: {
    type: stage.chain === 'escalation' && stage.participation === 'all' ? 'all' : 'any',
  },
})

/** the steps the pen holds as the two routes they are */
export const policyFrom = (stages: readonly StageDraft[]): ReviewPolicy => {
  const on = (chain: StageDraft['chain']) =>
    stages.filter((one) => one.chain === chain).map(storedStage)
  return { normal: on('normal'), escalation: on('escalation') }
}

export const reviewPolicyOf = (draft: Draft) => {
  if (draft.mode !== 'review') return { mode: 'none' }
  const { normal, escalation } = policyFrom(draft.stages)
  return { normal: { stages: normal }, escalation: { stages: escalation } }
}

/**
 * The chain with one step put at a place in its own route: a new one, or
 * one already there moved. The other route is left as it stands.
 */
export const withStageAt = (
  stages: readonly StageDraft[],
  next: StageDraft,
  at: number,
): StageDraft[] => {
  const own = stages.filter((one) => one.chain === next.chain && one.key !== next.key)
  const others = stages.filter((one) => one.chain !== next.chain)
  own.splice(Math.max(0, Math.min(at, own.length)), 0, next)
  return next.chain === 'normal' ? [...own, ...others] : [...others, ...own]
}

export type Folding = { rule: 'sum' } | { rule: 'max' } | { rule: 'top-n'; n: number }

export const foldingOf = (draft: Draft): Folding =>
  draft.folding === 'max'
    ? { rule: 'max' }
    : draft.folding === 'top-n'
      ? { rule: 'top-n', n: Math.max(1, Number(draft.topN) || 1) }
      : { rule: 'sum' }

const aggregatorOf = (draft: Draft) => {
  const folding = foldingOf(draft)
  return folding.rule === 'max'
    ? { ref: 'max@1', config: {} }
    : folding.rule === 'top-n'
      ? { ref: 'top-n-sum@1', config: { n: folding.n } }
      : { ref: 'sum@1', config: {} }
}

const OWN_AGGREGATORS = new Set(['sum@1', 'max@1', 'top-n-sum@1'])

/** the versioned scoring the pen would submit, as the draft language */
const draftScoringOf = (
  scoring: Extract<ScoringDraft, { language: 'v2' }>,
  aggregator: { ref: string; config: unknown },
  contract: Contract | null,
) => ({
  version: 2,
  calculator: scoring.calculator,
  aggregator,
  recognitions: Object.entries(scoring.recognitions).map(([handle, one]) => ({
    handle,
    ...(one.id === null ? {} : { id: one.id }),
    label: one.label,
    refinement: (one.refinement ?? null) as unknown,
    defaultFromFieldId: one.fieldId,
  })),
  bindings: Object.fromEntries(
    Object.entries(scoring.bindings).map(([parameter, binding]) => {
      if (binding.kind === 'recognition') {
        return [parameter, { kind: 'recognition' as const, handle: binding.handle }]
      }
      if (binding.draft === undefined) {
        return [parameter, { kind: 'constant' as const, value: binding.value }]
      }
      const schema = parameterSchemaOf(contract, parameter)
      const outcome = schema === undefined ? undefined : materializeField(schema, binding.draft)
      return [
        parameter,
        {
          kind: 'constant' as const,
          value: outcome?.kind === 'value' ? outcome.value : binding.draft,
        },
      ]
    }),
  ),
})

/** a value in one spelling, whichever order its keys were written or stored in */
const spelled = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    typeof held === 'object' && held !== null && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1)))
      : held,
  )

/** whether a scoring that was worked on has come back to what is stored */
const saysTheSame = (
  scoring: Extract<ScoringDraft, { language: 'v2' }>,
  original: StoredScoringV2,
  contract: Contract | null,
): boolean => {
  const stored = scoringDraftOf(original)
  if (stored.language !== 'v2') return false
  const [now, was] = [scoring, stored].map((one) => {
    const { recognitions, ...rest } = draftScoringOf(one, original.aggregator, contract)
    return spelled({
      ...rest,
      recognitions: recognitions.toSorted((a, b) => (a.handle < b.handle ? -1 : 1)),
    })
  })
  return now === was
}

export const scoringOf = (draft: Draft, contract: Contract | null) => {
  const aggregator = draft.mode === 'automatic' ? { ref: 'sum@1', config: {} } : aggregatorOf(draft)
  if (draft.scoring.language === 'unsupported') return draft.scoring.original
  if (draft.scoring.language === 'v2') {
    const { original, calculator, touched } = draft.scoring
    const folding =
      original === null || OWN_AGGREGATORS.has(original.aggregator.ref)
        ? aggregator
        : original.aggregator
    // nothing about the arithmetic was touched, or it was all put back: the
    // stored form goes back exactly as it came, which the server treats as
    // the no-op it is
    if (original !== null && (!touched || saysTheSame(draft.scoring, original, contract))) {
      return { ...original, aggregator: folding }
    }
    return draftScoringOf({ ...draft.scoring, calculator }, folding, contract)
  }
  return {
    calculator: { ref: 'fixed@1', config: { value: draft.fixedValue.trim() } },
    aggregator,
  }
}

/** the recognitions of a versioned draft, keyed by handle, in the arithmetic's order */
export const recognitionRows = (
  draft: Draft,
  contract: Contract | null,
): readonly { parameter: string; handle: string; recognition: RecognitionDraft }[] => {
  if (draft.scoring.language !== 'v2' || contract === null) return []
  const { bindings, recognitions } = draft.scoring
  return inputOrder(contract.inputSchema).flatMap((parameter) => {
    const binding = own(bindings, parameter)
    if (binding === undefined || binding.kind !== 'recognition') return []
    const recognition = own(recognitions, binding.handle)
    return recognition === undefined ? [] : [{ parameter, handle: binding.handle, recognition }]
  })
}

/** which determination a field is the filing side of, if any */
export const linkOf = (
  draft: Draft,
  contract: Contract | null,
  fieldId: string,
): { parameter: string; handle: string; recognition: RecognitionDraft } | undefined =>
  recognitionRows(draft, contract).find((row) => row.recognition.fieldId === fieldId)

/** a size in megabytes as the whole number of bytes the api takes */
const bytesOf = (megabytes: string): number => Math.round(Number(megabytes.trim()) * 1024 * 1024)

/**
 * Whether a file field's two limits are ones the api takes: a whole count of
 * at least one, and a size, when there is one, of at least a byte. Read
 * here, beside the field, rather than as a refusal of the whole form.
 */
const attachmentLimitsHold = (field: FieldDraft): boolean => {
  const count = field.maxCount.trim()
  const size = field.maxSizeMb.trim()
  return (
    /^\d+$/.test(count) &&
    Number(count) >= 1 &&
    Number.isSafeInteger(Number(count)) &&
    (size === '' || (Number.isFinite(Number(size)) && bytesOf(size) >= 1))
  )
}

/**
 * One field as the api stores it. A field that is the filing side of a
 * determination carries the determination's own type and bounds, whatever
 * it held: the two are one fact, and the determination is where it is set.
 */
const fieldToWire = (
  field: FieldDraft,
  draft: Draft,
  contract: Contract | null,
  locale: string,
) => {
  const link = linkOf(draft, contract, field.id)
  const parameter = link === undefined ? undefined : parameterSchemaOf(contract, link.parameter)
  const shaped =
    link === undefined || parameter === undefined
      ? field
      : fieldFromSchema(admittedSchemaOf(link.recognition, parameter), field, locale)
  // The filing side of a determination takes the determination's type and
  // bounds and keeps its own words: what a participant is asked and what a
  // reviewer determines are one fact said to two readers, and the two may
  // be worded differently. Under direct handling the field is what the
  // arithmetic reads, so it is required whatever the box says.
  const linked = link !== undefined && parameter !== undefined
  const label = shaped.label
  const description = shaped.description
  const required = shaped.required || (linked && draft.mode === 'direct')
  const base = {
    id: shaped.id.trim() === '' ? shaped.key.trim() : shaped.id.trim(),
    key: shaped.key.trim(),
    type: shaped.type,
    label: label.trim(),
    ...(description.trim() === '' ? {} : { description: description.trim() }),
    ...(required ? { required: true } : {}),
  }
  switch (shaped.type) {
    case 'text':
      return {
        ...base,
        ...(shaped.minLength.trim() !== '' ? { minLength: Number(shaped.minLength) } : {}),
        ...(shaped.maxLength.trim() !== '' ? { maxLength: Number(shaped.maxLength) } : {}),
        ...(shaped.pattern.trim() !== '' ? { pattern: shaped.pattern.trim() } : {}),
      }
    case 'date':
      return {
        ...base,
        ...(shaped.min.trim() !== '' ? { min: shaped.min.trim() } : {}),
        ...(shaped.max.trim() !== '' ? { max: shaped.max.trim() } : {}),
        ...(shaped.inMaterialRange ? { inMaterialRange: true } : {}),
      }
    case 'integer':
      return {
        ...base,
        ...(shaped.min.trim() !== '' ? { min: Number(shaped.min) } : {}),
        ...(shaped.max.trim() !== '' ? { max: Number(shaped.max) } : {}),
      }
    case 'decimal':
      return {
        ...base,
        maxScale: Number(shaped.maxScale) >= 0 ? Number(shaped.maxScale) : 2,
        ...(shaped.min.trim() !== '' ? { min: shaped.min.trim() } : {}),
        ...(shaped.max.trim() !== '' ? { max: shaped.max.trim() } : {}),
      }
    case 'choice':
      return {
        ...base,
        options: shaped.options
          .filter((option) => option.value.trim() !== '' || option.label.trim() !== '')
          .map((option) => ({
            id: option.id,
            value: option.value.trim(),
            label: option.label.trim(),
            ...(option.enabled ? {} : { enabled: false }),
          })),
      }
    case 'boolean':
      return base
    case 'attachment':
      return {
        ...base,
        maxCount: Number(shaped.maxCount) > 0 ? Number(shaped.maxCount) : 1,
        ...(shaped.maxSizeMb.trim() !== '' ? { maxFileBytes: bytesOf(shaped.maxSizeMb) } : {}),
        ...(shaped.accept.trim() !== ''
          ? {
              accept: shaped.accept
                .split(',')
                .map((kind) => kind.trim())
                .filter((kind) => kind !== ''),
            }
          : {}),
      }
  }
}

export const formConfigOf = (
  draft: Draft,
  item: ItemDto | null,
  contract: Contract | null,
  locale: string,
) =>
  itemTypeOf(draft, item) === 'evidence'
    ? { fields: draft.fields.map((field) => fieldToWire(field, draft, contract, locale)) }
    : {}

const displayConfigOf = (draft: Draft) => {
  const description = draft.description.trim()
  const basis = draft.basis.trim()
  const elected =
    draft.mode === 'automatic'
      ? []
      : draft.summaryFieldIds.filter((id) =>
          draft.fields.some(
            (field) => field.id === id && field.type !== 'attachment' && field.type !== 'boolean',
          ),
        )
  return description === '' && basis === '' && elected.length === 0
    ? {}
    : {
        displayConfig: {
          ...(description !== '' ? { description } : {}),
          ...(basis !== '' ? { basis } : {}),
          ...(elected.length > 0 ? { entrySummary: { fieldIds: elected } } : {}),
        },
      }
}

/** the pen back into the configuration the api validates */
export const configOf = (
  draft: Draft,
  item: ItemDto | null,
  contract: Contract | null,
  locale: string,
) => ({
  entryChannels: channelsOf(draft),
  formConfig: formConfigOf(draft, item, contract, locale),
  scoringConfig: scoringOf(draft, contract),
  ...displayConfigOf(draft),
  reviewPolicy: reviewPolicyOf(draft),
})

/** the count of records one person may hold, as the api takes it */
export const maxEntriesOf = (draft: Draft): number | null =>
  draft.mode === 'automatic'
    ? 1
    : draft.maxEntries.trim() === ''
      ? null
      : Math.max(1, Number(draft.maxEntries))

/**
 * A composition reduced to what a save would actually send, so two readings
 * of the same question compare equal however the pen re-minted its handles.
 */
export const stated = (
  draft: Draft,
  item: ItemDto | null,
  contract: Contract | null,
  locale: string,
): string =>
  JSON.stringify({
    title: draft.title.trim(),
    itemType: itemTypeOf(draft, item),
    scoreGroupId: draft.scoreGroupId,
    maxEntries: maxEntriesOf(draft),
    config: configOf(draft, item, contract, locale),
  })

/** whether a field as typed can be added or kept */
export const fieldComplete = (field: FieldDraft): boolean =>
  field.label.trim() !== '' &&
  (field.type !== 'choice' ||
    (field.options.some((one) => one.enabled) &&
      field.options.every((one) => !one.enabled || one.label.trim() !== '')))

// ---- what stands between the question and a save -------------------------

/** the parts of the form, in the order they are read */
export type EditorArea = 'basics' | 'scoring' | 'form' | 'review' | 'escalation'

export type EditorEntity =
  | { kind: 'parameter'; parameter: string }
  | { kind: 'recognition'; handle: string }
  | { kind: 'field'; key: string }
  | { kind: 'stage'; key: string }

/**
 * One thing standing between the question and a save, said where it is:
 * the block, the row, and the reason. The same list drives the marks beside
 * the form, the words on the row, the list in the bar and where a press of
 * save lands.
 */
export interface EditorProblem {
  /** which block of the form this is in, which says which part of it too */
  readonly block: EditorBlock
  readonly code: string
  readonly entity?: EditorEntity
  /** a name for the row, when the problem is about one */
  readonly subject?: string
  /**
   * Whether something is still to be chosen, or something chosen is wrong.
   * The first is amber and waits; the second is red and is said in the
   * place the wrong thing was typed.
   */
  readonly tone: 'pending' | 'error'
  /** the numbers the sentence needs: the range, the scale, the count */
  readonly values?: Readonly<Record<string, string | number>>
  /** the server's own reason word, when the server is who said so */
  readonly reason?: string
}

export type EditorBlock =
  | 'basics'
  | 'mode'
  | 'channels'
  | 'method'
  | 'table'
  | 'parameters'
  | 'recognitions'
  | 'form'
  | 'summary'
  | 'counts'
  | 'review'
  | 'escalation'

const AREA_OF: Record<EditorBlock, EditorArea> = {
  basics: 'basics',
  mode: 'basics',
  channels: 'basics',
  method: 'scoring',
  table: 'scoring',
  parameters: 'scoring',
  recognitions: 'scoring',
  counts: 'scoring',
  form: 'form',
  summary: 'form',
  review: 'review',
  escalation: 'escalation',
}

/** which part of the form a problem is in */
export const areaOf = (problem: EditorProblem): EditorArea => AREA_OF[problem.block]

/**
 * Whether a problem holds a save back. A step some unit has nobody for is
 * worth seeing here and is not this form's to finish: people are appointed
 * to the round at any time, and a save has never waited for them (§32.83).
 */
export const holdsSave = (problem: EditorProblem): boolean => problem.code !== 'stage-uncovered'

/**
 * The parts a question's form has. One scored by itself asks nobody
 * anything, and one that counts as it is submitted has no steps to walk, so
 * neither draws an empty part saying so.
 */
export const areasOf = (mode: Mode): readonly EditorArea[] =>
  mode === 'automatic'
    ? ['basics', 'scoring']
    : mode === 'direct'
      ? ['basics', 'scoring', 'form']
      : ['basics', 'scoring', 'form', 'review', 'escalation']

/** whether a step says who reviews and where; its name is judged apart */
export const stageSettled = (stage: StageDraft, options: ItemOptions): boolean =>
  stage.kind === 'roleAt'
    ? stage.nodeTypeId !== '' && options.roles.some((role) => stage.roleIds.includes(role.id))
    : options.roles.some((role) => role.id === stage.roleId)

/**
 * What stops one step from standing in a chain, one reason per control.
 *
 * The same judgment the panel makes before it lets a step in and the list
 * makes of a step that was stored before the rule existed, so a step is
 * never complete in one place and wanting in the other.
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

export const problemsOf = (input: {
  readonly draft: Draft
  readonly options: ItemOptions
  readonly contract: Contract | null
  /** the contract could not be read at all: a refusal or an outage */
  readonly contractRefused: boolean
  readonly locale: string
}): readonly EditorProblem[] => {
  const { draft, options, contract } = input
  const found: EditorProblem[] = []
  if (draft.title.trim() === '') {
    found.push({ block: 'basics', code: 'title-required', tone: 'pending' })
  }
  if (draft.scoreGroupId === '') {
    found.push({ block: 'basics', code: 'group-required', tone: 'pending' })
  }
  if (draft.mode !== 'automatic' && !draft.participant && !draft.administrative) {
    found.push({ block: 'channels', code: 'channels-required', tone: 'pending' })
  }

  // A condition of a score table is called and offers what the table says.
  // What the table has not said yet is said to be missing there, once, and
  // not again of everything that goes by it.
  const table = tableIn(draft.scoring)
  const conditionOf = (parameter: string | undefined) =>
    table?.axes.find((axis) => axis.key === parameter)
  const nameless = (parameter: string | undefined) => conditionOf(parameter)?.title.trim() === ''
  const optionless = (parameter: string) =>
    conditionOf(parameter)?.options.every((option) => option.label.trim() === '') === true

  const fieldName = (field: FieldDraft) => field.label.trim()
  for (const field of draft.fields) {
    if (draft.mode === 'automatic') break
    const entity = { kind: 'field' as const, key: field.key }
    const link = linkOf(draft, contract, field.id)
    const linked = link !== undefined
    if (field.label.trim() === '') {
      if (!nameless(link?.parameter)) {
        found.push({ block: 'form', code: 'field-unnamed', entity, tone: 'error' })
      }
      continue
    }
    // a linked field's options are the determination's; its own list is not
    // what a participant will see, so an empty one is not a fault here
    if (!linked && field.type === 'choice') {
      const live = field.options.filter((option) => option.enabled)
      if (live.length === 0) {
        found.push({
          block: 'form',
          code: 'field-options',
          entity,
          subject: fieldName(field),
          tone: 'error',
        })
      } else if (live.some((option) => option.label.trim() === '')) {
        found.push({
          block: 'form',
          code: 'field-option-unnamed',
          entity,
          subject: fieldName(field),
          tone: 'error',
        })
      } else if (new Set(live.map((option) => option.label.trim())).size < live.length) {
        found.push({
          block: 'form',
          code: 'field-option-duplicate',
          entity,
          subject: fieldName(field),
          tone: 'error',
        })
      }
    }
    if (!linked && (field.type === 'integer' || field.type === 'decimal')) {
      const low = field.min.trim()
      const high = field.max.trim()
      if (low !== '' && high !== '' && Number(low) > Number(high)) {
        found.push({
          block: 'form',
          code: 'field-range-inverted',
          entity,
          subject: fieldName(field),
          tone: 'error',
        })
        continue
      }
    }
    if (field.type === 'attachment' && !attachmentLimitsHold(field)) {
      found.push({
        block: 'form',
        code: 'field-invalid',
        entity,
        subject: fieldName(field),
        tone: 'error',
      })
      continue
    }
    if (!linked && field.type === 'text') {
      const low = field.minLength.trim()
      const high = field.maxLength.trim()
      if (low !== '' && high !== '' && Number(low) > Number(high)) {
        found.push({
          block: 'form',
          code: 'field-range-inverted',
          entity,
          subject: fieldName(field),
          tone: 'error',
        })
        continue
      }
    }
    const schema = linked ? null : fieldSchemaOf(field)
    if (
      schema !== null &&
      !found.some((one) => one.entity?.kind === 'field' && one.entity.key === field.key)
    ) {
      try {
        normalizeAtomicSchema(schema)
      } catch {
        found.push({
          block: 'form',
          code: 'field-invalid',
          entity,
          subject: fieldName(field),
          tone: 'error',
        })
      }
    }
  }
  // the server's own reading of the form, where it differs from the pen's:
  // a date window the round cannot hold, say
  if (contract !== null) {
    for (const issue of contract.form.issues) {
      const at = /^formConfig\.fields\[(\d+)\]$/.exec(issue.path)
      const field = at === null ? undefined : draft.fields[Number(at[1])]
      if (field === undefined || issue.reason === 'field-unnamed') continue
      if (found.some((one) => one.entity?.kind === 'field' && one.entity.key === field.key))
        continue
      found.push({
        block: 'form',
        code:
          issue.reason === 'date-window-empty'
            ? 'field-date-window'
            : issue.reason === 'field-duplicate'
              ? 'field-duplicate'
              : 'field-invalid',
        entity: { kind: 'field', key: field.key },
        subject: fieldName(field),
        tone: 'error',
        reason: issue.reason,
      })
    }
  }

  if (draft.scoring.language === 'v1') {
    const amount = draft.fixedValue.trim()
    if (amount === '') {
      found.push({
        block: 'method',
        code: 'fixed-value-required',
        tone: 'pending',
      })
    } else if (!/^-?\d+(\.\d+)?$/.test(amount)) {
      found.push({ block: 'method', code: 'fixed-value-invalid', tone: 'error' })
    }
  } else if (draft.scoring.language === 'v2') {
    if (!draft.scoring.configured) {
      found.push({ block: 'method', code: 'calculator-unset', tone: 'pending' })
    } else if (contract === null && input.contractRefused) {
      found.push({
        block: 'method',
        code: 'contract-refused',
        tone: 'error',
      })
    } else if (contract !== null) {
      if (table !== null) found.push(...tableProblems(table))
      for (const parameter of inputOrder(contract.inputSchema)) {
        const schema = parameterSchemaOf(contract, parameter)!
        const title = displayTitle(schema, parameter, input.locale)
        const binding = own(draft.scoring.bindings, parameter)
        const seat = { kind: 'parameter' as const, parameter }
        if (binding === undefined) {
          found.push({
            block: 'parameters',
            code: 'parameter-unset',
            entity: seat,
            subject: title,
            tone: 'pending',
          })
          continue
        }
        if (binding.kind === 'constant') {
          if (optionless(parameter)) continue
          // judged whole: a value the formula would refuse is refused here,
          // with the range the refusal is about, rather than at the save
          const typed = binding.draft ?? draftFromValue(schema, binding.value)
          const reason = checkField(schema, typed)
          if (reason !== undefined) {
            const said = constantProblemOf(schema, reason)
            found.push({
              block: 'parameters',
              code: said.code,
              ...(said.values === undefined ? {} : { values: said.values }),
              entity: seat,
              subject: title,
              // one not given yet waits; one that does not fit is wrong
              tone: reason === 'required' ? 'pending' : 'error',
            })
          }
          continue
        }
        const recognition = own(draft.scoring.recognitions, binding.handle)
        if (recognition === undefined) {
          found.push({
            block: 'parameters',
            code: 'parameter-unset',
            entity: seat,
            subject: title,
            tone: 'pending',
          })
          continue
        }
        if (draft.mode === 'automatic') {
          found.push({
            block: 'parameters',
            code: 'recognition-in-automatic',
            entity: seat,
            subject: title,
            tone: 'error',
          })
          continue
        }
        const fact = { kind: 'recognition' as const, handle: binding.handle }
        if (recognition.label.trim() === '' && !nameless(parameter)) {
          found.push({
            block: 'recognitions',
            code: 'recognition-unnamed',
            entity: fact,
            subject: title,
            tone: 'error',
          })
        }
        if (optionless(parameter)) {
          // nothing to narrow until the table offers something
        } else if (!narrowingFits(recognition.refinement, schema)) {
          found.push({
            block: 'recognitions',
            code: 'refinement-widens',
            entity: fact,
            subject: recognition.label,
            tone: 'error',
          })
        } else if (
          kindOf(schema) === 'choice' &&
          recognition.refinement !== null &&
          (recognition.refinement as ChoiceSchema).enum.length === 0
        ) {
          found.push({
            block: 'recognitions',
            code: 'refinement-empty',
            entity: fact,
            subject: recognition.label,
            tone: 'error',
          })
        }
        if (
          recognition.fieldId !== null &&
          !draft.fields.some((field) => field.id === recognition.fieldId)
        ) {
          found.push({
            block: 'recognitions',
            code: 'link-field-missing',
            entity: fact,
            subject: recognition.label,
            tone: 'error',
          })
        } else if (draft.mode === 'direct' && recognition.fieldId === null) {
          found.push({
            block: 'recognitions',
            code: 'recognition-unlinked',
            entity: fact,
            subject: recognition.label,
            tone: 'pending',
          })
        }
      }
      for (const parameter of Object.keys(draft.scoring.bindings).sort()) {
        if (!Object.hasOwn(contract.inputSchema.properties, parameter)) {
          found.push({
            block: 'parameters',
            code: 'binding-orphan',
            entity: { kind: 'parameter', parameter },
            subject: parameter,
            tone: 'error',
          })
        }
      }
    }
  }

  if (draft.mode === 'review') {
    const normal = draft.stages.filter((stage) => stage.chain === 'normal')
    if (normal.length === 0) {
      found.push({ block: 'review', code: 'stages-required', tone: 'pending' })
    }
    // a recorded fact is only ever contested on the escalation route, so a
    // question that records facts needs one (the save says the same)
    if (draft.administrative && draft.stages.every((stage) => stage.chain !== 'escalation')) {
      found.push({
        block: 'escalation',
        code: 'escalation-required',
        tone: 'pending',
      })
    }
    for (const stage of draft.stages) {
      const block = stage.chain === 'normal' ? ('review' as const) : ('escalation' as const)
      const entity = { kind: 'stage' as const, key: stage.key }
      const wanting = stageIssuesOf(stage, options)
      if (wanting.includes('label')) {
        found.push({ block, code: 'stage-unnamed', entity, tone: 'error' })
      }
      if (wanting.some((one) => one !== 'label')) {
        found.push({
          block,
          code: 'stage-unset',
          entity,
          subject: stage.label.trim(),
          tone: 'error',
        })
      }
    }
    for (const chain of ['normal', 'escalation'] as const) {
      const route = stagesOn(draft, chain)
      if (route.length > MAX_STAGES_PER_ROUTE) {
        found.push({
          block: chain === 'normal' ? 'review' : 'escalation',
          code: 'stages-too-many',
          tone: 'error',
          values: { max: MAX_STAGES_PER_ROUTE },
        })
      }
    }
    // A panel hands its outcome on as an opinion, so it cannot be where the
    // escalation route ends (§32.66): the last voice has to be one voice.
    // Chosen there anyway - as the last step, or left last by a removal or a
    // move - it waits for the step after it rather than being changed.
    const escalation = stagesOn(draft, 'escalation')
    const last = escalation[escalation.length - 1]
    if (last !== undefined && last.participation === 'all') {
      found.push({
        block: 'escalation',
        code: 'stage-panel-last',
        entity: { kind: 'stage', key: last.key },
        subject: last.label.trim(),
        tone: 'pending',
      })
    }
  }
  if (
    draft.mode !== 'automatic' &&
    draft.maxEntries.trim() !== '' &&
    (!/^[1-9]\d*$/.test(draft.maxEntries.trim()) ||
      Number(draft.maxEntries.trim()) > MAX_ENTRIES_PER_ITEM)
  ) {
    found.push({
      block: 'counts',
      code: 'max-entries-invalid',
      tone: 'error',
      values: { max: MAX_ENTRIES_PER_ITEM },
    })
  }
  if (
    draft.mode !== 'automatic' &&
    draft.folding === 'top-n' &&
    !/^[1-9]\d*$/.test(draft.topN.trim())
  ) {
    found.push({ block: 'counts', code: 'top-n-invalid', tone: 'error' })
  }
  return found
}

/**
 * The server's reasons, put where the things they are about are drawn.
 *
 * Every issue carries a path into the configuration that was submitted. The
 * path is read back into the draft it was written from - the parameter, the
 * determination, the field, the step - so that what the server found wrong
 * is said in the very slot a local check would have used, in the same
 * sentence where the two agree. What cannot be placed is not dropped: it is
 * returned apart, for the screen to say on its own.
 */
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

export const problemsFromIssues = (input: {
  readonly draft: Draft
  readonly contract: Contract | null
  readonly locale: string
  readonly issues: readonly ServerIssue[]
}): {
  readonly placed: readonly EditorProblem[]
  readonly loose: readonly { path: string; reason: string }[]
} => {
  const { draft, contract, locale } = input
  const placed: EditorProblem[] = []
  const loose: { path: string; reason: string }[] = []
  const scoring = draft.scoring.language === 'v2' ? draft.scoring : null
  const handles = scoring === null ? [] : Object.keys(scoring.recognitions)
  const recognitionAt = (
    handle: string | undefined,
    reason: string,
    code: string,
    values?: Readonly<Record<string, string | number>>,
  ) => {
    const recognition = handle === undefined ? undefined : scoring?.recognitions[handle]
    if (handle === undefined || recognition === undefined) return false
    // where filing takes effect at once there is no list of determinations:
    // the field IS the determination, so that is the row the fault is on
    const filed =
      draft.mode === 'direct'
        ? draft.fields.find((one) => one.id === recognition.fieldId)
        : undefined
    placed.push({
      ...(filed === undefined
        ? { block: 'recognitions' as const, entity: { kind: 'recognition' as const, handle } }
        : { block: 'form' as const, entity: { kind: 'field' as const, key: filed.key } }),
      code,
      subject: (filed === undefined ? recognition.label : filed.label).trim(),
      tone: 'error',
      reason,
      ...(values === undefined ? {} : { values }),
    })
    return true
  }
  /** the words a determined value goes by, under the parameter its determination feeds */
  const valueWords = (handle: string | undefined, values: readonly string[]): string => {
    const parameter =
      handle === undefined || scoring === null
        ? undefined
        : Object.entries(scoring.bindings).find(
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
  // claims named one by one say nothing a screen can use; they are counted
  // only when nothing said which determination they hang on
  const strandedClaims = input.issues.filter(
    (one) => one.reason === 'strands-existing-recognition',
  ).length
  const causesSaid = input.issues.some((one) => STRANDS[one.reason] !== undefined)
  if (strandedClaims > 0 && !causesSaid) {
    placed.push({
      block: scoring !== null && handles.length > 0 ? 'recognitions' : 'parameters',
      code: 'recognition-strands',
      tone: 'error',
      reason: 'strands-existing-recognition',
      values: { count: strandedClaims },
    })
  }
  for (const issue of input.issues) {
    const { path, reason } = issue
    if (reason === 'strands-existing-recognition') continue
    const bound = /^scoringConfig\.bindings\.(.+)$/.exec(path)
    if (bound !== null && scoring !== null) {
      const parameter = bound[1]!
      const schema = parameterSchemaOf(contract, parameter)
      const binding = own(scoring.bindings, parameter)
      if (reason.startsWith('constant-') && schema !== undefined) {
        const said = constantProblemOf(schema, reason.slice('constant-'.length))
        placed.push({
          block: 'parameters',
          code: said.code,
          ...(said.values === undefined ? {} : { values: said.values }),
          entity: { kind: 'parameter', parameter },
          subject: parameterTitleOf(contract, parameter, locale),
          tone: 'error',
          reason,
        })
        continue
      }
      if (reason.startsWith('refinement-') || reason.startsWith('recognition-')) {
        const handle = binding?.kind === 'recognition' ? binding.handle : undefined
        const code =
          reason === 'recognition-reused'
            ? 'recognition-reused'
            : reason === 'recognition-unknown'
              ? 'parameter-unset'
              : 'refinement-widens'
        if (code !== 'parameter-unset' && recognitionAt(handle, reason, code)) continue
      }
      placed.push({
        block: 'parameters',
        code:
          reason === 'binding-missing' || reason === 'recognition-unknown'
            ? 'parameter-unset'
            : reason === 'binding-unknown-parameter'
              ? 'binding-orphan'
              : 'parameter-refused',
        entity: { kind: 'parameter', parameter },
        subject: parameterTitleOf(contract, parameter, locale),
        tone: 'error',
        reason,
      })
      continue
    }
    const factById = /^scoringConfig\.recognitions\.([^.[\]]+)$/.exec(path)
    const factByIndex = /^scoringConfig\.recognitions\[(\d+)\]/.exec(path)
    if (factById !== null || factByIndex !== null) {
      const handle =
        issue.handle ??
        (factById !== null
          ? handles.find(
              (one) => one === factById[1] || scoring?.recognitions[one]?.id === factById[1],
            )
          : handles[Number(factByIndex![1])])
      const strands = STRANDS[reason]
      if (strands !== undefined) {
        const count = issue.count ?? 1
        const names = valueWords(handle, issue.values ?? [])
        // a determination the composition no longer has cannot be pointed at:
        // it is said over the parameters, where it was taken away
        const fresh = handle !== undefined && scoring?.recognitions[handle]?.id === null
        const said =
          strands === 'recognition-strands-value' && names === ''
            ? 'recognition-strands'
            : strands === 'recognition-strands-round' && fresh
              ? 'recognition-strands-round-new'
              : strands
        if (
          reason !== 'strands-determination-removed' &&
          recognitionAt(handle, reason, said, { count, names })
        ) {
          continue
        }
        placed.push({
          block: 'parameters',
          code: 'recognition-strands-removed',
          tone: 'error',
          reason,
          values: { count },
        })
        continue
      }
      const code =
        reason === 'recognition-unattainable'
          ? 'recognition-unattainable'
          : reason === 'default-field-unknown'
            ? 'link-field-missing'
            : reason === 'default-field-not-guaranteed'
              ? 'link-not-guaranteed'
              : reason.startsWith('default-')
                ? 'link-mismatch'
                : reason === 'recognition-unbound'
                  ? 'recognition-unbound'
                  : reason.startsWith('refinement-')
                    ? 'refinement-widens'
                    : 'recognition-refused'
      if (recognitionAt(handle, reason, code)) continue
      loose.push({ path, reason })
      continue
    }
    const fieldByIndex = /^formConfig\.fields\[(\d+)\]/.exec(path)
    const fieldByKey = /^formConfig\.fields\.([^.[\]]+)$/.exec(path)
    if (fieldByIndex !== null || fieldByKey !== null) {
      const field =
        fieldByIndex !== null
          ? draft.fields[Number(fieldByIndex[1])]
          : draft.fields.find((one) => one.key === fieldByKey![1])
      if (field !== undefined) {
        placed.push({
          block: 'form',
          code:
            reason === 'field-unnamed'
              ? 'field-unnamed'
              : reason === 'date-window-empty'
                ? 'field-date-window'
                : reason === 'field-duplicate'
                  ? 'field-duplicate'
                  : reason === 'field-type-change-requires-new-id'
                    ? 'field-retyped'
                    : 'field-invalid',
          entity: { kind: 'field', key: field.key },
          subject: field.label.trim(),
          tone: 'error',
          reason,
        })
        continue
      }
    }
    const stageAt = /^reviewPolicy\.(normal|escalation)\.stages\[(\d+)\](?:\.(.+))?$/.exec(path)
    if (stageAt !== null) {
      const stage = draft.stages.filter((one) => one.chain === stageAt[1])[Number(stageAt[2])]
      if (stage !== undefined) {
        placed.push({
          block: stage.chain === 'normal' ? 'review' : 'escalation',
          code:
            reason === 'policy-label-invalid'
              ? 'stage-unnamed'
              : reason === 'policy-node-type-required' ||
                  reason === 'policy-roles-required' ||
                  reason === 'policy-role-required'
                ? 'stage-unset'
                : reason.startsWith('policy-quorum')
                  ? 'stage-quorum'
                  : 'stage-refused',
          entity: { kind: 'stage', key: stage.key },
          subject: stage.label.trim(),
          tone: 'error',
          reason,
        })
        continue
      }
    }
    if (path === 'reviewPolicy.normal.stages' && reason === 'policy-stages-required') {
      placed.push({
        block: 'review',
        code: 'stages-required',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path === 'reviewPolicy.escalation.stages' && reason === 'policy-escalation-required') {
      placed.push({
        block: 'escalation',
        code: 'escalation-required',
        tone: 'error',
        reason,
      })
      continue
    }
    const routeAt = /^reviewPolicy\.(normal|escalation)\b/.exec(path)
    if (routeAt !== null && reason === 'policy-stages-too-many') {
      placed.push({
        block: routeAt[1] === 'escalation' ? 'escalation' : 'review',
        code: 'stages-too-many',
        tone: 'error',
        values: { max: MAX_STAGES_PER_ROUTE },
        reason,
      })
      continue
    }
    if (path.startsWith('reviewPolicy')) {
      // said on the route it is about, not always on the first one
      placed.push({
        block: routeAt?.[1] === 'escalation' ? 'escalation' : 'review',
        code: 'policy-refused',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path === 'entryChannels') {
      placed.push({
        block: 'channels',
        code: reason === 'entry-channels-frozen' ? 'channels-frozen' : 'channels-required',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path === 'scoreGroupId') {
      placed.push({ block: 'basics', code: 'group-gone', tone: 'error', reason })
      continue
    }
    if (path === 'itemType') {
      placed.push({
        block: 'mode',
        code: reason === 'item-type-frozen' ? 'mode-frozen' : 'mode-unavailable',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path.startsWith('displayConfig.entrySummary')) {
      placed.push({
        block: 'summary',
        code: 'summary-invalid',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path.startsWith('scoringConfig.aggregator') || path.startsWith('aggregator')) {
      placed.push({
        block: 'counts',
        code: 'folding-refused',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path.startsWith('scoringConfig.recognitions')) {
      placed.push({
        block: 'recognitions',
        code:
          reason === 'recognition-without-determiner'
            ? 'recognition-in-automatic'
            : 'recognitions-refused',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path.startsWith('scoringConfig.bindings')) {
      placed.push({
        block: 'parameters',
        code: 'parameters-refused',
        tone: 'error',
        reason,
      })
      continue
    }
    if (path.startsWith('scoringConfig') || path.startsWith('calculator')) {
      placed.push({
        block: tableIn(draft.scoring) === null ? 'method' : 'table',
        code:
          reason === 'calculator-not-installed'
            ? 'calculator-gone'
            : reason === 'output-not-a-score-amount'
              ? 'calculator-output'
              : reason === 'recognition-without-determiner'
                ? 'recognition-in-automatic'
                : 'calculator-refused',
        tone: 'error',
        reason,
      })
      continue
    }
    // the whole form, or a configuration too large to keep - which only the
    // form can make it, since every other part is capped where it is typed
    if (path === 'formConfig' || path === 'formConfig.fields' || path === 'config') {
      placed.push({ block: 'form', code: 'form-refused', tone: 'error', reason })
      continue
    }
    loose.push({ path, reason })
  }
  return { placed, loose }
}

/** one list out of two, the local reading first: the same thing is said once */
export const mergedProblems = (
  local: readonly EditorProblem[],
  server: readonly EditorProblem[],
): readonly EditorProblem[] => {
  const keyOf = (one: EditorProblem) =>
    `${one.block}:${one.entity === undefined ? '' : JSON.stringify(one.entity)}`
  const taken = new Set(local.map(keyOf))
  return [...local, ...server.filter((one) => !taken.has(keyOf(one)))]
}

const parameterTitleOf = (contract: Contract | null, parameter: string, locale: string): string => {
  const schema = parameterSchemaOf(contract, parameter)
  return schema === undefined ? parameter : displayTitle(schema, parameter, locale)
}

/** the words a parameter goes by, for a row or a panel title */
export const parameterTitle = (
  contract: Contract | null,
  parameter: string,
  locale: string,
): string => {
  const schema = parameterSchemaOf(contract, parameter)
  return schema === undefined ? parameter : displayTitle(schema, parameter, locale)
}

export const parameterDescription = (
  contract: Contract | null,
  parameter: string,
  locale: string,
): string | undefined => {
  const schema = parameterSchemaOf(contract, parameter)
  return schema === undefined ? undefined : displayDescription(schema, locale)
}

/** a fresh determination for one parameter, named after it */
export const freshRecognition = (
  contract: Contract | null,
  parameter: string,
  locale: string,
): RecognitionDraft => ({
  id: null,
  label: parameterTitle(contract, parameter, locale),
  description: parameterDescription(contract, parameter, locale) ?? '',
  refinement: null,
  fieldId: null,
})

export { SUMMARY_FIELDS_MOST }
