import { Effect } from 'effect'
import { sql } from 'kysely'
import { staffReachOver } from '../access/db.ts'
import { db, epoch, instant, msOrNull, uuids } from '../db/sql.ts'
import { type PlacementStanding, placementStanding } from './placement-db.ts'

// The people a round is about.

/** a draft's roster, likewise: it is derived from a definition that changed */
export const clearRoster = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .deleteFrom('BatchParticipant')
      .where('tenantId', '=', tenantId)
      .where('batchId', '=', batchId)
      .execute(),
  )

/**
 * Adding people to a roster, by name of the people themselves.
 *
 * One insertion path for both ways in: importing from the organization
 * resolves its units to people first, so nothing here knows what a unit is.
 * Each row freezes where its person stood and what they were when they were
 * added - the round is answerable for the people it admitted, not for who
 * they became afterwards.
 */
/**
 * Admitting people to a roster, at the positions they were authorized at.
 *
 * The node is part of the statement, not only of the check before it: a
 * person who moves between the two would otherwise be admitted at wherever
 * they had moved to, on the strength of a check made about where they were.
 * A row that no longer matches is simply not written, and the caller sees it
 * in the count.
 */
export const insertParticipants = (
  tenantId: string,
  batchId: string,
  admitting: readonly { userId: string; nodeId: string }[],
  actorId: string | null,
) =>
  db
    .query((k) =>
      sql<{ id: string; inserted: boolean }>`
        insert into batch_participants
          (tenant_id, batch_id, user_id, assessment_anchor_node_id, anchor_path,
           anchor_lineage, user_type_id, included_by)
        select
          u.tenant_id, ${batchId}::uuid, u.id, u.primary_org_node_id, n.path,
          (select jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                            order by a.depth desc)
             from org_nodes a
            where a.tenant_id = u.tenant_id and a.path @> n.path),
          u.user_type_id, ${actorId}::uuid
        from users u
        join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
        join unnest(${admitting.map((row) => row.userId)}::uuid[],
                    ${admitting.map((row) => row.nodeId)}::uuid[])
             as wanted(user_id, node_id)
          on wanted.user_id = u.id and wanted.node_id = u.primary_org_node_id
        where u.tenant_id = ${tenantId}::uuid
          and u.enabled
          and u.deleted_at is null
        -- Somebody taken off the list keeps their row: the round is answerable
        -- for having admitted them, and everything they did hangs off it. So
        -- adding them again restores that row rather than inserting a second
        -- one, which the uniqueness rule would refuse outright - the reason
        -- re-adding an excluded person used to fail instead of working.
        on conflict (tenant_id, batch_id, user_id) do update
           set status = 'active',
               included_at = now(),
               included_by = excluded.included_by,
               excluded_at = null,
               excluded_by = null,
               exclusion_reason = null,
               -- re-admission is an admission: where they stand now is what
               -- this round is answerable for from here
               assessment_anchor_node_id = excluded.assessment_anchor_node_id,
               anchor_path = excluded.anchor_path,
               anchor_lineage = excluded.anchor_lineage,
               user_type_id = excluded.user_type_id,
               updated_at = now()
         where batch_participants.status <> 'active'
        -- xmax is zero on a row this statement inserted: it is the only way
        -- an upsert can say which half of itself happened, and the roster's
        -- history needs "joined" and "came back" told apart
        returning id, (xmax = 0) as inserted
      `.execute(k),
    )
    .pipe(
      Effect.map((result) =>
        result.rows.map((row) => ({ id: row.id, inserted: row.inserted === true })),
      ),
    )

/** what somebody once imported, and on what grounds; history, never a rule */
export const insertRosterImport = (input: {
  tenantId: string
  batchId: string
  orgNodeIds: readonly string[]
  userTypeIds: readonly string[]
  importedCount: number
  actorId: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('RosterImport')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        // cast explicitly: without it the driver sends the text and postgres
        // stores a json string rather than the json array it spells
        orgNodeIds: sql`${JSON.stringify(input.orgNodeIds)}::jsonb`,
        userTypeIds: sql`${JSON.stringify(input.userTypeIds)}::jsonb`,
        importedCount: input.importedCount,
        actorId: input.actorId,
      } as never)
      .execute(),
  )

export const rosterImports = (
  tenantId: string,
  batchId: string,
  page: { after?: readonly [string, string]; limit: number },
) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('RosterImport')
        .select(['id', 'orgNodeIds', 'userTypeIds', 'importedCount', 'actorId'])
        .select([epoch('occurred_at').as('occurredAt')])
        // the instant as stored, for a cursor that cannot round a row away
        .select([sql<string>`occurred_at::text`.as('cursorAt')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
      if (page.after !== undefined) {
        query = query.where(
          sql<boolean>`(occurred_at, id) < (${page.after[0]}::timestamptz, ${page.after[1]}::uuid)`,
        )
      }
      return query.orderBy('occurredAt', 'desc').orderBy('id', 'desc').limit(page.limit).execute()
    })
    .pipe(
      Effect.map(
        (found) =>
          found as unknown as {
            id: string
            orgNodeIds: readonly string[]
            userTypeIds: readonly string[]
            importedCount: number
            actorId: string | null
            occurredAt: number
            cursorAt: string
          }[],
      ),
    )

//
// The roster is the batch's population and its only truth (§32.45): drawn
// once when the round is created, and changed afterwards only by somebody
// deciding to. It does not follow the live tree. Where somebody now stands
// elsewhere, that is derived on read and offered as a difference; only an
// explicit decision - sync to it, or keep the round's - rewrites or settles
// the frozen placement (§32.86).

export interface ParticipantRow {
  id: string
  userId: string
  displayName: string
  businessNo: string | null
  userTypeId: string
  anchorNodeId: string
  anchorPath: string
  anchorLineage: readonly { nodeId: string; nodeTypeId: string }[]
  status: string
  includedAt: number
  excludedAt: number | null
  /** whether the organization has them where the round does; see placementStanding */
  placement: PlacementStanding
}

export const participantSelection = (k: Parameters<Parameters<typeof db.query>[0]>[0]) =>
  k
    .selectFrom('BatchParticipant')
    .innerJoin('User as u', (join) =>
      join
        .onRef('u.id', '=', 'BatchParticipant.userId')
        .onRef('u.tenantId', '=', 'BatchParticipant.tenantId'),
    )
    .select([
      'BatchParticipant.id',
      'BatchParticipant.userId',
      'BatchParticipant.userTypeId',
      'BatchParticipant.anchorLineage',
      'BatchParticipant.status',
      'u.displayName',
      'u.businessNo',
    ])
    .select([
      sql<string>`batch_participants.assessment_anchor_node_id`.as('anchorNodeId'),
      sql<string>`batch_participants.anchor_path::text`.as('anchorPath'),
      epoch('batch_participants.included_at').as('includedAt'),
      epoch('batch_participants.excluded_at').as('excludedAt'),
      // only a member's placement is anybody's question
      sql<PlacementStanding>`case when batch_participants.status = 'active'
        then ${placementStanding('batch_participants')} else 'current' end`.as('placement'),
    ])

/** the names of these kinds of person */
export const userTypeNames = (tenantId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, string>())
    : db
        .query((k) =>
          k
            .selectFrom('UserType')
            .select(['id', 'name'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', ids as string[])
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

export const toParticipantRow = (row: Record<string, unknown>): ParticipantRow =>
  ({
    ...row,
    includedAt: msOrNull(row.includedAt),
    excludedAt: msOrNull(row.excludedAt),
  }) as ParticipantRow

/**
 * The organization as this round froze it.
 *
 * Not the organization as it stands today. A round admitted its people from
 * somewhere, and each participant carries that somewhere as a frozen lineage
 * from their anchor up to the root; the units here are exactly the ones
 * appearing in those lineages, so a unit since emptied, moved or split still
 * names the population it named on the day.
 *
 * What is NOT frozen is the wording: names come from the live `org_nodes`,
 * so renaming a department does not leave a screen full of last year's
 * titles. Membership is read from the lineage, the label from the node - the
 * split §32.78 draws.
 *
 * `reach` narrows it the way the participant list is narrowed: a recorder
 * sees the units their own authority covers and no others, decided in sql
 * rather than after the fact.
 *
 * One `sql` fragment rather than the builder: walking a frozen jsonb lineage
 * is a postgres expression the query builder has no vocabulary for, and the
 * insert that writes these lineages is written the same way.
 */
/**
 * Who one administrative act would reach, worked out once.
 *
 * Both ways of choosing land here, and both are answered from this round's
 * own roster rather than from the directory: by name, the ids ARE
 * participants of this round, so somebody outside it cannot be named at all;
 * by unit, membership is read from the frozen anchor,
 * so the answer is whom this round admitted from there and not who stands
 * there today (§32.78).
 *
 * `active` only, and never wider than the caller's own reach - both decided
 * in sql, because a set filtered after the fact has already counted other
 * people's participants.
 *
 * Ordered by id so the set has one spelling: what the caller confirms is
 * checked against a hash of it, and an unordered answer would hash
 * differently each time it was read.
 */
export const resolveRecordTargets = (
  tenantId: string,
  batchId: string,
  target:
    | { kind: 'people'; participantIds: readonly string[] }
    | {
        kind: 'organization'
        orgNodeIds: readonly string[]
        userTypeIds: readonly string[]
      },
  reach: { userId: string; permissionCode: string } | null,
  limit: number,
) =>
  db.query((k) => {
    let query = participantSelection(k)
      .where('BatchParticipant.tenantId', '=', tenantId)
      .where('BatchParticipant.batchId', '=', batchId)
      .where('BatchParticipant.status', '=', 'active')
    if (target.kind === 'people') {
      query = query.where(
        sql<boolean>`batch_participants.id = any(${target.participantIds as string[]}::uuid[])`,
      )
    } else {
      query = query.where(
        // The frozen lineage, which is this round's own account of where it
        // drew somebody from - the same judgement the unit picker beside it
        // makes. Comparing the frozen anchor PATH against a live node's path
        // instead put the two halves in different coordinate systems: move a
        // unit in the organization after the roster froze and the act reached
        // nobody under it, or reached people the round never drew from there.
        sql<boolean>`exists (
          select 1 from jsonb_array_elements(batch_participants.anchor_lineage) as step
           where (step.value ->> 'nodeId')::uuid = any(${target.orgNodeIds as string[]}::uuid[])
        )`,
      )
      if (target.userTypeIds.length > 0) {
        const userTypeIds = target.userTypeIds
        query = query.where((eb) =>
          eb('BatchParticipant.userTypeId', '=', eb.fn.any(uuids(userTypeIds))),
        )
      }
    }
    if (reach !== null) {
      query = query.where((eb) =>
        staffReachOver({
          tenantId,
          batchId,
          userId: reach.userId,
          permissionCode: reach.permissionCode,
          anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
          anchorPath: eb.ref('BatchParticipant.anchorPath'),
        }),
      )
    }
    return query.orderBy('BatchParticipant.id').limit(limit).execute()
  })

/** which members a roster's units and kinds are read off: those on it now, those taken off, or both */
export type RosterMembers = 'active' | 'excluded' | 'all'

export const listRosterUnits = (
  tenantId: string,
  batchId: string,
  filter: {
    reach?: { userId: string; permissionCode: string | readonly string[] }
    userTypeId?: string
    /** on the roster now when absent: the record page acts only on those */
    status?: RosterMembers
  },
) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .select((eb) => [
        eb.cast<string>('n.id', 'text').as('id'),
        'n.name as name',
        eb.cast<string | null>('n.parentId', 'text').as('parentId'),
        eb.cast<string>('n.orgTypeId', 'text').as('orgTypeId'),
        'n.sortOrder',
      ])
      .where('n.tenantId', '=', tenantId)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('BatchParticipant as bp')
            .select('bp.id')
            .whereRef('bp.tenantId', '=', 'n.tenantId')
            .where('bp.batchId', '=', batchId)
            .$if((filter.status ?? 'active') !== 'all', (q) =>
              q.where('bp.status', '=', filter.status ?? 'active'),
            )
            // the unit is somewhere in the member's frozen lineage; walking
            // jsonb is PostgreSQL's own
            .where(
              (q) => sql<boolean>`exists (
                select 1 from jsonb_array_elements(${q.ref('bp.anchorLineage')}) as step
                 where (step.value ->> 'nodeId')::uuid = ${q.ref('n.id')})`,
            )
            .$if(filter.userTypeId !== undefined && filter.userTypeId !== '', (q) =>
              q.where('bp.userTypeId', '=', filter.userTypeId!),
            )
            .$if(filter.reach !== undefined, (q) =>
              q.where((row) =>
                staffReachOver({
                  tenantId,
                  batchId,
                  userId: filter.reach!.userId,
                  permissionCode: filter.reach!.permissionCode,
                  anchorNodeId: row.ref('bp.assessmentAnchorNodeId'),
                  anchorPath: row.ref('bp.anchorPath'),
                }),
              ),
            ),
        ),
      )
      .orderBy('n.path')
      .execute(),
  )

/**
 * The kinds of people on a roster, as it froze them, over the same members
 * its units are read from: a unit picker beside them narrows by kind without
 * the directory's own list of kinds, which a recorder may not read.
 */
export const listRosterUserTypes = (
  tenantId: string,
  batchId: string,
  filter: {
    reach?: { userId: string; permissionCode: string | readonly string[] }
    status?: RosterMembers
  },
) =>
  db.query((k) => {
    let query = k
      .selectFrom('BatchParticipant as bp')
      .innerJoin('UserType as ut', (join) =>
        join.onRef('ut.tenantId', '=', 'bp.tenantId').onRef('ut.id', '=', 'bp.userTypeId'),
      )
      .select(['ut.id', 'ut.name'])
      .distinct()
      .where('bp.tenantId', '=', tenantId)
      .where('bp.batchId', '=', batchId)
    const status = filter.status ?? 'active'
    if (status !== 'all') query = query.where('bp.status', '=', status)
    if (filter.reach !== undefined) {
      const reach = filter.reach
      query = query.where((eb) =>
        staffReachOver({
          tenantId,
          batchId,
          userId: reach.userId,
          permissionCode: reach.permissionCode,
          anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('bp.anchorPath'),
        }),
      )
    }
    return query.orderBy('ut.name').orderBy('ut.id').execute()
  })

export const listParticipantsPage = (
  tenantId: string,
  batchId: string,
  filter: {
    status?: string
    /**
     * A name or a business number, matched here rather than after the page.
     *
     * A roster is walked by cursor, so a page filtered in the browser is a
     * page of fifty that shows three - and the next press asks for the fifty
     * after those fifty, not after the three. The needle has to reach the
     * where clause or the walk means nothing.
     */
    q?: string
    /** narrowed to the people frozen at, or under, these units */
    orgNodeIds?: readonly string[]
    orgScope?: 'self' | 'subtree'
    /** the kind of person this round froze them as, not what they are now */
    userTypeId?: string
    /**
     * the reader's own reach, when they are here on recording authority
     * rather than as the roster's administrator: intersected in sql, so
     * the page is what they may act on and nothing else
     */
    reach?: { userId: string; permissionCode: string | readonly string[] }
    after?: { path: string; id: string }
    limit: number
  },
) =>
  db
    .query((k) => {
      let query = participantSelection(k)
        .where('BatchParticipant.tenantId', '=', tenantId)
        .where('BatchParticipant.batchId', '=', batchId)
      if (filter.status !== undefined) {
        query = query.where('BatchParticipant.status', '=', filter.status)
      }
      if (filter.q !== undefined && filter.q.trim() !== '') {
        // Both halves of how somebody is named here, because a reader types
        // whichever one they have in front of them. `ilike` rather than a
        // text search configuration: these are names and numbers, not prose,
        // and a stemmer has nothing to offer them.
        const needle = `%${filter.q.trim().replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
        query = query.where(
          sql<boolean>`(u.display_name ilike ${needle} or u.business_no ilike ${needle})`,
        )
      }
      if (filter.reach !== undefined) {
        const reach = filter.reach
        query = query.where((eb) =>
          staffReachOver({
            tenantId,
            batchId,
            userId: reach.userId,
            permissionCode: reach.permissionCode,
            anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
            anchorPath: eb.ref('BatchParticipant.anchorPath'),
          }),
        )
      }
      if (filter.userTypeId !== undefined && filter.userTypeId !== '') {
        query = query.where('BatchParticipant.userTypeId', '=', filter.userTypeId)
      }
      if (filter.orgNodeIds !== undefined && filter.orgNodeIds.length > 0) {
        // against the frozen anchor, not against where the person lives now:
        // the list says who this round admitted and from where
        const orgNodeIds = filter.orgNodeIds
        query = query.where((eb) =>
          eb.exists(
            eb
              .selectFrom('OrgNode as scope')
              .select('scope.id')
              .whereRef('scope.tenantId', '=', 'BatchParticipant.tenantId')
              .where('scope.id', '=', eb.fn.any(uuids(orgNodeIds)))
              .where((q) =>
                filter.orgScope === 'self'
                  ? q('BatchParticipant.assessmentAnchorNodeId', '=', q.ref('scope.id'))
                  : sql<boolean>`exists (
                      select 1 from jsonb_array_elements(${q.ref('BatchParticipant.anchorLineage')}) as step
                       where (step.value ->> 'nodeId')::uuid = ${q.ref('scope.id')}
                    )`,
              ),
          ),
        )
      }
      if (filter.after !== undefined) {
        const after = filter.after
        query = query.where((eb) =>
          eb(
            eb.tuple(
              eb.cast<string>('BatchParticipant.anchorPath', 'text'),
              eb.ref('BatchParticipant.id'),
            ),
            '>',
            eb.tuple(eb.val(after.path), eb.val(after.id)),
          ),
        )
      }
      return query
        .orderBy('BatchParticipant.anchorPath')
        .orderBy('BatchParticipant.id')
        .limit(filter.limit)
        .execute()
    })
    .pipe(
      Effect.map((found) => (found as unknown as Record<string, unknown>[]).map(toParticipantRow)),
    )

/**
 * Which of these ids name somebody on this roster within the reader's reach.
 *
 * Asked once for a page of ids rather than once per id, so a question about
 * twenty people is one statement.
 */
export const participantIdsWithin = (
  tenantId: string,
  batchId: string,
  participantIds: readonly string[],
  reach: { userId: string; permissionCode: string | readonly string[] } | undefined,
) =>
  participantIds.length === 0
    ? Effect.succeed([] as readonly string[])
    : db
        .query((k) => {
          let query = k
            .selectFrom('BatchParticipant')
            .select('BatchParticipant.id')
            .where('BatchParticipant.tenantId', '=', tenantId)
            .where('BatchParticipant.batchId', '=', batchId)
            .where('BatchParticipant.id', 'in', [...participantIds])
          if (reach !== undefined) {
            query = query.where((eb) =>
              staffReachOver({
                tenantId,
                batchId,
                userId: reach.userId,
                permissionCode: reach.permissionCode,
                anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
                anchorPath: eb.ref('BatchParticipant.anchorPath'),
              }),
            )
          }
          return query.execute()
        })
        .pipe(Effect.map((rows) => rows.map((row) => row.id) as readonly string[]))

/** the row for one person in one batch, whatever its status */
/**
 * Somebody's live membership of a batch, which is the whole of what a
 * participant's capabilities are made of.
 *
 * Excluded rows are not membership. They are kept because what a person did
 * while they were in the round is theirs and the round's (§32.47), and a
 * query that returns them to an authorization check turns "taken off the
 * list" into "still allowed to file". Whoever wants the record of a past
 * membership asks the roster, which is where records belong.
 */
export const activeParticipantByUser = (tenantId: string, batchId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select(['id', 'status'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('userId', '=', userId)
        .where('status', '=', 'active')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export const oneParticipant = (tenantId: string, batchId: string, participantId: string) =>
  db
    .query((k) =>
      participantSelection(k)
        .where('BatchParticipant.tenantId', '=', tenantId)
        .where('BatchParticipant.batchId', '=', batchId)
        .where('BatchParticipant.id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined ? null : toParticipantRow(row as Record<string, unknown>),
      ),
    )

/** where a person stands right now, and as what */
export const userLivePosition = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .innerJoin('OrgNode as n', (join) =>
          join
            .onRef('n.id', '=', 'User.primaryOrgNodeId')
            .onRef('n.tenantId', '=', 'User.tenantId'),
        )
        .select(['User.id', 'User.enabled', 'User.userTypeId'])
        .select([sql<string>`n.id`.as('nodeId'), sql<string>`n.path::text`.as('nodePath')])
        .where('User.tenantId', '=', tenantId)
        .where('User.id', '=', userId)
        // a deleted person has no live position; callers treat the absence
        // exactly like a person who is not there
        .where('User.deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map(
        (row) =>
          (row ?? null) as {
            id: string
            enabled: boolean
            userTypeId: string
            nodeId: string
            nodePath: string
          } | null,
      ),
    )

/** whether this live position falls under any living scope node of the batch */
export const activeElsewhere = (tenantId: string, userId: string, excludingBatchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .innerJoin('AssessmentBatch as b', (join) =>
          join
            .onRef('b.id', '=', 'BatchParticipant.batchId')
            .onRef('b.tenantId', '=', 'BatchParticipant.tenantId'),
        )
        .select([sql<string>`b.id`.as('batchId'), sql<string>`b.name`.as('name')])
        .where('BatchParticipant.tenantId', '=', tenantId)
        .where('BatchParticipant.userId', '=', userId)
        .where('BatchParticipant.status', '=', 'active')
        .where('BatchParticipant.batchId', '!=', excludingBatchId)
        .where('b.status', '!=', 'archived')
        .orderBy('b.id')
        .execute(),
    )
    .pipe(Effect.map((found) => found as { batchId: string; name: string }[]))

/**
 * The frozen snapshot for one person, taken now: one insert, the same shape
 * activation uses, scoped to a single user. Returns nothing when the user is
 * missing - eligibility and scope are the service's questions, asked first.
 */
/**
 * What happened to people's membership, kept for good.
 *
 * The participant row says who is in the round now, and it says it by being
 * overwritten - a readmission clears the withdrawal it replaces. This is
 * where the fact that both happened survives.
 *
 * A whole intake at a time, because that is how intakes arrive: the roster
 * itself is admitted by one statement, and writing its events one round trip
 * per person put a college's worth of serialized inserts inside the batch
 * lock, where no claim can be filed and no review decided.
 */
/** what can happen to somebody's place in a round */
export type ParticipantEventKind =
  | 'included'
  | 'excluded'
  | 'readmitted'
  | 'placement-synced'
  | 'placement-kept'

export const insertParticipantEvents = (input: {
  tenantId: string
  batchId: string
  events: readonly {
    participantId: string
    kind: ParticipantEventKind
    details?: Record<string, unknown>
  }[]
  actorId: string | null
  reason?: string | null
}) =>
  input.events.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchParticipantEvent')
            .values(
              input.events.map((event) => ({
                tenantId: input.tenantId,
                batchId: input.batchId,
                participantId: event.participantId,
                kind: event.kind,
                actorId: input.actorId,
                reason: input.reason ?? null,
                details: sql`${JSON.stringify(event.details ?? {})}::jsonb`,
              })) as never,
            )
            .execute(),
        )
        .pipe(Effect.asVoid)

/** the membership history of one person in one round, oldest first */
export const participantEvents = (tenantId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipantEvent')
        .select(['id', 'kind', 'actorId', 'reason', 'details'])
        .select([epoch('occurred_at').as('occurredAt')])
        .where('tenantId', '=', tenantId)
        .where('participantId', '=', participantId)
        .orderBy('occurredAt')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        (rows as unknown as Record<string, unknown>[]).map((row) => ({
          id: row.id as string,
          kind: row.kind as ParticipantEventKind,
          actorId: (row.actorId ?? null) as string | null,
          reason: (row.reason ?? null) as string | null,
          details: (row.details ?? {}) as Record<string, unknown>,
          occurredAt: msOrNull(row.occurredAt),
        })),
      ),
    )

export const setParticipantStatus = (
  tenantId: string,
  participantId: string,
  to: 'active' | 'excluded',
  nowMs: number,
  actor?: { userId: string | null; reason: string | null },
) =>
  db.query((k) =>
    k
      .updateTable('BatchParticipant')
      .set(
        to === 'excluded'
          ? ({
              status: 'excluded',
              excludedAt: instant(nowMs),
              excludedBy: actor?.userId ?? null,
              exclusionReason: actor?.reason ?? null,
              updatedAt: sql`now()`,
            } as never)
          : // brought back in: the withdrawal is cleared rather than kept
            // beside a live membership, and the record of it is the event log
            ({
              status: 'active',
              excludedAt: null,
              excludedBy: null,
              exclusionReason: null,
              includedAt: instant(nowMs),
              includedBy: actor?.userId ?? null,
              updatedAt: sql`now()`,
            } as never),
      )
      .where('tenantId', '=', tenantId)
      .where('id', '=', participantId)
      .execute(),
  )
