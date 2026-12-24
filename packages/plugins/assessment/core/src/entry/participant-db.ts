import { Effect } from 'effect'
import { sql } from 'kysely'
import { staffReachOver } from '../access/db.ts'
import { db } from '../db/sql.ts'

// The person an entry is about, where they stand, and who may read them.

export interface ParticipantAnchor {
  id: string
  userId: string
  status: 'active' | 'excluded'
  anchorNodeId: string
  anchorPath: string
  anchorLineage: readonly { nodeId: string; nodeTypeId: string }[]
}

export const participantOf = (tenantId: string, batchId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select(['id', 'userId', 'status', 'assessmentAnchorNodeId', 'anchorLineage'])
        .select([sql<string>`anchor_path::text`.as('anchorPathText')])
        .where('tenantId', '=', tenantId)
        // the batch is part of the identity: the same person holds a row per
        // round, and a row from another round must read as nothing here
        // rather than travel on to the foreign key
        .where('batchId', '=', batchId)
        .where('id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row
          ? ({
              id: String((row as Record<string, unknown>)['id']),
              userId: String((row as Record<string, unknown>)['userId']),
              status: String((row as Record<string, unknown>)['status']) as 'active' | 'excluded',
              anchorNodeId: String((row as Record<string, unknown>)['assessmentAnchorNodeId']),
              anchorPath: String((row as Record<string, unknown>)['anchorPathText']),
              anchorLineage: ((row as Record<string, unknown>)['anchorLineage'] ?? []) as readonly {
                nodeId: string
                nodeTypeId: string
              }[],
            } satisfies ParticipantAnchor)
          : null,
      ),
    )

/**
 * How much of one participant a member of staff reads once they may open
 * them: the whole account and every claim handed in, or the account alone
 * (ruling of 2026-09-29: listing somebody's claims with no task in hand
 * takes a reading power, and recording is a writing one - the office's own
 * records are read where they are made, on the record page).
 */
export type AccountReading = 'whole' | 'account'

/**
 * Whether this member of staff may act on this participant, with the whole
 * of the M1 authority arithmetic plus the half M1 could not ask: scope.
 *
 * What the assignment still carries, intersected with what this batch
 * accepted, minus what it took back - and now also: the assignment's anchor
 * covers the participant's frozen anchor (self = the very node, subtree =
 * the frozen path under the grant node's live path, tenant role = anywhere),
 * and the grant's resource, if it names one, is this batch. Holding
 * entry.record over college A says nothing about a participant frozen under
 * college B.
 */
export const staffReachesParticipant = (input: {
  tenantId: string
  batchId: string
  userId: string
  /** several read as any one of them covering the participant */
  permissionCode: string | readonly string[]
  participant: ParticipantAnchor
}) =>
  db
    .query((k) =>
      k
        .selectNoFrom((eb) =>
          staffReachOver({
            tenantId: input.tenantId,
            batchId: input.batchId,
            userId: input.userId,
            permissionCode: input.permissionCode,
            anchorNodeId: eb.val(input.participant.anchorNodeId),
            anchorPath: eb.val(input.participant.anchorPath),
          }).as('reaches'),
        )
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Boolean(row.reaches)))

/** the live path of a frozen node, or null when the node no longer exists */
export const nodePathOf = (tenantId: string, nodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select((eb) => [eb.cast<string>('path', 'text').as('pathText')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', nodeId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? String((row as Record<string, unknown>)['pathText']) : null)))

/**
 * Where a round standing at one step is recorded: the step's unit and that
 * unit's live path, or neither at a vacancy.
 *
 * A vacant step - a `nearestRole` nobody holds anywhere on the lineage - has
 * no unit to name and is still a place a round stands, blocked for want of
 * an assignee (ADR 0007). Refusing to enter it left the judge below able
 * only to approve, a sitting with any dissent unable ever to conclude, and a
 * participant told the submission could not be reviewed at all. Null only
 * when the step names a unit whose path is gone, which is data a write must
 * not build on.
 */
export const standingPlace = (tenantId: string, stage: { readonly nodeId: string | null }) =>
  Effect.gen(function* () {
    const nodeId = stage.nodeId
    if (nodeId === null) return { nodeId: null as string | null, nodePath: null as string | null }
    const nodePath = yield* nodePathOf(tenantId, nodeId)
    return nodePath === null ? null : { nodeId, nodePath }
  })
