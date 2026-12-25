import type { DateRange } from '@qualy/ui/date-range-picker'
import { parseNote, writeNote } from '../batch/note-markdown.ts'
import { dayAfter, lastDay } from '../entry/model.ts'
import { type ResponseTerms, sameTerms } from '../../review/terms.ts'
import type { BatchDto } from '../phase/model.ts'

// What a round is called and covers, and how long it gives anybody to answer,
// as its settings page edits them: what is saved, what stands on the page
// until it is, and what of it a save sends.

export interface Basics {
  readonly name: string
  /** the first and the last day material counts from, both inside */
  readonly range: DateRange
  readonly timezone: string
  /** the round's note, in its own markup (batch/note-markdown.ts) */
  readonly note: string
  /** how long somebody may be given to answer; null while the round sets no deadlines */
  readonly terms: ResponseTerms | null
}

export type BasicField = keyof Basics

const FIELDS: readonly BasicField[] = ['name', 'range', 'timezone', 'note', 'terms']

/** the part of the settings a field is in */
export const partOf = (field: BasicField): 'basics' | 'terms' =>
  field === 'terms' ? 'terms' : 'basics'

/** a note as the editor would have written it, so one stored otherwise is not a change of its own */
const noteAsWritten = (text: string): string => writeNote(parseNote(text))

export const basicsOf = (batch: BatchDto): Basics => ({
  name: batch.name,
  // stored `[start, end)`: the day named by `end` is not part of it
  range: { start: batch.materialRange.start, end: lastDay(batch.materialRange.end) },
  timezone: batch.timezone,
  note: batch.descriptionMd ?? '',
  terms: batch.response?.terms ?? null,
})

const same = (field: BasicField, saved: Basics, shown: Basics): boolean => {
  if (field === 'range') {
    return saved.range.start === shown.range.start && saved.range.end === shown.range.end
  }
  if (field === 'note') return noteAsWritten(saved.note) === noteAsWritten(shown.note)
  if (field === 'terms') return sameTerms(saved.terms, shown.terms)
  return saved[field].trim() === shown[field].trim()
}

/** what differs from what is saved, in the order the page shows it */
export const editedFields = (saved: Basics, shown: Basics): readonly BasicField[] =>
  FIELDS.filter((field) => !same(field, saved, shown))

/** whether it can be saved as it stands: a name, and a range with both its ends */
export const savable = (shown: Basics): boolean =>
  shown.name.trim() !== '' && shown.range.start !== '' && shown.range.end !== ''

/** what a save sends: what was changed, and nothing somebody else may have changed meanwhile */
export const basicsPayload = (fields: readonly BasicField[], shown: Basics) => ({
  ...(fields.includes('name') ? { name: shown.name.trim() } : {}),
  ...(fields.includes('range')
    ? { materialRange: { start: shown.range.start, end: dayAfter(shown.range.end) } }
    : {}),
  ...(fields.includes('timezone') ? { timezone: shown.timezone } : {}),
  ...(fields.includes('note')
    ? { descriptionMd: shown.note.trim() === '' ? null : shown.note }
    : {}),
  ...(fields.includes('terms') ? { responseTerms: shown.terms } : {}),
})

/** how many days a range takes in, its two ends counted; null while one is missing */
export const daysIn = (range: DateRange): number | null =>
  range.start === '' || range.end === ''
    ? null
    : Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86_400_000) + 1
