import { Schema } from 'effect'
import { boundedText, numberedPageQuery, uuidInput } from '@qualy/api-kit/schema'
import { LONGEST_FILTER } from './index.ts'

// How a table is asked for and told over the wire, whatever it lists.

/** the columns narrowed, as a json object by their keys (`narrowingsOf`) */
export const tableFilter = Schema.optional(boundedText(LONGEST_FILTER))

/** a page of a table: what it is looked for in, narrowed to and put in order by */
export const rowsQuery = {
  ...numberedPageQuery,
  search: Schema.optional(boundedText(200)),
  filter: tableFilter,
  /** the column the rows are put in order by, the largest first where it begins with a minus */
  sort: Schema.optional(boundedText(128)),
  /** the page this row is on, and what stands before and after it */
  focus: Schema.optional(uuidInput),
}

export const columnFacts = Schema.Struct({
  column: Schema.String,
  /** the rows that say something here, and those that do not */
  filled: Schema.Number,
  blank: Schema.Number,
  /** how many different things are said */
  kinds: Schema.Number,
  /** the most frequent first; not all of them where there are very many */
  values: Schema.Array(Schema.Struct({ key: Schema.String, many: Schema.Number })),
  /** how many of them more than one row says */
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

/** what a table says beside its rows */
export const rowsFrame = {
  total: Schema.Number,
  page: Schema.Number,
  pageSize: Schema.Number,
  facts: Schema.Array(columnFacts),
  firstId: Schema.NullOr(Schema.String),
  at: placeInList,
}
