import {
  CalendarIcon,
  HashIcon,
  ListIcon,
  type LucideIcon,
  ToggleLeftIcon,
  TypeIcon,
} from 'lucide-react'
import type * as E from '../../errors.ts'
import type { ColumnKind, DictionaryColumn } from '../api.ts'
import { uploadWords } from './refusal-words.ts'
import * as m from '#messages'

/** every way a dictionary refuses something; a new one does not compile until it is worded */
export type DictionaryRefusal =
  | E.DictionaryChanged
  | E.DictionaryNotFound
  | E.DictionaryRefused
  | E.DictionaryImportRefused

const REFUSED: Readonly<Record<E.DictionaryRefused['reason'], () => string>> = {
  'nothing-new': m.dictionary_refusedNothingNew,
  empty: m.dictionary_refusedEmpty,
  'not-published': m.dictionary_refusedNotPublished,
  'too-many': m.dictionary_refusedTooMany,
  'one-name': m.dictionary_refusedOneName,
}

/** what is the matter with a file nothing can be taken from */
const fileWords = (reason: string): string => {
  switch (reason) {
    case 'locked':
      return m.bring_locked()
    case 'kind':
      return m.bring_kind()
    case 'broken':
      return m.bring_broken()
    case 'too-long':
      return m.bring_tooLong()
    case 'no-table':
      return m.bring_noTable()
    case 'busy':
      return m.bring_busy()
    case 'gone':
      return m.bring_gone()
    default:
      return uploadWords(reason)
  }
}

export const dictionaryWords = (refusal: DictionaryRefusal): string => {
  switch (refusal._tag) {
    case 'ASSESSMENT_DICTIONARY_CHANGED':
      return m.dictionary_refusedChanged()
    case 'ASSESSMENT_DICTIONARY_NOT_FOUND':
      return m.dictionary_refusedNotFound()
    case 'ASSESSMENT_DICTIONARY_REFUSED':
      return REFUSED[refusal.reason]()
    case 'ASSESSMENT_DICTIONARY_IMPORT_REFUSED':
      return fileWords(refusal.reason)
  }
}

/** what a column is for, by its name and its drawing */
export const KIND: Readonly<Record<ColumnKind, readonly [() => string, LucideIcon]>> = {
  text: [m.columns_text, TypeIcon],
  number: [m.columns_number, HashIcon],
  date: [m.columns_date, CalendarIcon],
  choice: [m.columns_choice, ListIcon],
  flag: [m.columns_flag, ToggleLeftIcon],
}

export const roleWords = (role: DictionaryColumn['role']): string =>
  role === 'name' ? m.columns_name() : role === 'other-names' ? m.columns_otherNames() : ''

/** what stands in a cell, as it is read; a word nobody expects there is shown as it is */
export const cellWords = ({ kind }: Pick<DictionaryColumn, 'kind'>, cell: string): string =>
  kind === 'flag' ? (cell === 'true' ? m.rows_yes() : cell === 'false' ? m.rows_no() : cell) : cell

/** how many rows a file brought and how many it wrote anew, each where there are any */
export const broughtWords = ({
  fresh,
  changed,
}: {
  readonly fresh: number
  readonly changed: number
}): readonly string[] => [
  ...(fresh > 0 ? [m.bring_fresh({ count: fresh })] : []),
  ...(changed > 0 ? [m.bring_changed({ count: changed })] : []),
]
