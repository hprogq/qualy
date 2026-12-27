import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import { identityPartsOf, type LinePart, lineOf } from '../../entry/identity.ts'
import { answerOf, type EntryDto, fieldsOf, type ItemDto } from '../entry/model.ts'

// A claim as every page of a round shows it: which of five states it is in,
// what it is called and how far its review has got. Worked out here, away
// from the drawing, so a ring in one list and a word in another never
// disagree about the same claim.

/** how far one claim's review has got, as the lists read it */
export type CourseDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listMyCourses'
>['courses'][number]

/**
 * What a claim is waiting for, the more it needs its owner the further up:
 * something of them, their handing it in, somebody else; and then how it was
 * decided. One given up or taken back is in none of the lists.
 */
export type ClaimState = 'todo' | 'draft' | 'review' | 'refused' | 'settled' | 'gone'

/** the states a list has a part for, in the order it shows them */
export const LISTED = ['todo', 'draft', 'review', 'refused', 'settled'] as const
export type ListedState = (typeof LISTED)[number]

export const byOffice = (entry: Pick<EntryDto, 'source'>): boolean =>
  entry.source === 'record' || entry.source === 'import'

export const claimStateOf = (
  entry: Pick<EntryDto, 'status' | 'supplement' | 'reviseBy' | 'openRound'>,
): ClaimState => {
  if (entry.status === 'voided') return 'gone'
  // asked for more, or sent back - also while they are at putting it right
  if (entry.supplement !== null || entry.status === 'needs_revision') return 'todo'
  if (entry.status === 'draft') return entry.reviseBy === null ? 'draft' : 'todo'
  // a decided claim that is contested or looked at again is out once more
  if (entry.status === 'in_review' || entry.openRound !== null) return 'review'
  return entry.status === 'approved' ? 'settled' : 'refused'
}

/** until when its owner has to act; null where nothing waits on them, or no deadline was set */
export const dueOf = (entry: Pick<EntryDto, 'supplement' | 'reviseBy'>): number | null => {
  const at = entry.supplement?.dueAt ?? entry.reviseBy
  return at === null ? null : Date.parse(at)
}

/** how a claim stands that counts for nothing, in the order a count of them is said */
export const OFF_ACCOUNT = ['asked', 'returned', 'review', 'draft', 'refused'] as const
export type OffAccount = (typeof OFF_ACCOUNT)[number]

export const offAccountOf = ({ state, entry }: Pick<Claim, 'state' | 'entry'>): OffAccount | null =>
  state === 'todo'
    ? entry.supplement !== null
      ? 'asked'
      : 'returned'
    : state === 'review' || state === 'draft' || state === 'refused'
      ? state
      : null

/** what a claim is called: the answers its question tells its claims apart by */
export const claimNameOf = (
  entry: Pick<EntryDto, 'currentRevision'>,
  item: Pick<ItemDto, 'currentRevision'>,
): readonly LinePart[] =>
  lineOf(
    identityPartsOf({
      formConfig: item.currentRevision?.formConfig,
      displayConfig: item.currentRevision?.displayConfig,
      payload: entry.currentRevision?.payload,
    }),
  )

/** what a piece of its ring says; the kit gives each its colour (@qualy/ui/ring) */
type Tone = 'settled' | 'ink' | 'due' | 'past' | 'ahead'

/** how far along it is: a piece for each step, and what stands in the middle */
export interface RingLook {
  readonly pieces: readonly Tone[]
  readonly mark: 'check' | 'cross' | 'due' | undefined
  readonly faint: boolean
}

const run = (tone: Tone, count: number): readonly Tone[] =>
  Array.from({ length: Math.max(0, count) }, () => tone)

export const ringOf = (
  state: ClaimState,
  /** the steps behind it and all there are; none for a claim no round was ever held on */
  course: { readonly done: number; readonly total: number } | null,
): RingLook => {
  const total = Math.max(1, course?.total ?? 1)
  const done = Math.min(total, course?.done ?? 0)
  switch (state) {
    case 'settled':
      return { pieces: run('settled', total), mark: 'check', faint: false }
    case 'refused':
      return {
        pieces: [...run('past', Math.max(1, done)), ...run('ahead', total - Math.max(1, done))],
        mark: 'cross',
        faint: false,
      }
    case 'todo':
      return {
        pieces: [...run('ink', done), 'due' as const, ...run('ahead', total - done - 1)],
        mark: 'due',
        faint: false,
      }
    case 'review':
      return {
        pieces: [...run('ink', done), 'past' as const, ...run('ahead', total - done - 1)],
        mark: undefined,
        faint: false,
      }
    default:
      return { pieces: [], mark: state === 'gone' ? 'cross' : undefined, faint: true }
  }
}

/** in a round that is over nothing calls for its owner any more, and no ring says it does */
export const restingState = (state: ClaimState, over: boolean): ClaimState =>
  over && state === 'todo' ? 'review' : state

/** a group questions stand in, as far as saying where one stands needs it */
export interface GroupDto {
  readonly id: string
  readonly parentGroupId: string | null
  readonly name: string
}

/** the names of the groups a question stands in, outermost first */
export const pathOf = (
  item: Pick<ItemDto, 'scoreGroupId'>,
  groups: readonly GroupDto[],
): readonly string[] => {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const path: string[] = []
  let at = byId.get(item.scoreGroupId)
  // a saved tree has no cycle; the bound keeps a bad one from hanging the page
  for (let depth = 0; at !== undefined && depth < 32; depth += 1) {
    path.unshift(at.name)
    at = at.parentGroupId === null ? undefined : byId.get(at.parentGroupId)
  }
  return path
}

/** as much of a name as the head of a page is sure to hold in the hand, in full-width letters */
const HEAD_HOLDS = 24

/**
 * What stands under the name of a question that has a page of its own in the hand:
 * the groups it is in, and where the head may have cut the name short, that again
 * in full.
 */
export const handPathOf = (
  item: Pick<ItemDto, 'scoreGroupId' | 'title'>,
  groups: readonly GroupDto[],
): string => {
  const wide = [...item.title].reduce((sum, letter) => sum + (letter > '\u2e7f' ? 1 : 0.55), 0)
  return [...pathOf(item, groups), ...(wide > HEAD_HOLDS ? [item.title] : [])].join(' / ')
}

/** one of the claims of a list, with everything a row says of it */
export interface Claim {
  readonly id: string
  readonly entry: EntryDto
  readonly item: ItemDto
  /** the groups its question stands in, outermost first */
  readonly path: readonly string[]
  readonly state: ClaimState
  readonly name: readonly LinePart[]
  /** how far its review has got; null where none was ever held */
  readonly course: CourseDto | null
  /** a result its owner has not opened yet */
  readonly fresh: boolean
  /** what it counts for, as the scorer has it; null while it counts for nothing */
  readonly worth: string | null
}

/** everything a claim says that somebody may look for it by */
export const wordsOf = (claim: Claim): string => {
  const payload = (claim.entry.currentRevision?.payload ?? {}) as Record<string, unknown>
  const said = fieldsOf(claim.item.currentRevision?.formConfig).flatMap((field) => {
    const value = answerOf(payload, field.key)
    return typeof value === 'string' || typeof value === 'number' ? [String(value)] : []
  })
  return [claim.item.title, ...claim.name.map((part) => part.value), ...said]
    .join(' ')
    .toLocaleLowerCase()
}
