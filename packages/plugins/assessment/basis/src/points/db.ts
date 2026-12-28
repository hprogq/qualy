import { Effect } from 'effect'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'

export const db = Db.scope([...entities] as const)

export type PointKind = 'condition' | 'method'

export interface PointRow {
  readonly id: string
  /** null for one of the whole round */
  readonly itemId: string | null
  readonly kind: PointKind
  readonly text: string
  readonly position: number
  readonly revision: number
}

const COLUMNS = ['id', 'itemId', 'kind', 'text', 'position', 'revision'] as const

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
        .selectFrom('ReviewPoint')
        .select(COLUMNS)
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('removedAt', 'is', null)
        .$if(itemId !== undefined, (q) =>
          q.where((eb) => eb.or([eb('itemId', 'is', null), eb('itemId', '=', itemId!)])),
        )
        .orderBy('itemId', (order) => order.asc().nullsFirst())
        .orderBy('position')
        .orderBy('id')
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
        .set({ ...now, revision, ...(says ? { updatedAt: at, updatedBy: by } : {}) })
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
