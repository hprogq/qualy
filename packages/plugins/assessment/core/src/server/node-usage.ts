import { Effect } from 'effect'
import type { NodeUsageReporter, UnitMoveReporter } from '@qualy/org-contract/plugin'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import { literal, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { sql } from 'kysely'
import type * as M from '#messages'
import { db } from '../db/sql.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The rounds that hold a unit in place, said to whoever is about to delete
// it: a round administered from the unit, and a round whose participants
// were frozen as standing there. Both are facts a round keeps for good, so
// neither is something the organization screen can clear - the reader is
// told which rounds, by name, and taken to the first of them.

const EXAMPLES = 3

export const batchesAtNode: NodeUsageReporter<Orm> = {
  id: 'assessment/batches',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return (tenantId, orgNodeId) =>
      withDb(
        db.query(async (k) => {
          const administered = await k
            .selectFrom('BatchManagementAnchor as a')
            .innerJoin('AssessmentBatch as b', (join) =>
              join.onRef('b.tenantId', '=', 'a.tenantId').onRef('b.id', '=', 'a.batchId'),
            )
            .where('a.tenantId', '=', tenantId)
            .where('a.orgNodeId', '=', orgNodeId)
            .select(['b.id', 'b.name', 'b.status'])
            .orderBy('b.name')
            .execute()
          const frozen = await k
            .selectFrom('BatchParticipant as p')
            .innerJoin('AssessmentBatch as b', (join) =>
              join.onRef('b.tenantId', '=', 'p.tenantId').onRef('b.id', '=', 'p.batchId'),
            )
            .where('p.tenantId', '=', tenantId)
            .where('p.assessmentAnchorNodeId', '=', orgNodeId)
            .select(['b.id', 'b.name', 'b.status'])
            .distinct()
            .orderBy('b.name')
            .execute()
          const way = (rows: readonly { id: string }[]) =>
            rows[0] === undefined
              ? {}
              : { target: { pageId: 'assessment/batch', params: { batchId: rows[0].id } } }
          // A round still being run can drop an anchor or move a participant.
          // An archived one is read-only for good, and so is its hold.
          const split = (
            kind: string,
            rows: readonly { id: string; name: string; status: string }[],
            open: Text,
            closed: Text,
          ) => {
            const running = rows.filter((row) => row.status !== 'archived')
            const archived = rows.filter((row) => row.status === 'archived')
            return [
              {
                kind,
                label: open,
                count: running.length,
                clearable: true,
                examples: running.slice(0, EXAMPLES).map((row) => row.name),
                ...way(running),
              },
              {
                kind: `${kind}-archived`,
                label: closed,
                count: archived.length,
                clearable: false,
                examples: archived.slice(0, EXAMPLES).map((row) => row.name),
                ...way(archived),
              },
            ]
          }
          return [
            ...split(
              'managed-batches',
              administered,
              text(m.nodeUsage_managed),
              text(m.nodeUsage_managedArchived),
            ),
            ...split(
              'participant-batches',
              frozen,
              text(m.nodeUsage_participants),
              text(m.nodeUsage_participantsArchived),
            ),
          ]
        }),
      ).pipe(Effect.orDie)
  }),
}

/**
 * The rounds that notice a move. A round keeps the units its participants had
 * when they joined, so nothing in it changes by itself: the change waits among
 * the roster's until somebody takes it or keeps what the round has.
 */
export const batchesInMove: UnitMoveReporter<Orm> = {
  id: 'assessment/batches',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return (tenantId, { nodeIds }) =>
      withDb(
        db.query(async (k) => {
          const rounds = await k
            .selectFrom('AssessmentBatch as b')
            .where('b.tenantId', '=', tenantId)
            .where('b.status', '!=', 'archived')
            .where((eb) =>
              eb.exists(
                eb
                  .selectFrom('BatchParticipant as p')
                  .innerJoin('User as u', (join) =>
                    join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.userId'),
                  )
                  .innerJoin('OrgNode as n', (join) =>
                    join
                      .onRef('n.tenantId', '=', 'u.tenantId')
                      .onRef('n.id', '=', 'u.primaryOrgNodeId'),
                  )
                  .innerJoin('OrgNode as moved', (join) =>
                    join
                      .onRef('moved.tenantId', '=', 'n.tenantId')
                      .on(sql<boolean>`${sql.ref('n.path')} <@ ${sql.ref('moved.path')}`),
                  )
                  .select('p.id')
                  .whereRef('p.tenantId', '=', 'b.tenantId')
                  .whereRef('p.batchId', '=', 'b.id')
                  .where('p.status', '=', 'active')
                  .where('moved.id', 'in', nodeIds),
              ),
            )
            .select(['b.id', 'b.name'])
            .orderBy('b.createdAt', 'desc')
            .execute()
          return rounds.length === 0
            ? []
            : [
                {
                  kind: 'batches',
                  order: 30,
                  label: text(m.unitMove_batches),
                  lines: [
                    {
                      said: text(m.unitMove_batchesSays),
                      names: rounds.map(({ name }) => literal(name)),
                    },
                  ],
                },
              ]
        }),
      ).pipe(Effect.orDie)
  }),
}
