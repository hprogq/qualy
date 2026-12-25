import type { DeedOn } from './deeds.ts'
import { moveOf } from './moved-words.ts'
import { nameless } from './nameless.ts'
import type { Chosen } from './use-people-picks.ts'
import type { MovedRow, RemovedRow, Roster } from './use-roster.ts'

// The people an act on the roster is about, from whichever list they were
// taken: how many, how the server is told, and the names of those known.

/** of the list itself, where it may be everybody some words find */
export const deedOn = (work: Roster, chosen: Chosen): DeedOn => ({
  many: chosen.many,
  whom: chosen.whom,
  named: chosen.known.map((one) => ({
    id: one.participantId,
    name: one.name,
    number: one.businessNo,
    unit: work.labels.get(one.unitId) ?? one.unitName ?? '',
  })),
})

/** of those the organization has elsewhere */
export const movedChosen = (rows: readonly MovedRow[]): DeedOn => ({
  many: rows.length,
  whom: { participantIds: rows.map((row) => row.participantId) },
  named: rows.map((row) => ({
    id: row.participantId,
    name: row.displayName,
    number: row.businessNo,
    unit: moveOf(row).was,
  })),
})

/** of those who were taken off */
export const removedChosen = (rows: readonly RemovedRow[]): DeedOn => ({
  many: rows.length,
  whom: { participantIds: rows.map((row) => row.participantId) },
  named: rows.map((row) => ({
    id: row.participantId,
    name: row.name,
    number: row.businessNo,
    unit: row.unitName ?? nameless(),
  })),
})
