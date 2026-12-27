import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { COLUMN_KINDS } from '@qualy/table'
import { rowsFrame, rowsQuery, stoodUnits } from '@qualy/table/schema'

export { columnFacts, placeInList, stoodUnits, tableFilter } from '@qualy/table/schema'

// How a table of claims is asked for and told, whichever claims it is of.

export const tableQuery = {
  ...rowsQuery,
  /** the claims on one question, whose own fields are then columns */
  itemId: Schema.optional(uuidInput),
  /** the people of a unit, and of every unit below it */
  unitId: Schema.optional(uuidInput),
}

/** a field of the question's form as a column */
export const tableField = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  kind: Schema.Literals(COLUMN_KINDS),
  /** a number that is counted rather than measured */
  whole: Schema.Boolean,
  options: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
  /** a claim passed says here what it was determined as, which may be something else than was filed */
  judged: Schema.Boolean,
  /** filled in by whoever reviews, and asked of nobody who files */
  staff: Schema.Boolean,
})

/** what every table says beside its rows */
export const tableFrame = {
  ...rowsFrame,
  fields: Schema.Array(tableField),
  /** how many people the claims are of */
  people: Schema.Number,
  /**
   * The units the claims' people stand in and those above them, each with
   * the claims of the people who stand in it itself, and of everybody in it
   * and below it: as they are read down a page.
   */
  units: stoodUnits,
}
