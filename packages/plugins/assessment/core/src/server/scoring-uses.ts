import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { withDatabase } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { visibleTo } from '../batch/visibility.ts'
import { db } from '../db/sql.ts'
import { AssessmentScoringUses, type ScoringUse } from '../plugin.ts'
import { BATCH_MANAGE } from './configuration-access.ts'

// Which questions run a program, read from the compiled plan of each question's
// current revision: what the scorer will run, and not what somebody typed.

const plan = sql.ref('r.scoring_plan')
const runtimeKind = sql<string>`${plan} #>> '{calculator,runtimeRef,kind}'`
const runtimeId = sql<string>`${plan} #>> '{calculator,runtimeRef,id}'`

export const make = Effect.fn('AssessmentScoringUses.make')(function* () {
  const database = yield* withDatabase
  const rbac = yield* Rbac
  return AssessmentScoringUses.of({
    of: Effect.fn('AssessmentScoringUses.of')(function* (tenantId, { kind, ids }, as) {
      if (ids.length === 0) return { named: [], unnamed: new Map() }
      const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
      const rows = yield* database(
        db.query((k) =>
          k
            .selectFrom('AssessmentItem as i')
            .innerJoin('AssessmentItemRevision as r', (join) =>
              join.onRef('r.tenantId', '=', 'i.tenantId').onRef('r.id', '=', 'i.currentRevisionId'),
            )
            // unaliased: the predicate below is about the round by this name
            .innerJoin('AssessmentBatch', (join) =>
              join
                .onRef('AssessmentBatch.tenantId', '=', 'i.tenantId')
                .onRef('AssessmentBatch.id', '=', 'i.batchId'),
            )
            .select([
              runtimeId.as('runtimeId'),
              'i.id as itemId',
              'i.title as itemTitle',
              'AssessmentBatch.id as batchId',
              'AssessmentBatch.name as batchName',
              'AssessmentBatch.status as batchStatus',
            ])
            .select(visibleTo({ held, userId: as.userId }).as('open'))
            .where('i.tenantId', '=', tenantId)
            .where('i.status', '!=', 'voided')
            .where(runtimeKind, '=', kind)
            .where(runtimeId, 'in', ids)
            .orderBy('AssessmentBatch.createdAt', 'desc')
            .orderBy('AssessmentBatch.id', 'desc')
            .orderBy('i.sortOrder')
            .orderBy('i.id')
            .execute(),
        ),
      ).pipe(Effect.orDie)
      const unnamed = new Map<string, number>()
      const named: ScoringUse[] = []
      for (const row of rows) {
        if (row.open !== true) {
          unnamed.set(row.runtimeId, (unnamed.get(row.runtimeId) ?? 0) + 1)
          continue
        }
        named.push({
          runtimeId: row.runtimeId,
          batch: {
            id: row.batchId,
            name: row.batchName,
            status: row.batchStatus as ScoringUse['batch']['status'],
          },
          item: { id: row.itemId, title: row.itemTitle },
        })
      }
      return { named, unnamed }
    }),
  })
})

export const scoringUsesLayer = Layer.effect(AssessmentScoringUses, make())
