import { Schema } from 'effect'
import { decode, covers, type Ready, type Row, whole } from './conditions.ts'
const Details = Schema.Struct({
  legalName: Schema.String,
  department: Schema.String,
  contact: Schema.String,
})
/** who the institution said it is, once it has */
export const institution = (row: Row) => (Schema.is(Details)(row?.details) ? row.details : null)
export const unchanged = (row: Row, config: Ready | undefined) =>
  !!row?.confirmationId && !!config && covers(decode(row.conditions), whole(config))
