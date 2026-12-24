import { Effect } from 'effect'
import { ItemRevisionConflict } from '../errors.ts'
import type { ItemRow } from '../item/db.ts'
import type { EntryDeps } from './deps.ts'

// The question a claim answers, as it stands while the claim is written.

export const makeEntryQuestion = (deps: EntryDeps) => {
  const driverOf = (item: ItemRow) => deps.itemTypes.get(item.itemType)

  /**
   * The question has not moved since the caller drew its screen.
   *
   * Checked before the payload is read, so that a form which gained a
   * required field yesterday says "the requirements changed" rather than
   * "this field is missing" - the second sentence sends the reader looking
   * for a field that is not on their screen. A caller that names no version
   * is not making the claim, and nothing is checked for it.
   */
  const sameQuestion = (item: ItemRow, expected: string | undefined) =>
    Effect.gen(function* () {
      if (expected === undefined || item.currentRevisionId === expected) return
      return yield* new ItemRevisionConflict({
        itemId: item.id,
        currentRevisionId: item.currentRevisionId,
      })
    })

  return {
    driverOf,
    sameQuestion,
  }
}

export type EntryQuestion = ReturnType<typeof makeEntryQuestion>
