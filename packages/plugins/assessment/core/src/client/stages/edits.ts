import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import type { Selection } from '@qualy/web-table/choosing'
import type { Stage } from './plan.ts'

// What somebody has written over the stages and not saved yet: for each stage
// only what differs from what is kept, so that a plan changed by somebody else
// meanwhile is read with their changes and one's own together.

export type StagePerson = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getPhasePeople'
>['people'][number]

/** the people a stage is open to only */
export interface OpenTo {
  readonly ids: readonly string[]
  /** as they were chosen, by units and one by one, for the choice to be gone on with */
  readonly chosen: Selection<StagePerson>
}

export interface StageEdit {
  readonly name?: string
  readonly description?: string
  readonly note?: string
  readonly opens?: readonly string[]
  readonly items?: readonly string[]
  /** null is everybody */
  readonly people?: OpenTo | null | undefined
}

export type Edits = ReadonlyMap<string, StageEdit>

export const NO_EDITS: Edits = new Map()

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((one) => b.includes(one))

/** what of an edit still says something other than what is kept */
const told = (stage: Stage, edit: StageEdit): StageEdit => ({
  ...(edit.name === undefined || edit.name === stage.name ? {} : { name: edit.name }),
  ...(edit.description === undefined || edit.description === stage.description
    ? {}
    : { description: edit.description }),
  ...(edit.note === undefined || edit.note === stage.note ? {} : { note: edit.note }),
  ...(edit.opens === undefined || sameSet(edit.opens, stage.opens) ? {} : { opens: edit.opens }),
  ...(edit.items === undefined || sameSet(edit.items, stage.items) ? {} : { items: edit.items }),
  // whom a stage is open to is not read with it: only that it is everybody can be told
  ...(edit.people === undefined || (edit.people === null && stage.admits === null)
    ? {}
    : { people: edit.people }),
})

/** the edits that are left once each is held against what is kept; a stage that is gone takes its own along */
export const standing = (stages: readonly Stage[], edits: Edits): Edits =>
  new Map(
    stages.flatMap((stage) => {
      const edit = edits.get(stage.id)
      if (edit === undefined) return []
      const left = told(stage, edit)
      return Object.keys(left).length === 0 ? [] : [[stage.id, left] as const]
    }),
  )

export const withEdit = (edits: Edits, id: string, edit: StageEdit): Edits =>
  new Map(edits).set(id, { ...edits.get(id), ...edit })

/** a stage as it would be kept */
export const edited = (stage: Stage, edit: StageEdit | undefined): Stage =>
  edit === undefined
    ? stage
    : {
        ...stage,
        name: edit.name ?? stage.name,
        description: edit.description ?? stage.description,
        note: edit.note ?? stage.note,
        opens: edit.opens ?? stage.opens,
        items: edit.items ?? stage.items,
        admits: edit.people === undefined ? stage.admits : (edit.people?.ids.length ?? null),
      }

/** one thing that is different and not saved */
export type Unsaved = { readonly id: string; readonly stage: string } & (
  | { readonly of: 'opened' | 'closed'; readonly codes: readonly string[] }
  | { readonly of: 'name' | 'description' | 'note' | 'items' | 'people' }
)

/** all of it, stage by stage, each named as it is kept */
export const unsavedOf = (
  stages: readonly Stage[],
  edits: Edits,
  order: readonly string[],
): readonly Unsaved[] =>
  stages.flatMap((stage): readonly Unsaved[] => {
    const edit = edits.get(stage.id)
    if (edit === undefined) return []
    const at = { id: stage.id, stage: stage.name }
    const now = edit.opens ?? stage.opens
    const opened = order.filter((code) => now.includes(code) && !stage.opens.includes(code))
    const closed = order.filter((code) => !now.includes(code) && stage.opens.includes(code))
    return [
      ...(opened.length === 0 ? [] : [{ ...at, of: 'opened' as const, codes: opened }]),
      ...(closed.length === 0 ? [] : [{ ...at, of: 'closed' as const, codes: closed }]),
      ...(['name', 'description', 'note', 'items', 'people'] as const).flatMap((of) =>
        edit[of] === undefined ? [] : [{ ...at, of }],
      ),
    ]
  })

/** something is filed in a stage, and nobody can deal with it in that one or any after it */
export interface Gap {
  readonly stage: string
  readonly opens: string
  readonly closes: string
}

const LEADS: readonly (readonly [string, string])[] = [
  ['assessment.entry.submit', 'assessment.review.process'],
  ['assessment.entry.appeal', 'assessment.review.process'],
  ['assessment.entry.create', 'assessment.entry.submit'],
]

/** what the stages open last that leads nowhere; what is over leads where it led */
export const gapsOf = (stages: readonly Stage[]): readonly Gap[] =>
  LEADS.flatMap(([opens, closes]) => {
    const last = stages.findLastIndex((stage) => stage.opens.includes(opens))
    const stage = stages[last]
    return stage === undefined ||
      stage.standing === 'over' ||
      stages.slice(last).some((one) => one.opens.includes(closes))
      ? []
      : [{ stage: stage.name, opens, closes }]
  })
