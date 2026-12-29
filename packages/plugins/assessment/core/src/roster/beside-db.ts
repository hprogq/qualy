import { Effect } from 'effect'
import { sql } from 'kysely'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { visibleTo } from '../batch/visibility.ts'
import { db, uuids } from '../db/sql.ts'

// The other rounds the people of one are in, for whoever has to say which of
// them have to do with it.

export interface RoundNamed {
  readonly id: string
  readonly name: string
}
export interface RoundBeside extends RoundNamed {
  /** how many people are on both rosters */
  readonly people: number
}

/** rounds that share people with this one, among those the reader may see: the most of them first */
export const roundsBeside = (
  tenantId: string,
  batchId: string,
  viewer: { readonly held: AuthorizationScope; readonly userId: string },
  filter: { readonly search: string; readonly page: number; readonly limit: number },
) =>
  db
    .query((k) =>
      k
        .with('shared', (cte) =>
          cte
            .selectFrom('BatchParticipant as own')
            .innerJoin('BatchParticipant as other', (join) =>
              join
                .onRef('other.tenantId', '=', 'own.tenantId')
                .onRef('other.userId', '=', 'own.userId')
                .onRef('other.batchId', '<>', 'own.batchId'),
            )
            .select(['other.batchId as sharedId', sql<number>`count(*)::int`.as('people')])
            .where('own.tenantId', '=', tenantId)
            .where('own.batchId', '=', batchId)
            .where('own.status', '=', 'active')
            .where('other.status', '=', 'active')
            .groupBy('other.batchId'),
        )
        .selectFrom('AssessmentBatch')
        .innerJoin('shared', 'shared.sharedId', 'AssessmentBatch.id')
        .select([
          'AssessmentBatch.id',
          'AssessmentBatch.name',
          'shared.people',
          sql<number>`(count(*) over ())::int`.as('total'),
        ])
        .where('AssessmentBatch.tenantId', '=', tenantId)
        .where('AssessmentBatch.status', '<>', 'draft')
        .where(visibleTo(viewer))
        .$if(filter.search !== '', (query) =>
          query.where((eb) =>
            eb(
              eb.fn('strpos', [
                eb.fn('lower', ['AssessmentBatch.name']),
                eb.val(filter.search.toLowerCase()),
              ]),
              '>',
              0,
            ),
          ),
        )
        .orderBy('shared.people', 'desc')
        .orderBy('AssessmentBatch.createdAt', 'desc')
        .orderBy('AssessmentBatch.id', 'desc')
        .limit(filter.limit)
        .offset((filter.page - 1) * filter.limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) => ({
        items: rows.map(({ id, name, people }): RoundBeside => ({ id, name, people })),
        total: rows[0]?.total ?? 0,
      })),
    )

/** which of these rounds there are, by name, in the order they were begun in, the latest first */
export const roundNames = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed<readonly RoundNamed[]>([])
    : db.query((k) =>
        k
          .selectFrom('AssessmentBatch')
          .select(['id', 'name'])
          .where('tenantId', '=', tenantId)
          .where((eb) => eb('id', '=', eb.fn.any(uuids(batchIds))))
          .orderBy('createdAt', 'desc')
          .orderBy('id', 'desc')
          .execute(),
      )

/** those of these rounds a reader may see */
export const roundsSeen = (
  tenantId: string,
  batchIds: readonly string[],
  viewer: { readonly held: AuthorizationScope; readonly userId: string },
) =>
  batchIds.length === 0
    ? Effect.succeed<readonly string[]>([])
    : db
        .query((k) =>
          k
            .selectFrom('AssessmentBatch')
            .select('id')
            .where('tenantId', '=', tenantId)
            .where((eb) => eb('id', '=', eb.fn.any(uuids(batchIds))))
            .where(visibleTo(viewer))
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map(({ id }) => id)))
