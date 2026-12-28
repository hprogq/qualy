import { Duration, Effect } from 'effect'
import { sql } from 'kysely'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { Llm, type LlmFeatures } from '@qualy/plugin-llm/server'
import type { TaskFailed, TaskHandler, TaskPostponed } from '@qualy/plugin-tasks/server'
import { askingOf } from '../charters/asking.ts'
import { type ClauseRow, db, texts } from '../charters/db.ts'
import { gramsOf } from './grams.ts'
import { passagesOf } from './passages.ts'

// What clauses are found by, written down as they are published: their
// letters in the same transaction, so that they are found at once, and what
// they mean a little later, as soon as a model has said.

export const PLACE = 'assessment.charter.place'
const AT_ONCE = 100

export const writePassages = (
  tenantId: string,
  editionId: string,
  title: string,
  clauses: readonly ClauseRow[],
) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      k
        .deleteFrom('CharterPassage')
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .execute(),
    )
    const passages = passagesOf(title, clauses)
    for (let at = 0; at < passages.length; at += AT_ONCE) {
      yield* db.query((k) =>
        k
          .insertInto('CharterPassage')
          .values(
            passages.slice(at, at + AT_ONCE).map(({ clauseId, words }) => ({
              tenantId,
              editionId,
              clauseId,
              words,
              grams: texts(gramsOf(words)),
            })),
          )
          .execute(),
      )
    }
  })

const placing = Effect.fn('Library.place')(function* (tenantId: string, editionId: string) {
  const llm = yield* Llm
  const ask = askingOf(llm, { tenantId, subject: editionId })
  for (;;) {
    const open = yield* db.query((k) =>
      k
        .selectFrom('CharterPassage')
        .select(['id', 'words'])
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .where('vector', 'is', null)
        .orderBy('id')
        .limit(AT_ONCE)
        .execute(),
    )
    if (open.length === 0) return
    const placed = yield* ask
      .place(open.map(({ words }) => words))
      .pipe(Effect.catchTag('Unasked', () => Effect.succeed(null)))
    // it is found by its letters until somebody opens the ability and publishes again
    if (placed === null) return
    yield* db.query((k) =>
      sql`
        update charter_passages p set vector = v.vector::vector, vector_by = ${placed.profile}
        from (select unnest(${open.map(({ id }) => id)}::uuid[]) as id,
                     unnest(${placed.vectors.map((one) => `[${one.join(',')}]`)}::text[]) as vector) v
        where p.tenant_id = ${tenantId} and p.id = v.id
      `.execute(k as never),
    )
    if (open.length < AT_ONCE) return
  }
})

export const placeHandler: TaskHandler<Orm | Llm | LlmFeatures> = {
  kind: PLACE,
  concurrency: 2,
  timeout: Duration.minutes(10),
  run: ({
    tenantId,
    subject,
  }): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Orm | Llm | LlmFeatures> =>
    placing(tenantId, subject),
}
