import { dutyName } from './change-words.ts'
import type { StaffDeed } from './deeds.ts'
import type { ChangeDto, DutyDto, TemporaryDto } from './dto.ts'
import { unitWord } from './words.ts'
import * as m from '#messages'

// What the window that brings people in begins with, from wherever on the
// page it is asked for.

/** somebody else for the step a loss leaves without anybody */
export const appointFor = (change: ChangeDto): StaffDeed => ({
  kind: 'grant',
  begun: {
    roleId: change.roleId,
    unitIds: change.unitId === null ? [] : [change.unitId],
    duty: [unitWord(change), change.review?.effect?.steps[0] ?? '']
      .filter((one) => one !== '')
      .join(m.records_comma()),
  },
})
/** what was taken from somebody given back to them for this round */
export const giveBack = (change: ChangeDto): StaffDeed => ({
  kind: 'grant',
  begun: {
    people: [change.person],
    roleId: change.roleId,
    unitIds: change.unitId === null ? [] : [change.unitId],
  },
})

/** somebody for a step of review, or somebody more */
export const appointTo = (duties: readonly DutyDto[]): StaffDeed => {
  const [first] = duties
  return {
    kind: 'grant',
    begun: {
      ...(first?.roles[0] === undefined ? {} : { roleId: first.roles[0].id }),
      unitIds: duties.flatMap(({ unitId }) => (unitId === null ? [] : [unitId])),
      duty:
        duties.length === 1
          ? dutyName(first!)
          : [first?.steps[0] ?? '', m.access_unitsCount({ count: duties.length })].join(
              m.records_comma(),
            ),
    },
  }
}

/** the same once more, for another time */
export const again = ({ holding, person }: TemporaryDto): StaffDeed => ({
  kind: 'grant',
  begun: {
    people: [person],
    roleId: holding.roleId,
    unitIds: holding.unitId === null ? [] : [holding.unitId],
    ...(holding.note === null ? {} : { note: holding.note }),
  },
})
