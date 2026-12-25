import { formatDateTime } from '@qualy/web-i18n'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import { zoneLabelOf } from '../batch/zone-label.ts'
import { lastDay } from '../entry/model.ts'
import { termsWords } from './terms.ts'
import * as m from '#messages'

// What was changed about the round's settings, in words: what somebody did,
// and for each thing that is different, what it was and what it is.

export type SettingsChangeDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listBatchChanges'
>['items'][number]
type Edit = SettingsChangeDto['edits'][number]

export interface ChangeLine {
  readonly name: string
  /** absent where only what was done to it is worth saying */
  readonly from?: string
  readonly to?: string
}

type Locale = Parameters<typeof formatDateTime>[1]

const day = (value: string, locale: Locale) =>
  formatDateTime(new Date(`${value}T00:00:00Z`), locale, 'date', 'UTC')

const rangeWords = (range: { start: string; end: string }, locale: Locale) =>
  m.settings_rangeWords({ start: day(range.start, locale), end: day(lastDay(range.end), locale) })

const quoted = (name: string) => m.settings_quoted({ name })

const lineOf = (edit: Edit, locale: Locale): ChangeLine => {
  switch (edit.of) {
    case 'name':
      return { name: m.settings_name(), from: edit.from, to: edit.to }
    case 'range':
      return {
        name: m.batch_materialRange(),
        from: rangeWords(edit.from, locale),
        to: rangeWords(edit.to, locale),
      }
    case 'timezone':
      return {
        name: m.settings_timezone(),
        from: zoneLabelOf(edit.from, locale).label,
        to: zoneLabelOf(edit.to, locale).label,
      }
    case 'description':
      return { name: m.settings_note() }
    case 'terms':
      return { name: m.settings_terms(), from: termsWords(edit.from), to: termsWords(edit.to) }
    case 'reason':
      return edit.was === null
        ? { name: quoted(edit.label) }
        : { name: quoted(edit.was), to: quoted(edit.label) }
  }
}

/** the reasons' own acts have names of their own; everything else is said by the part it is in */
const editedTitle = (edits: readonly Edit[]): string => {
  const reasons = edits.filter((edit) => edit.of === 'reason')
  const [first, ...more] = reasons
  if (first === undefined) {
    if (edits.every((edit) => edit.of === 'description')) return m.settings_changeNote()
    if (edits.every((edit) => edit.of === 'terms')) return m.settings_changeTerms()
    return (
      edits.some((edit) => edit.of === 'terms') ? m.settings_changeAny : m.settings_changeBasics
    )()
  }
  // one list alone, or more than one part of the settings at once
  if (reasons.length < edits.length || more.some((edit) => edit.act !== first.act)) {
    return m.settings_changeAny()
  }
  return m.settings_changeReason({
    act: first.act,
    did: more.length === 0 ? first.did : 'renamed',
  })
}

export const changeTitle = (change: SettingsChangeDto): string =>
  change.act === 'edited' ? editedTitle(change.edits) : m.settings_changeAct({ act: change.act })

export const changeLines = (change: SettingsChangeDto, locale: Locale): readonly ChangeLine[] => {
  const lines = change.edits.map((edit) => lineOf(edit, locale))
  // the title has said it already
  return change.act === 'edited' && lines.length === 1 && change.edits[0]!.of === 'description'
    ? []
    : lines
}
