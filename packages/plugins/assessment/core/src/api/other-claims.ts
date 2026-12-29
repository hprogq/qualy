import { Schema } from 'effect'
import { claimName } from './shared.ts'
import { OTHER_STATES } from '../review/other-states.ts'

/** another claim of the person whose claim is being judged */
export const otherClaim = Schema.Struct({
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  /** the round it was handed in in; null for the one the judged claim is in */
  batch: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  name: claimName,
  /** what tells it from another of the same name: a level, a place, a day */
  telling: claimName,
  state: Schema.Literals(OTHER_STATES),
  /** what it counts for by itself; null where it counts for nothing, or nobody can say now */
  worth: Schema.NullOr(Schema.String),
  done: Schema.Number,
  total: Schema.Number,
  submittedAt: Schema.String,
  sameFile: Schema.Boolean,
})
