import { Schema } from 'effect'
import { boundedText, numberedPageQuery, uuidInput } from '@qualy/api-kit/schema'
import { COLUMN_KINDS, LONGEST_FILTER } from '../claims-table/columns.ts'

// How a table of claims is asked for and told, whichever claims it is of.

/** the columns narrowed, as a json object by their keys (claims-table/columns.ts) */
export const tableFilter = Schema.optional(boundedText(LONGEST_FILTER))

export const tableQuery = {
  ...numberedPageQuery,
  /** the claims on one question, whose own fields are then columns */
  itemId: Schema.optional(uuidInput),
  /** the people of a unit, and of every unit below it */
  unitId: Schema.optional(uuidInput),
  search: Schema.optional(boundedText(200)),
  filter: tableFilter,
  /** the column the claims are put in order by, the largest first where it begins with a minus */
  sort: Schema.optional(boundedText(128)),
  /** the page this claim is on, and what stands before and after it */
  focus: Schema.optional(uuidInput),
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

export const columnFacts = Schema.Struct({
  column: Schema.String,
  /** the claims that say something here, and those that do not */
  filled: Schema.Number,
  blank: Schema.Number,
  /** how many different things are said */
  kinds: Schema.Number,
  /** the most frequent first; not all of them where there are very many */
  values: Schema.Array(Schema.Struct({ key: Schema.String, many: Schema.Number })),
  /** how many of them more than one claim says */
  repeated: Schema.Number,
  /** for words somebody wrote: how long they are */
  lengths: Schema.NullOr(Schema.Struct({ mean: Schema.Number, most: Schema.Number })),
  /** for what has a scale: how the values lie on it, in equal stretches */
  scale: Schema.NullOr(
    Schema.Struct({
      least: Schema.Number,
      quarter: Schema.Number,
      middle: Schema.Number,
      threeQuarters: Schema.Number,
      most: Schema.Number,
      mean: Schema.Number,
      /** null for a single value */
      deviation: Schema.NullOr(Schema.Number),
      bins: Schema.Array(Schema.Number),
      /** each different value, where they are few enough to be told one by one */
      few: Schema.NullOr(Schema.Array(Schema.Struct({ at: Schema.Number, many: Schema.Number }))),
    }),
  ),
})

/** where the one asked for stands, and what is before and after it; null where it is not in the list */
export const placeInList = Schema.NullOr(
  Schema.Struct({
    place: Schema.Number,
    previousId: Schema.NullOr(Schema.String),
    nextId: Schema.NullOr(Schema.String),
  }),
)

/** units people stand in, each with how many at it itself and how many at it and below it, as they are read down a page */
export const stoodUnits = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    parentId: Schema.NullOr(Schema.String),
    many: Schema.Number,
    within: Schema.Number,
  }),
)

/** what every table says beside its rows */
export const tableFrame = {
  total: Schema.Number,
  page: Schema.Number,
  pageSize: Schema.Number,
  fields: Schema.Array(tableField),
  facts: Schema.Array(columnFacts),
  /** how many people the claims are of */
  people: Schema.Number,
  /**
   * The units the claims' people stand in and those above them, each with
   * the claims of the people who stand in it itself, and of everybody in it
   * and below it: as they are read down a page.
   */
  units: stoodUnits,
  firstId: Schema.NullOr(Schema.String),
  at: placeInList,
}
