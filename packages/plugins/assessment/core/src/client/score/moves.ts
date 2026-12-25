import type { ApiResult } from '@qualy/web-runtime/api'
import type { MoveKind } from '../../history/move-kinds.ts'
import type { assessmentApi } from '../api.ts'
import { points, titleOf } from '../claims/words.ts'
import * as m from '#messages'

// What moved a total, in words: what it was about, what was done, and why it
// added less than it is worth.

export type ScoreMove = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listMyScoreMoves'
>['items'][number]

const DONE: Readonly<Record<MoveKind, () => string>> = {
  begun: m.score_moveBegun,
  joined: m.score_moveJoined,
  approved: m.score_moveApproved,
  recorded: m.claims_actRecorded,
  counted: m.claims_actCounted,
  redetermined: m.staff_redetermine,
  revoked: m.staff_voidEntry,
  'given-up': m.claims_actAbandoned,
  returned: m.claims_actReturned,
  'item-granted': m.score_moveItemPublished,
  'item-rescored': m.score_moveRuleChanged,
  'item-moved': m.score_moveItemMoved,
  'item-stopped': m.score_moveItemStopped,
  'item-restored': m.score_moveItemRestored,
  'group-limited': m.score_moveLimitChanged,
  'group-moved': m.score_moveGroupsChanged,
}

/** the kinds that put points on the account; the others take away or go round */
const ADDING: ReadonlySet<MoveKind> = new Set(['approved', 'recorded', 'counted'])

const heldWord = ({ kind, by, held }: ScoreMove): string | null => {
  if (held === null) return null
  const none = Number(by) === 0
  if (held === 'not-counted') return none ? m.score_heldByRule() : m.score_heldByRulePart()
  if (!ADDING.has(kind)) return m.score_heldByLimitOther()
  return none ? m.score_heldByLimit() : m.score_heldByLimitPart()
}

/** what was done, and why it is not worth what the claim is, if it is not */
export const moveWords = (move: ScoreMove): readonly string[] => {
  const held = heldWord(move)
  return held === null ? [DONE[move.kind]()] : [DONE[move.kind](), held]
}

/** the claim, the question or the group it was about; the first of several, and how many */
export const moveTitle = (move: ScoreMove): string => {
  const [claim] = move.claims
  if (claim !== undefined) {
    const title = titleOf(claim.name, claim.itemTitle)
    return move.count > 1 ? m.score_andMoreClaims({ first: title, count: move.count }) : title
  }
  const [named] = move.named
  if (named !== undefined)
    return move.count > 1 ? m.score_andMore({ first: named.name, count: move.count }) : named.name
  return m.items_modeAutomatic()
}

/** a change with its sign */
export const signed = (value: string): string =>
  Number(value) > 0 ? `+${points(value)}` : points(value)
