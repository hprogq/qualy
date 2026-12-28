import { Effect } from 'effect'
import type { BasisKeeper, BasisText } from '@qualy/plugin-assessment/plugin'
import { clauseTexts } from './charters/binding.ts'
import { pointsOf } from './points/db.ts'

/** everything a question is judged by that is kept here, in the order it is to be read */
export const keeper: BasisKeeper = {
  of: Effect.fn('Basis.of')(function* (tenantId, batchId, itemId) {
    const points = yield* pointsOf(tenantId, batchId, itemId)
    const clauses = yield* clauseTexts(tenantId, batchId, itemId)
    return [
      ...points.map(({ id, itemId: of, kind, text, revision }): BasisText => ({
        id: `point:${id}`,
        kind,
        scope: of === null ? 'round' : 'question',
        name: null,
        source: null,
        text,
        version: String(revision),
      })),
      ...clauses,
    ]
  }),
}
