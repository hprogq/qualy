import type { AtomicSchema, ChoiceSchema } from '@qualy/value-schema'
import { summaryFieldIdsOf } from '../../../../entry/summary.ts'
import { type PolicyStage, readPolicy, type ReviewPolicy } from '../../../../review/policy.ts'
import {
  FIXED_REF,
  SCORING_CONFIGURATION_VERSION,
  type ScoringConfiguration,
  versionOf,
} from '../../../../scoring/configuration.ts'
import type { QuestionContent } from '../../../../surfaces.ts'
import type { ItemDto } from '../../../entry/model.ts'
import type { StageDraft } from './shape.ts'
import type { ItemOptions } from '../../options.ts'
import {
  blankField,
  type Draft,
  type FieldDraft,
  type FieldType,
  handleFor,
  type Mode,
  nextStageId,
  own,
  said,
  type ScoringDraft,
} from './shape.ts'

// What is stored of a question, read into a draft of it: as it stands, as
// another version had it, as a copy of another question, or as proposed.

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
    // a field that names no identity of its own is known by its key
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

export const scoringDraftOf = (stored: unknown): ScoringDraft => {
  if (stored === null || stored === undefined) return { method: 'fixed' }
  if (versionOf(stored) !== SCORING_CONFIGURATION_VERSION) {
    return { method: 'unsupported', original: stored }
  }
  const original = stored as ScoringConfiguration
  if (original.calculator.ref === FIXED_REF) return { method: 'fixed' }
  return {
    method: 'calculated',
    original,
    calculator: original.calculator,
    configured: true,
    // the stored form is keyed by identity; the draft form by handle, and
    // an existing fact's handle is that identity
    recognitions: Object.fromEntries(
      Object.entries(original.recognitions).map(([id, one]) => {
        const refinement = tidyChoice(one.refinement)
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
      Object.entries(original.bindings).map(([parameter, binding]) => [
        parameter,
        binding.kind === 'recognition'
          ? { kind: 'recognition' as const, handle: binding.recognitionId }
          : binding,
      ]),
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
  if (draft.scoring.method !== 'calculated') return draft
  const { aside, before, apart, ...scoring } = draft.scoring
  return aside === undefined && before === undefined && apart === undefined
    ? draft
    : { ...draft, scoring }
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
const minted = (current: Draft, sent: Draft, stored: ScoringConfiguration): Draft => {
  if (current.scoring.method !== 'calculated' || sent.scoring.method !== 'calculated')
    return current
  const ids = new Map<string, string>()
  for (const [parameter, binding] of Object.entries(sent.scoring.bindings)) {
    if (binding.kind !== 'recognition') continue
    if (own(sent.scoring.recognitions, binding.handle)?.id !== null) continue
    const now = own(stored.bindings, parameter)
    if (now?.kind === 'recognition') ids.set(binding.handle, now.recognitionId)
  }
  const { recognitions, bindings } = current.scoring
  // only a determination still waiting for its id takes one
  const renamed = (handle: string): string | undefined =>
    own(recognitions, handle)?.id === null ? ids.get(handle) : undefined
  if (![...ids.keys()].some((handle) => renamed(handle) !== undefined)) return current
  return {
    ...current,
    scoring: {
      ...current.scoring,
      recognitions: Object.fromEntries(
        Object.entries(recognitions).map(([handle, one]) => {
          const id = renamed(handle)
          if (id === undefined) return [handle, one]
          // the field that came with it was saved with it, and stands by itself now
          const { brought: _brought, had: _had, ...determination } = one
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
  if (draft.scoring.method !== 'calculated') return draft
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

/**
 * What was written while a save was out, against what the save has stored:
 * the determinations it made go by the ids they were given, and one it let go
 * of is set up afresh where it has been taken back since.
 */
export const sinceSaved = (composed: Draft, sent: Draft, stored: unknown): Draft => {
  const current = withoutAside(composed)
  if (versionOf(stored) !== SCORING_CONFIGURATION_VERSION) return current
  const scoring = stored as ScoringConfiguration
  return withOwnDeterminations(
    minted(current, sent, scoring),
    new Set(Object.keys(scoring.recognitions)),
  )
}

/** whether the pen holds all of a question, which one it cannot read it does not */
export const copyable = (draft: Draft): boolean => draft.scoring.method !== 'unsupported'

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
