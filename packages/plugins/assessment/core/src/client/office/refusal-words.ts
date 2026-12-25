import type { ItemDto } from '../entry/model.ts'
import { recordedOnly } from '../entry/model.ts'
import * as m from '#messages'

// Why the office cannot record on somebody, and what they have already where
// it can: a few words beside their name.

/** why somebody is refused, whatever question is open */
const WHY: Readonly<Record<string, () => string>> = {
  'self-record-refused': m.office_whySelf,
  'account-ceiling-reached': m.office_whyRound,
  'participant-out-of-scope': m.office_whyPerson,
  'item-out-of-scope': m.office_whyItem,
  'phase-closed': m.office_shut,
  'no-active-phase': m.office_shut,
  'permission-not-held': m.office_whyScope,
}

const LIMITED: ReadonlySet<string> = new Set(['max-entries-reached', 'entry-ceiling-reached'])

/** what is said of a refusal by itself */
export const whyRefused = (reason: string | null): string =>
  WHY[reason ?? '']?.() ?? m.office_whyOther()

/** what is said beside somebody who may be recorded on, or may not */
export const targetNote = (
  person: { readonly has: number; readonly refused: string | null },
  question: { readonly maxEntries: number | null; readonly item: ItemDto | undefined },
): string | null => {
  const { has, refused } = person
  if (refused === null) return has > 0 ? m.office_hasSome({ count: has }) : null
  if (!LIMITED.has(refused)) return whyRefused(refused)
  // where only the office records and once at most, having one is what it says
  return question.maxEntries === 1 && question.item !== undefined && recordedOnly(question.item)
    ? m.claims_stateRecorded()
    : m.office_hasMost({ count: question.maxEntries ?? has })
}
