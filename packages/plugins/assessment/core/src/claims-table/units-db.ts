import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, uuids } from '../db/sql.ts'
import type { Placed } from './read-db.ts'
import { treeOf } from './units.ts'

// The units the people of a table stand in, for it to be narrowed to one of
// them and everybody below it. Both are asked of the round's own roster: what
// it froze says which units a place is under, and not where those units are
// today.

/** the places the round has under a unit, its own among them; none for one that is not in it */
export const placesUnder = (tenantId: string, batchId: string, unitId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select((eb) => eb.cast<string>('anchorPath', 'text').as('place'))
        .distinct()
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where(sql<boolean>`anchor_lineage @> ${JSON.stringify([{ nodeId: unitId }])}::jsonb`)
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ place }) => place)))

/** the units of each of these places, from the root down */
export const unitsOfPlaces = (tenantId: string, batchId: string, places: readonly string[]) =>
  places.length === 0
    ? Effect.succeed(new Map<string, readonly string[]>())
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant')
            .select((eb) => [eb.cast<string>('anchorPath', 'text').as('place'), 'anchorLineage'])
            .distinctOn('anchorPath')
            .where('tenantId', '=', tenantId)
            .where('batchId', '=', batchId)
            .where(sql<boolean>`anchor_path = any(${places}::ltree[])`)
            .orderBy('anchorPath')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows): ReadonlyMap<string, readonly string[]> =>
              new Map(
                rows.map(({ place, anchorLineage }) => [
                  place,
                  // kept from the unit up
                  anchorLineage.map(({ nodeId }) => String(nodeId)).toReversed(),
                ]),
              ),
          ),
        )

const namesOf = (tenantId: string, unitIds: readonly string[]) =>
  unitIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('OrgNode')
          .select(['id', 'name', 'sortOrder'])
          .where('tenantId', '=', tenantId)
          .where((eb) => eb('id', '=', eb.fn.any(uuids(unitIds))))
          .execute(),
      )

/** the units of these places and those above them, as they are read down a page */
export const unitsWith = (tenantId: string, batchId: string, placed: readonly Placed[]) =>
  Effect.gen(function* () {
    const units = yield* unitsOfPlaces(
      tenantId,
      batchId,
      placed.map(({ place }) => place),
    )
    const stood = placed.map(({ place, many }) => ({ units: units.get(place) ?? [], many }))
    return treeOf(stood, yield* namesOf(tenantId, [...new Set(stood.flatMap((one) => one.units))]))
  })
