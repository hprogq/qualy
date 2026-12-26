import { Effect } from 'effect'
import { sql } from 'kysely'
import { staffReachOver } from '../access/db.ts'
import { db, epoch, msOf, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import type { ParticipantEventKind } from './kinds.ts'
import type { PlacementSnapshot } from './placement-db.ts'
import type { MemberScope } from './table-db.ts'

// What was done to a roster, an act at a time.
//
// The record is of each person - joined, was taken off, came back, was synced
// or kept (§32.47, §32.86) - and an act writes all of its lines at its one
// instant. Here they are read back as the acts they were.

/** what somebody looks for among the acts: people by words, and where the round had them */
export interface ActsSought extends MemberScope {
  readonly search: string
  /** only the people who stand at one of these places */
  readonly under: readonly string[] | null
}

/** the acts are told apart by when, what and who */
export interface ActKey {
  /** as it is stored, for a comparison that rounds nothing away */
  readonly at: string
  readonly kind: ParticipantEventKind
  readonly actorId: string | null
}

export interface ActRow extends ActKey {
  /** the first line of its record, which is what it goes by */
  readonly id: string
  readonly occurredAt: number
  readonly actorName: string | null
  readonly reason: string | null
  /** how many people it was about, as far as the reader reads them */
  readonly many: number
  /** the units and kinds it named, where it was by unit */
  readonly units: readonly string[] | null
  /** where the round had somebody and has them since, of an act about one of them */
  readonly moved: {
    readonly from: PlacementSnapshot
    readonly to: PlacementSnapshot
  } | null
}

const recorded = (k: Query, scope: MemberScope) =>
  k
    .selectFrom('BatchParticipantEvent as ev')
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'ev.tenantId').onRef('bp.id', '=', 'ev.participantId'),
    )
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .where('ev.tenantId', '=', scope.tenantId)
    .where('ev.batchId', '=', scope.batchId)
    .$if(scope.reach !== undefined, (query) =>
      query.where((eb) =>
        staffReachOver({
          tenantId: scope.tenantId,
          batchId: scope.batchId,
          userId: scope.reach!.userId,
          permissionCode: scope.reach!.permissionCode,
          anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('bp.anchorPath'),
        }),
      ),
    )

/** whether a line is about somebody looked for */
const soughtAs = ({ search, under }: ActsSought) => {
  const pattern = `%${search.replaceAll(/[\\%_]/g, (one) => `\\${one}`)}%`
  return sql<boolean>`(${search} = '' or su.display_name ilike ${pattern}
      or su.business_no ilike ${pattern} or un.name ilike ${pattern})
    and (${under}::ltree[] is null or bp.anchor_path = any(${under}::ltree[]))`
}

/** the acts after one, the latest first */
export const actsAfter = (
  sought: ActsSought,
  page: { readonly after?: ActKey; readonly limit: number },
) =>
  db
    .query((k) =>
      k
        .selectFrom(
          recorded(k, sought)
            .select([
              sql<string>`ev.occurred_at::text`.as('told_at'),
              epoch('ev.occurred_at').as('toldMs'),
              'ev.kind as did',
              'ev.actorId as by',
              sql<string>`min(ev.id::text)`.as('first'),
              sql<number>`count(*)::int`.as('many'),
              sql<string | null>`min(ev.reason)`.as('why'),
              sql<Record<
                string,
                unknown
              > | null>`case when count(*) = 1 then min(ev.details::text)::jsonb end`.as('details'),
            ])
            .groupBy(['ev.occurredAt', 'ev.kind', 'ev.actorId'])
            .having(sql<boolean>`bool_or(${soughtAs(sought)})`)
            .as('act'),
        )
        .leftJoin('User as who', (join) =>
          join.on('who.tenantId', '=', sought.tenantId).onRef('who.id', '=', 'act.by'),
        )
        .select([
          'act.first',
          'act.told_at',
          'act.toldMs',
          'act.did',
          'act.by',
          'act.many',
          'act.why',
          'act.details',
          'who.displayName as byName',
          // the units an intake named are kept beside it, at its instant
          sql<readonly string[] | null>`case when act.did in ('included', 'readmitted') then (
            select imp.org_node_ids from roster_imports imp
             where imp.tenant_id = ${sought.tenantId}::uuid and imp.batch_id = ${sought.batchId}::uuid
               and imp.occurred_at = act.told_at::timestamptz
             limit 1) end`.as('named'),
        ])
        .$if(page.after !== undefined, (query) =>
          query.where(
            sql<boolean>`(act.told_at::timestamptz, act.did, coalesce(act.by::text, ''))
              < (${page.after!.at}::timestamptz, ${page.after!.kind}, ${page.after!.actorId ?? ''})`,
          ),
        )
        .orderBy(sql`act.told_at::timestamptz`, 'desc')
        .orderBy('act.did', 'desc')
        .orderBy(sql`coalesce(act.by::text, '')`, 'desc')
        .limit(page.limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): ActRow => {
          const { previous, result } = (row.details ?? {}) as {
            readonly previous?: PlacementSnapshot
            readonly result?: PlacementSnapshot
          }
          return {
            id: row.first,
            at: row.told_at,
            occurredAt: msOf(row.toldMs),
            kind: row.did as ParticipantEventKind,
            actorId: row.by ?? null,
            actorName: row.byName ?? null,
            reason: row.why ?? null,
            many: row.many,
            units: row.named ?? null,
            moved:
              previous === undefined || result === undefined
                ? null
                : { from: previous, to: result },
          }
        }),
      ),
    )

export interface ActPerson {
  readonly participantId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitName: string | null
  /** whether they are on the roster now */
  readonly onRoster: boolean
}

/** the first few people of each of these acts, by number: those looked for, where somebody is */
export const peopleOfActs = (sought: ActsSought, acts: readonly ActKey[], few: number) =>
  acts.length === 0
    ? Effect.succeed(new Map<number, readonly ActPerson[]>())
    : db
        .query((k) =>
          k
            .selectFrom(
              recorded(k, sought)
                .innerJoin(
                  sql<{ nth: number; at: Date; did: string; by: string | null }>`(
                    select * from unnest(
                      ${acts.map((_, nth) => nth)}::int[], ${acts.map(({ at }) => at)}::timestamptz[],
                      ${acts.map(({ kind }) => kind)}::text[], ${acts.map(({ actorId }) => actorId)}::uuid[]
                    ) as t (nth, at, did, by))`.as('asked'),
                  (join) =>
                    join.on(
                      sql<boolean>`asked.at = ev.occurred_at and asked.did = ev.kind and asked.by is not distinct from ev.actor_id`,
                    ),
                )
                .select([
                  'asked.nth as nth',
                  'bp.id as whoId',
                  'su.displayName as called',
                  'su.businessNo as numbered',
                  'un.name as standsIn',
                  'bp.status as stands',
                  sql<number>`(row_number() over (partition by asked.nth
                    order by su.business_no nulls last, su.display_name, bp.id))::int`.as('place'),
                ])
                .where(soughtAs(sought))
                .as('told'),
            )
            .selectAll()
            .where('told.place', '<=', few)
            .orderBy('told.nth')
            .orderBy('told.place')
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const people = new Map<number, ActPerson[]>()
            for (const row of rows) {
              const held = people.get(row.nth) ?? []
              held.push({
                participantId: row.whoId,
                name: row.called,
                businessNo: row.numbered ?? null,
                unitName: row.standsIn ?? null,
                onRoster: row.stands === 'active',
              })
              people.set(row.nth, held)
            }
            return people
          }),
        )

/** the act a line of the record belongs to; null for a line that is not there */
export const actOf = (scope: MemberScope, eventId: string) =>
  db
    .query((k) =>
      recorded(k, scope)
        .select([
          sql<string>`ev.occurred_at::text`.as('told_at'),
          'ev.kind as did',
          'ev.actorId as by',
        ])
        .where('ev.id', '=', eventId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): ActKey | null =>
        row === undefined
          ? null
          : { at: row.told_at, kind: row.did as ParticipantEventKind, actorId: row.by ?? null },
      ),
    )

/** how many of an act's people there are, of those looked for */
export const actSize = (sought: ActsSought, act: ActKey) =>
  db
    .query((k) =>
      recorded(k, sought)
        .select(sql<number>`count(*)::int`.as('many'))
        .where(sql<boolean>`ev.occurred_at = ${act.at}::timestamptz and ev.kind = ${act.kind}
          and ev.actor_id is not distinct from ${act.actorId}::uuid`)
        .where(soughtAs(sought))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => many))

/** everything recorded of one person, the latest first */
export const actsOnMember = (scope: MemberScope, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipantEvent as ev')
        .leftJoin('User as who', (join) =>
          join.onRef('who.tenantId', '=', 'ev.tenantId').onRef('who.id', '=', 'ev.actorId'),
        )
        .select([
          'ev.id as told',
          'ev.kind as did',
          epoch('ev.occurred_at').as('toldMs'),
          'who.id as byId',
          'who.displayName as byName',
          'ev.reason as why',
          'ev.details as details',
          sql<boolean>`exists (select 1 from roster_imports imp
            where imp.tenant_id = ev.tenant_id and imp.batch_id = ev.batch_id
              and imp.occurred_at = ev.occurred_at)`.as('by_unit'),
        ])
        .where('ev.tenantId', '=', scope.tenantId)
        .where('ev.batchId', '=', scope.batchId)
        .where((eb) => eb('ev.participantId', '=', eb.fn.any(uuids([participantId]))))
        .orderBy('ev.occurredAt', 'desc')
        .orderBy('ev.id', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const { previous, result } = (row.details ?? {}) as {
            readonly previous?: PlacementSnapshot
            readonly result?: PlacementSnapshot
          }
          return {
            id: row.told,
            kind: row.did as ParticipantEventKind,
            occurredAt: msOf(row.toldMs),
            byId: row.byId ?? null,
            byName: row.byName ?? null,
            reason: row.why ?? null,
            byUnit: row.by_unit,
            moved:
              previous === undefined || result === undefined
                ? null
                : { from: previous, to: result },
          }
        }),
      ),
    )
