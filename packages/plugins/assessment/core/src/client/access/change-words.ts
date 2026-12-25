import type { ChangeDto, DutyRefDto } from './dto.ts'
import { isLoss, unitWord } from './words.ts'
import * as m from '#messages'

// What a change of the organization's makes of the review at its unit, in a
// few words.

export interface Effect {
  readonly says: string
  readonly tone: 'lack' | 'gain' | 'quiet'
  /** the step it leaves without anybody */
  readonly dutyId: string | null
}

export const effectOf = (change: ChangeDto): Effect | null => {
  const quiet = (says: string): Effect => ({ says, tone: 'quiet', dutyId: null })
  if (change.review === null) {
    return change.kind === 'narrowed' ? quiet(m.access_effectNarrowed()) : null
  }
  const { effect } = change.review
  if (effect === null) return isLoss(change.kind) ? null : quiet(m.access_effectUnused())
  const { now, after, dutyId } = effect
  if (isLoss(change.kind)) {
    return now === 0
      ? { says: m.access_effectNobody({ unit: unitWord(change) }), tone: 'lack', dutyId }
      : quiet(m.access_effectLeft({ count: now }))
  }
  if (after === now) return null
  return {
    says: now === 0 ? m.access_effectFirst() : m.access_effectMore({ was: now, is: after }),
    tone: 'gain',
    dutyId,
  }
}

/** a step of review as it is named where it stands by itself */
export const dutyName = (duty: Pick<DutyRefDto, 'unitId' | 'unitName' | 'steps'>): string =>
  [unitWord(duty), duty.steps[0] ?? ''].filter((one) => one !== '').join(m.records_comma())
