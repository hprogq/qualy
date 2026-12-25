import { requiredOf } from '../../../entry/required.ts'
import type { ActionAvailability } from '../../entry/model.ts'
import { type HeldAct, type Hold, holdOf, type RoundState } from '../../entry/refusals.ts'
import type { Claim } from '../model.ts'

// What the owner may do with a claim of theirs, and why not where they may
// not. The server says of each act whether it is offered, held or not spoken
// of; what makes no sense while the claim stands as it does is left out here.

export const HIDDEN: ActionAvailability = { state: 'hidden', reason: null }

/** the owner's acts in the order a claim lives through them, for naming several at once */
const LIFE: readonly HeldAct[] = ['edit', 'submit', 'withdraw', 'abandon', 'appeal']

/** the acts on screen that are held, gathered by why: one stage usually holds several */
export const heldGroupsOf = (
  shown: ReadonlyMap<HeldAct, ActionAvailability>,
  round: RoundState,
): readonly { readonly key: string; readonly hold: Hold; readonly acts: readonly HeldAct[] }[] => {
  const groups = new Map<string, { hold: Hold; acts: HeldAct[] }>()
  for (const act of LIFE) {
    const can = shown.get(act)
    if (can?.state !== 'blocked') continue
    const hold = holdOf(can.reason, round)
    if (hold === null) continue
    const key = hold.why === 'phase' ? `phase:${hold.phase}` : hold.why
    const group = groups.get(key)
    if (group === undefined) groups.set(key, { hold, acts: [act] })
    else group.acts.push(act)
  }
  return [...groups].map(([key, group]) => ({ key, ...group }))
}

/** the reasons that are about this claim rather than the stage, each said once */
export const ownReasonsOf = (
  shown: ReadonlyMap<HeldAct, ActionAvailability>,
  round: RoundState,
): readonly (readonly [HeldAct, string])[] => {
  const told = new Set<string>()
  return LIFE.flatMap((act): readonly (readonly [HeldAct, string])[] => {
    const can = shown.get(act)
    if (can?.state !== 'blocked' || can.reason === null) return []
    if (holdOf(can.reason, round) !== null || told.has(can.reason)) return []
    told.add(can.reason)
    return [[act, can.reason]]
  })
}

export type OwnAct = 'give-up' | 'withdraw' | 'appeal' | 'write' | 'submit'

/** each act of the owner's and whether it may be taken now; one that makes no sense here is hidden */
export const ownActsOf = (
  { entry, item, state }: Claim,
  round: RoundState,
): ReadonlyMap<HeldAct, ActionAvailability> => {
  const can = entry.capabilities
  const declared = item.itemType === 'declaration'
  // a draft that lacks nothing can be handed in from here, without its form
  const form = item.currentRevision?.formConfig
  const complete =
    state === 'draft' &&
    can.submit.state !== 'hidden' &&
    requiredOf(form, { formConfig: form, payload: entry.currentRevision?.payload }).missing
      .length === 0
  // Sent back, the way on is to rewrite it and hand it in from the form. But
  // editing and submitting are two gates: where only submitting is open the
  // form is no way in, and handing it in as it stands is the one press left.
  const asItStands =
    declared || complete || (can.edit.state !== 'available' && can.submit.state === 'available')
  const decided = state === 'refused' || state === 'settled'
  const owed = state === 'todo' || state === 'draft'
  /**
   * While a claim is still on its way there is nothing to appeal, and once it
   * is being looked at nothing to take back: such an act is not spoken of at
   * all, unless it is the stage alone that holds it.
   */
  const spoken = (act: ActionAvailability, fits: boolean) =>
    act.state === 'blocked' && !fits && holdOf(act.reason, round) === null ? HIDDEN : act
  return new Map([
    ['abandon', can.abandon],
    ['appeal', decided ? can.appeal : can.appeal.state === 'available' ? can.appeal : HIDDEN],
    ['withdraw', spoken(can.withdraw, false)],
    ['edit', declared ? HIDDEN : spoken(can.edit, owed)],
    ['submit', asItStands ? spoken(can.submit, owed) : HIDDEN],
  ])
}
