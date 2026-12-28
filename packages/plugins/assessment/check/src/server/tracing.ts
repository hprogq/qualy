import { Effect } from 'effect'
import { callsOf } from '@qualy/plugin-llm/server'
import { db } from './db.ts'

// All there is on record of the checks of one claim: whether its round had
// them, what the person said to it, every look with what was found, every
// question with its answer and the model that gave it, and what each page of
// the material was read as (assessment-design §32.130 ③).

/** `claim` is the round of review a claim is in, or the claim itself with every round it was in */
export const traceOf = Effect.fn('Check.traceOf')(function* (claim: string) {
  const looks = yield* db.query((k) =>
    k
      .selectFrom('ReviewCheck')
      .selectAll()
      .where((eb) => eb.or([eb('instanceId', '=', claim), eb('entryId', '=', claim)]))
      .orderBy('startedAt')
      .orderBy('id')
      .execute(),
  )
  const [first] = looks
  if (first === undefined) return null
  const { tenantId, batchId, entryId, subjectUserId } = first

  const exchanges = yield* db.query((k) =>
    k
      .selectFrom('CheckExchange')
      .selectAll()
      .where('tenantId', '=', tenantId)
      .where(
        'checkId',
        'in',
        looks.map(({ id }) => id),
      )
      .orderBy('at')
      .orderBy('id')
      .execute(),
  )
  const calls = new Map(
    (yield* callsOf(tenantId, [...new Set(exchanges.map(({ callId }) => callId))])).map((call) => [
      call.id,
      call,
    ]),
  )
  // a picture is named by its file first
  const files = [
    ...new Set(exchanges.flatMap(({ pictures }) => pictures.map((name) => name.split(':')[0]!))),
  ]
  const readings =
    files.length === 0
      ? []
      : yield* db.query((k) =>
          k
            .selectFrom('MaterialReading')
            .selectAll()
            .where('tenantId', '=', tenantId)
            .where('attachmentId', 'in', files)
            .orderBy('attachmentId')
            .orderBy('page')
            .orderBy('readAt')
            .execute(),
        )
  const settings = yield* db.query((k) =>
    k
      .selectFrom('CheckPolicy')
      .selectAll()
      .where('tenantId', '=', tenantId)
      .where('batchId', '=', batchId)
      .orderBy('id')
      .execute(),
  )
  const choices = yield* db.query((k) =>
    k
      .selectFrom('CheckChoice')
      .selectAll()
      .where('tenantId', '=', tenantId)
      .where('batchId', '=', batchId)
      .where('userId', '=', subjectUserId)
      .orderBy('id')
      .execute(),
  )
  return {
    tenantId,
    batchId,
    entryId,
    subjectUserId,
    settings,
    choices,
    readings,
    looks: looks.map((look) => ({
      ...look,
      exchanges: exchanges
        .filter(({ checkId }) => checkId === look.id)
        .map((exchange) => ({ ...exchange, call: calls.get(exchange.callId) ?? null })),
    })),
  }
})
export type Trace = NonNullable<Effect.Success<ReturnType<typeof traceOf>>>
