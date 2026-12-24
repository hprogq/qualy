import { materializeField } from '@qualy/web-value-form/model'
import type { PolicyStage, ReviewPolicy } from '../../../../review/policy.ts'
import {
  fixedScoring,
  type PlainAggregator,
  SCORING_CONFIGURATION_VERSION,
  type ScoringConfiguration,
} from '../../../../scoring/configuration.ts'
import type { ItemDto } from '../../../entry/model.ts'
import type { StageDraft } from '../../StageSheet.tsx'
import { scoringDraftOf } from './reading.ts'
import { admittedSchemaOf, bytesOf, fieldFromSchema, parameterSchemaOf } from './schema.ts'
import { type Contract, type Draft, type FieldDraft, linkOf, type ScoringDraft } from './shape.ts'

// A draft of a question, written the way the api stores it.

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

const aggregatorOf = (draft: Draft): PlainAggregator => {
  const folding = foldingOf(draft)
  return folding.rule === 'max'
    ? { ref: 'max@1', config: {} }
    : folding.rule === 'top-n'
      ? { ref: 'top-n-sum@1', config: { n: folding.n } }
      : { ref: 'sum@1', config: {} }
}

const OWN_AGGREGATORS = new Set(['sum@1', 'max@1', 'top-n-sum@1'])

/** a calculated scoring as it is submitted, its determinations by their handles */
const draftScoringOf = (
  scoring: Extract<ScoringDraft, { method: 'calculated' }>,
  aggregator: { ref: string; config: unknown },
  contract: Contract | null,
) => ({
  version: SCORING_CONFIGURATION_VERSION,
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
export const spelled = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    typeof held === 'object' && held !== null && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1)))
      : held,
  )

/** whether a scoring that was worked on has come back to what is stored */
const saysTheSame = (
  scoring: Extract<ScoringDraft, { method: 'calculated' }>,
  original: ScoringConfiguration,
  contract: Contract | null,
): boolean => {
  const stored = scoringDraftOf(original)
  if (stored.method !== 'calculated') return false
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
  if (draft.scoring.method === 'unsupported') return draft.scoring.original
  if (draft.scoring.method === 'calculated') {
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
  return fixedScoring(draft.fixedValue.trim(), aggregator)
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
