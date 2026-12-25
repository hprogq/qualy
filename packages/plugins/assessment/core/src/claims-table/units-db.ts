import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, uuids } from '../db/sql.ts'

// The units the people of a table stand in, for its claims to be narrowed to
// one of them and everybody below it.

const unitsAbove = (tenantId: string, unitIds: readonly string[]) =>
  unitIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('OrgNode as above')
          .select(['above.id', 'above.name', 'above.parentId', 'above.sortOrder'])
          .where('above.tenantId', '=', tenantId)
          .where((eb) =>
            eb.exists(
              eb
                .selectFrom('OrgNode as unit')
                .select('unit.id')
                .whereRef('unit.tenantId', '=', 'above.tenantId')
                .where((of) => of('unit.id', '=', of.fn.any(uuids(unitIds))))
                .where(sql<boolean>`unit.path <@ above.path`),
            ),
          )
          .orderBy('above.depth')
          .orderBy('above.sortOrder')
          .orderBy('above.name')
          .execute(),
      )

/** where a unit stands, for narrowing to it and everything below it; null for one that is not there */
export const pathOfUnit = (tenantId: string, unitId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('path')
        .where('tenantId', '=', tenantId)
        .where('id', '=', unitId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : String(row.path))))

/** each of these units and those above them, with the claims of whoever stands in it itself */
export const unitsWith = (
  tenantId: string,
  units: readonly { readonly id: string; readonly many: number }[],
) =>
  Effect.gen(function* () {
    const many = new Map(units.map((unit) => [unit.id, unit.many]))
    return (yield* unitsAbove(tenantId, [...many.keys()])).map((unit) => ({
      id: unit.id,
      name: unit.name,
      parentId: unit.parentId,
      many: many.get(unit.id) ?? 0,
    }))
  })
