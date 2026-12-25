import type { AccessChange, Holding } from './holdings.ts'
import {
  type ChangesFilter,
  keptChanges,
  keptPeople,
  keptTemporary,
  type PeopleFilter,
  staffRows,
  type TemporaryFilter,
  temporaryRows,
} from './listing.ts'
import type { Staff } from './staff.ts'

// Whom an act on the staff is about, as somebody chose them on the page: some
// by name, or everybody a list was narrowed to, less the few let go of again.
// Everybody is worked out where the act is done, so a list of thousands is
// told in a line, and somebody who left it meanwhile is not acted on.

/** these people, or everybody a list was narrowed to less a few */
export type ChosenStaff =
  | { readonly userIds: readonly string[] }
  | { readonly every: PeopleFilter; readonly except?: readonly string[] | undefined }

/** these appointments, those of some people, or every one a list was narrowed to less a few */
export type ChosenAppointments =
  | { readonly sourceIds: readonly string[] }
  | { readonly of: ChosenStaff }
  | { readonly every: TemporaryFilter; readonly except?: readonly string[] | undefined }

/** these changes, or every one a list was narrowed to less a few */
export type ChosenChanges =
  | { readonly ids: readonly string[] }
  | { readonly every: ChangesFilter; readonly except?: readonly string[] | undefined }

/** they were named one by one, and what cannot be done about one of them is worth saying */
export const isNamed = (chosen: ChosenStaff | ChosenAppointments): boolean =>
  'userIds' in chosen || 'sourceIds' in chosen

export const staffChosen = (staff: Staff, chosen: ChosenStaff): readonly string[] => {
  if ('userIds' in chosen) return [...new Set(chosen.userIds)]
  const except = new Set(chosen.except)
  return keptPeople(staff, staffRows(staff), chosen.every).flatMap(({ userId }) =>
    except.has(userId) ? [] : [userId],
  )
}

export const changesChosen = (staff: Staff, chosen: ChosenChanges): readonly AccessChange[] => {
  if ('ids' in chosen) {
    const ids = new Set(chosen.ids)
    return staff.changes.filter(({ id }) => ids.has(id))
  }
  const except = new Set(chosen.except)
  return keptChanges(staff, chosen.every).filter(({ id }) => !except.has(id))
}

/** the round's own appointments that are meant; one that has run out is only there where it was named */
export const appointmentsChosen = (
  staff: Staff,
  chosen: ChosenAppointments,
): readonly (Holding & { readonly sourceId: string })[] => {
  const own = temporaryRows(staff).flatMap((row) => {
    const { sourceId } = row.holding
    return sourceId === null ? [] : [{ ...row, holding: { ...row.holding, sourceId } }]
  })
  const kept = () => {
    if ('sourceIds' in chosen) {
      const ids = new Set(chosen.sourceIds)
      return own.filter(({ holding }) => ids.has(holding.sourceId))
    }
    if ('of' in chosen) {
      const people = new Set(staffChosen(staff, chosen.of))
      return own.filter(({ holding, state }) => state !== 'over' && people.has(holding.userId))
    }
    const except = new Set(chosen.except)
    const listed = new Set(
      keptTemporary(staff, temporaryRows(staff), chosen.every).map(
        ({ holding }) => holding.sourceId,
      ),
    )
    return own.filter(
      ({ holding, state }) =>
        state !== 'over' && listed.has(holding.sourceId) && !except.has(holding.sourceId),
    )
  }
  return kept().map(({ holding }) => holding)
}
