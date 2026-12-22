import { Effect, Schema } from 'effect'
import { db } from './db.ts'
import { decode, covers, type Ready, type Row } from './conditions.ts'
const Details = Schema.Struct({
  legalName: Schema.String,
  department: Schema.String,
  contact: Schema.String,
})
const Legacy = Schema.Struct({
  institution: Schema.Struct({ legalName: Schema.String }),
  department: Schema.String,
  contact: Schema.String,
})
export const institution = (tenantId: string, row: Row) =>
  Effect.gen(function* () {
    if (Schema.is(Details)(row?.details)) return row.details
    if (!row?.confirmationId) return null
    const previous = yield* db.query((k) =>
      k
        .selectFrom('LlmFeatureConfirmation')
        .where('tenantId', '=', tenantId)
        .where('id', '=', row.confirmationId!)
        .select('disclosure')
        .executeTakeFirst(),
    )
    const facts = previous?.disclosure
    return Schema.is(Legacy)(facts)
      ? {
          legalName: facts.institution.legalName,
          department: facts.department,
          contact: facts.contact,
        }
      : null
  })
export const unchanged = (row: Row, config: Ready | undefined) =>
  !!row?.confirmationId && !!config && covers(decode(row.conditions), config.terms)
