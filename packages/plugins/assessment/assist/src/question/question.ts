import type { AtomicSchema } from '@qualy/value-schema'
import {
  policyModeOf,
  readPolicy,
  type CreateItemInput,
  type ItemView,
  type ReviewPolicy,
} from '@qualy/plugin-assessment/plugin'
import type { FieldType } from '../item-card.ts'

// One question as this plugin works on it: every part of what is stored, by
// the names it is stored under, and none of it in words.
//
// It is read from what core serves and written back as what core takes. What
// this plugin has no word for - a pattern on a field, a determination that
// was narrowed - stays on the part it belongs to, and a way of scoring that
// is not touched goes back exactly as it came.

export interface FieldOption {
  readonly id?: string
  readonly value: string
  readonly label: string
  readonly enabled?: boolean
}

/** one field of the form, as the evidence kind of question keeps it */
export interface FormField {
  readonly id?: string
  readonly key: string
  readonly type: FieldType
  readonly label: string
  readonly description?: string
  readonly required?: boolean
  readonly options?: readonly FieldOption[]
  readonly maxCount?: number
  readonly inMaterialRange?: boolean
  readonly [other: string]: unknown
}

/** what a field is called across revisions; the oldest are known by their key */
export const fieldId = (field: FormField): string => field.id ?? field.key

/** where the arithmetic gets one of the things it has to be told about an entry */
export type Source =
  | { readonly kind: 'constant'; readonly value: unknown }
  | {
      /** a reviewer determines it, starting from what the field says */
      readonly kind: 'recognition'
      /** null until it is saved */
      readonly id: string | null
      readonly label: string
      readonly refinement: AtomicSchema | null
      readonly fieldId: string | null
    }

interface Reference {
  readonly ref: string
  readonly config: unknown
}
export interface Scoring {
  readonly calculator: Reference
  readonly aggregator: Reference
  readonly sources: Readonly<Record<string, Source>>
  /** the configuration this was read from, for as long as nothing in it changed */
  readonly stored?: unknown
}

export interface Question {
  readonly title: string
  readonly groupId: string
  /** the kind of question: one that is filed, or one everybody is given */
  readonly itemType: string
  readonly channels: readonly ('participant' | 'administrative')[]
  /** how many one person may have; null for any number */
  readonly most: number | null
  readonly fields: readonly FormField[]
  readonly scoring: Scoring
  readonly review: ReviewPolicy | 'none'
  readonly description: string
  readonly basis: string
  /** the fields a list tells entries apart by, where somebody chose them */
  readonly listed: readonly string[]
}

export const FILED = 'evidence'
export const GRANTED = 'constant'

/** every entry counts */
export const SUM: Reference = { ref: 'sum@1', config: {} }

/** a question nobody has said anything about yet */
export const blank = (title: string, groupId: string): Question => ({
  title,
  groupId,
  itemType: FILED,
  channels: ['participant'],
  most: 1,
  fields: [],
  scoring: { calculator: { ref: 'fixed@1', config: {} }, aggregator: SUM, sources: {} },
  review: { normal: [], escalation: [] },
  description: '',
  basis: '',
  listed: [],
})

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : {}
const wordsOf = (value: unknown): string => (typeof value === 'string' ? value : '')

const scoringFrom = (stored: unknown): Scoring => {
  const { calculator, aggregator, recognitions, bindings } = recordOf(
    stored,
  ) as Partial<Scoring> & {
    recognitions?: unknown
    bindings?: unknown
  }
  const known = recordOf(recognitions)
  return {
    calculator: calculator ?? { ref: '', config: null },
    aggregator: aggregator ?? SUM,
    sources: Object.fromEntries(
      Object.entries(recordOf(bindings)).map(([parameter, bound]): [string, Source] => {
        const { kind, value, recognitionId } = recordOf(bound)
        if (kind !== 'recognition') return [parameter, { kind: 'constant', value }]
        const id = String(recognitionId)
        const { label, refinement, defaultFromFieldId } = recordOf(known[id])
        return [
          parameter,
          {
            kind: 'recognition',
            id,
            label: wordsOf(label),
            refinement: (refinement ?? null) as AtomicSchema | null,
            fieldId: typeof defaultFromFieldId === 'string' ? defaultFromFieldId : null,
          },
        ]
      }),
    ),
    stored,
  }
}

/** a question as its current revision has it */
export const questionOf = (item: ItemView): Question => {
  const { currentRevision: revision } = item
  const display = recordOf(revision?.displayConfig)
  const { fieldIds } = recordOf(display['entrySummary'])
  const { fields } = recordOf(revision?.formConfig)
  return {
    title: item.title,
    groupId: item.scoreGroupId,
    itemType: item.itemType,
    channels: revision?.entryChannels ?? [],
    most: item.maxEntries,
    fields: Array.isArray(fields) ? (fields as FormField[]) : [],
    scoring: scoringFrom(revision?.scoringConfig),
    review:
      policyModeOf(revision?.reviewPolicy) === 'none' ? 'none' : readPolicy(revision?.reviewPolicy),
    description: wordsOf(display['description']),
    basis: wordsOf(display['basis']),
    listed: Array.isArray(fieldIds) ? fieldIds.map(String) : [],
  }
}

/** by which name a determination that is not saved yet goes in what is sent */
const handleFor = (parameter: string): string => `draft:${parameter}`

const scoringConfigOf = (scoring: Scoring): unknown => {
  const { calculator, aggregator, sources, stored } = scoring
  if (stored !== undefined) return { ...recordOf(stored), aggregator }
  // a fixed amount asks for nothing, and is kept in the older, shorter form
  if (calculator.ref === 'fixed@1') return { calculator, aggregator }
  return {
    version: 2,
    calculator,
    aggregator,
    recognitions: Object.entries(sources).flatMap(([parameter, source]) =>
      source.kind === 'recognition'
        ? [
            {
              handle: source.id ?? handleFor(parameter),
              ...(source.id === null ? {} : { id: source.id }),
              label: source.label,
              refinement: source.refinement,
              defaultFromFieldId: source.fieldId,
            },
          ]
        : [],
    ),
    bindings: Object.fromEntries(
      Object.entries(sources).map(([parameter, source]) => [
        parameter,
        source.kind === 'recognition'
          ? { kind: 'recognition', handle: source.id ?? handleFor(parameter) }
          : source,
      ]),
    ),
  }
}

const displayConfigOf = ({ description, basis, listed }: Question) => ({
  ...(description === '' ? {} : { description }),
  ...(basis === '' ? {} : { basis }),
  ...(listed.length === 0 ? {} : { entrySummary: { fieldIds: listed } }),
})

/** the question as core takes it, to be judged, created or saved */
export const inputOf = (question: Question): CreateItemInput => {
  const { itemType, title, groupId, most, channels, fields, scoring, review } = question
  const displayConfig = displayConfigOf(question)
  return {
    itemType,
    title,
    scoreGroupId: groupId,
    maxEntries: most,
    config: {
      entryChannels: channels,
      formConfig: itemType === GRANTED ? {} : { fields },
      scoringConfig: scoringConfigOf(scoring),
      reviewPolicy:
        review === 'none'
          ? { mode: 'none' }
          : { normal: { stages: review.normal }, escalation: { stages: review.escalation } },
      ...(Object.keys(displayConfig).length === 0 ? {} : { displayConfig }),
    },
  }
}

/**
 * The question as a revision keeps it, for the form to read like one. A
 * determination without an id yet goes by a name no revision has, which is
 * how the form tells the ones it has to have made.
 */
export const revisionOf = (question: Question): CreateItemInput['config'] => {
  const { config } = inputOf(question)
  const { stored, calculator, aggregator, sources } = question.scoring
  if (stored !== undefined || calculator.ref === 'fixed@1') return config
  const known = Object.entries(sources).flatMap(([parameter, source]) =>
    source.kind === 'recognition' ? [[parameter, source] as const] : [],
  )
  const idOf = (parameter: string, id: string | null) => id ?? `new-${parameter}`
  return {
    ...config,
    scoringConfig: {
      version: 2,
      calculator,
      aggregator,
      recognitions: Object.fromEntries(
        known.map(([parameter, { id, label, refinement, fieldId }]) => [
          idOf(parameter, id),
          { label, refinement, defaultFromFieldId: fieldId },
        ]),
      ),
      bindings: Object.fromEntries(
        Object.entries(sources).map(([parameter, source]) => [
          parameter,
          source.kind === 'recognition'
            ? { kind: 'recognition', recognitionId: idOf(parameter, source.id) }
            : source,
        ]),
      ),
    },
  }
}
