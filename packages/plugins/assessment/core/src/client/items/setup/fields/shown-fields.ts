import { SUMMARY_FIELDS_MOST } from '../../../../entry/summary.ts'
import type { Draft, FieldDraft } from '../../editor/draft/shape.ts'
import type { Question } from '../../editor/use-question.ts'
import * as m from '#messages'

/** a file and a yes or no tell no claim from another */
const tells = ({ type }: FieldDraft): boolean => type !== 'attachment' && type !== 'boolean'

export const shownFields = (draft: Draft) => {
  const able = draft.fields.filter(tells)
  const chosen = draft.summaryFieldIds.flatMap((id) => able.find((one) => one.id === id) ?? [])
  return {
    able,
    /** somebody chose them, and they are not simply the first */
    chosen: chosen.length > 0,
    shown: chosen.length > 0 ? chosen : able.slice(0, SUMMARY_FIELDS_MOST),
  }
}

/** whether there is a choice to be made of them */
export const mayShow = ({ draft }: Pick<Question, 'draft'>): boolean =>
  draft.fields.length > 1 && shownFields(draft).able.length > 0

export const shownNames = (draft: Draft): string =>
  shownFields(draft)
    .shown.map(({ label }) => label.trim() || m.items_fieldUnnamed())
    .join(m.items_listSeparator())
