import { Effect } from 'effect'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { Db } from '@qualy/plugin-database/plugin'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities } from '../db/entities.ts'

export const db = Db.scope([...orgEntities, ...authEntities, ...entities] as const)

export type PointKind = 'condition' | 'method'

export interface PointRow {
  readonly id: string
  /** null for one of the whole round */
  readonly itemId: string | null
  readonly kind: PointKind
  readonly text: string
  readonly position: number
  readonly revision: number
  readonly updatedAt: Date
  /** who wrote what it says, as they are called now */
  readonly author: string | null
}

/** the points of a round as they stand, those of the whole of it first */
export const pointsOf = (
  tenantId: string,
  batchId: string,
  /** only the ones that count for this question: its own and those of the round */
  itemId?: string,
) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPoint as p')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.updatedBy'),
        )
        .select([
          'p.id',
          'p.itemId',
          'p.kind',
          'p.text',
          'p.position',
          'p.revision',
          'p.updatedAt',
          'u.displayName as author',
        ])
        .where('p.tenantId', '=', tenantId)
        .where('p.batchId', '=', batchId)
        .where('p.removedAt', 'is', null)
        .$if(itemId !== undefined, (q) =>
          q.where((eb) => eb.or([eb('p.itemId', 'is', null), eb('p.itemId', '=', itemId!)])),
        )
        .orderBy('p.itemId', (order) => order.asc().nullsFirst())
        .orderBy('p.position')
        .orderBy('p.id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows as readonly PointRow[]))

export interface PointWrite {
  readonly tenantId: string
  readonly batchId: string
  readonly itemId: string | null
  readonly at: Date
  readonly by: string
}

export const addPoint = (
  of: PointWrite,
  { kind, text, position }: Pick<PointRow, 'kind' | 'text' | 'position'>,
) =>
  Effect.gen(function* () {
    const { tenantId, batchId, itemId, at, by } = of
    const { id } = yield* db.query((k) =>
      k
        .insertInto('ReviewPoint')
        .values({ tenantId, batchId, itemId, kind, text, position, updatedAt: at, updatedBy: by })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    yield* keepVersion(of, { id, revision: 1, kind, text })
    return id
  })

/** the points a question has or had, by these ids: one that was taken off can be put on again */
export const pointsEver = (tenantId: string, itemId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed<readonly PointRow[]>([])
    : db
        .query((k) =>
          k
            .selectFrom('ReviewPoint')
            .select(['id', 'itemId', 'kind', 'text', 'position', 'revision', 'updatedAt'])
            .where('tenantId', '=', tenantId)
            .where('itemId', '=', itemId)
            .where('id', 'in', [...ids])
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) => rows.map((row) => ({ ...row, author: null })) as readonly PointRow[],
          ),
        )

/** what it says now, one revision on; only its place where that is all that changed */
export const changePoint = (
  of: PointWrite,
  before: PointRow,
  now: Pick<PointRow, 'kind' | 'text' | 'position'>,
) =>
  Effect.gen(function* () {
    const { tenantId, at, by } = of
    const says = now.kind !== before.kind || now.text !== before.text
    const revision = before.revision + (says ? 1 : 0)
    yield* db.query((k) =>
      k
        .updateTable('ReviewPoint')
        .set({
          ...now,
          revision,
          removedAt: null,
          removedBy: null,
          ...(says ? { updatedAt: at, updatedBy: by } : {}),
        })
        .where('tenantId', '=', tenantId)
        .where('id', '=', before.id)
        .execute(),
    )
    if (says) yield* keepVersion(of, { id: before.id, revision, kind: now.kind, text: now.text })
  })

const keepVersion = (
  { tenantId, at, by }: PointWrite,
  { id, revision, kind, text }: Pick<PointRow, 'id' | 'revision' | 'kind' | 'text'>,
) =>
  db.query((k) =>
    k
      .insertInto('ReviewPointVersion')
      .values({ tenantId, pointId: id, revision, kind, text, writtenAt: at, writtenBy: by })
      .execute(),
  )

export const removePoints = ({ tenantId, at, by }: PointWrite, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .updateTable('ReviewPoint')
          .set({ removedAt: at, removedBy: by })
          .where('tenantId', '=', tenantId)
          .where('id', 'in', [...ids])
          .execute(),
      )
