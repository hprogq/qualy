import type { Message } from '@qualy/i18n-contract'
import type { ClaimStanding } from '../../round-claims/states.ts'
import { RING_OF } from '../round-claims/standing.ts'
import type { PartTone } from '@qualy/web-table/part-bar'
import * as m from '#messages'

// How a record stands to whoever made it: it is determined the moment it is
// made, so what there is to tell is only what became of it since - somebody
// contests it, or it did not hold.

export const OFFICE_STATE: Readonly<Record<ClaimStanding, Message>> = {
  stuck: m.records_stateStuck,
  owner: m.office_stateAsked,
  review: m.office_stateContested,
  refused: m.office_stateOverturned,
  settled: m.claims_stateRecorded,
  off: m.items_statusVoided,
  gone: m.office_stateRevoked,
}

export const OFFICE_TONE: Readonly<Record<ClaimStanding, PartTone>> = {
  stuck: 'halted',
  owner: 'due',
  review: 'ink',
  refused: 'past',
  settled: 'settled',
  off: 'none',
  gone: 'none',
}

export { RING_OF }

/** a record somebody has to do something about, said louder on its line */
export const waitsOn = (state: ClaimStanding): boolean => state === 'owner' || state === 'stuck'
