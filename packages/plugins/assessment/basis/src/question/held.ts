import { Effect } from 'effect'
import type { QuestionPartKeeper } from '@qualy/plugin-assessment/plugin'
import { boundRows as boundClauses } from '../charters/binding.ts'
import { boundRows as boundDictionaries } from '../dictionaries/binding.ts'
import { pointsOf } from '../points/db.ts'
import { type KeptBasis, PART, sentAgain } from './words.ts'

/** what a question goes by, as a version of the question keeps it */
export const keptBasis: QuestionPartKeeper = {
  key: PART,
  again: (held) => sentAgain(held as KeptBasis),
  held: Effect.fn('Basis.held')(function* ({ tenantId, batchId, itemId }) {
    const clauses = yield* boundClauses(tenantId, batchId, itemId)
    const dictionaries = yield* boundDictionaries(tenantId, batchId, itemId)
    const points = (yield* pointsOf(tenantId, batchId, itemId)).filter(
      (point) => point.itemId !== null,
    )
    if (clauses.length + dictionaries.length + points.length === 0) return null
    return {
      clauses: clauses.map((row) => ({
        id: row.id,
        key: row.key,
        label: row.label,
        path: row.path,
        seat: row.seat,
        origin: row.origin,
        topic: row.topic,
        charterId: row.charterId,
        charter: row.charter,
        edition: { number: row.number, label: row.edition },
        open: row.open,
      })),
      dictionaries: dictionaries.map((row) => ({
        id: row.id,
        name: row.name,
        editionId: row.editionId,
        edition: { number: row.number, label: row.label },
        rows: row.rows,
      })),
      points: points.map(({ id, kind, text }) => ({ id, kind, text })),
    } satisfies KeptBasis
  }),
}
