import { Effect } from 'effect'
import { expressionBuilder, sql } from 'kysely'
import { type AuthorizationScope, scopeCoverage } from '@qualy/rbac-contract'
import { stillAsAccepted } from '../access/db.ts'
import { db, type Schema } from '../db/sql.ts'

// Whom a round exists for: the people it is about, the people working on it,
// and whoever administers it from above.

/** a builder for predicates over the batch row a query reads unaliased */
export const batchRow = () => expressionBuilder<Schema, 'AssessmentBatch'>()

/**
 * A batch every one of whose people stands inside this person's reach.
 *
 * The roster is the batch's only population, so it is also the only thing
 * administration can be measured against: managing a round means managing
 * everybody in it. A round nobody has been added to yet is reachable by
 * anyone holding the permission at all - there is nothing yet to be outside
 * of, and a draft its author could not open would be unusable.
 */
/**
 * A batch this person administers: the units it is run from, and everybody
 * on it today.
 *
 * Both halves are needed, and neither is enough on its own. Containment of
 * the roster alone is vacuously true of a round with nobody in it, which made
 * an empty draft everybody's - including an administrator of some other
 * college, who could then fill it with their own people. The frozen anchors
 * are what an empty round still belongs to; the roster is what it has become.
 */
export const withinReach = (held: AuthorizationScope) => {
  const eb = batchRow()
  if (held.tenantWide) return eb.lit(true)
  if (held.anchors.length === 0) return eb.lit(false)
  const anchors = () =>
    eb
      .selectFrom('BatchManagementAnchor as ma')
      .whereRef('ma.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('ma.batchId', '=', 'AssessmentBatch.id')
  const roster = () =>
    eb
      .selectFrom('BatchParticipant as bp')
      .whereRef('bp.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('bp.batchId', '=', 'AssessmentBatch.id')
      .where('bp.status', '=', 'active')
  return eb.and([
    eb.not(
      eb.exists(
        anchors()
          .innerJoin('OrgNode as mn', (join) =>
            join.onRef('mn.tenantId', '=', 'ma.tenantId').onRef('mn.id', '=', 'ma.orgNodeId'),
          )
          .select('ma.orgNodeId')
          .where((q) =>
            q.not(
              scopeCoverage(held, {
                id: q.ref('mn.id'),
                tenantId: q.ref('mn.tenantId'),
                path: q.ref('mn.path'),
              }),
            ),
          ),
      ),
    ),
    eb.not(
      eb.exists(
        roster()
          .select('bp.id')
          .where((q) =>
            q.not(
              scopeCoverage(held, {
                id: q.ref('bp.assessmentAnchorNodeId'),
                tenantId: q.ref('bp.tenantId'),
                path: q.ref('bp.anchorPath'),
              }),
            ),
          ),
      ),
    ),
    // and it has to belong to somewhere: a round with no boundary and
    // nobody on it is nobody's, and "nobody's" must not resolve to
    // "anybody holding the permission somewhere". Tenant-wide authority
    // reads it above; a scoped administrator does not.
    eb.or([eb.exists(anchors().select('ma.orgNodeId')), eb.exists(roster().select('bp.id'))]),
  ])
}

/**
 * Whether a stage of this round has actually begun, by the clock.
 *
 * The same question the gate asks, asked the same way: a stage is in effect
 * from its own instant, whether or not the sweeper has got round to writing
 * that down. Reading the materialized projection instead left a window every
 * morning in which the stage had opened its actions and the round it belongs
 * to was still invisible.
 *
 * Stages that began before the round was last closed count too (ruling of
 * 2026-09-25 #27): a round reopened for a stage still to come has already
 * happened once, and waiting for its next stage does not take back what its
 * participants filed and were scored in it.
 */
const hasBegun = () => {
  const eb = batchRow()
  return eb.exists(
    eb
      .selectFrom('BatchPhase as ph')
      .select('ph.id')
      .whereRef('ph.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('ph.batchId', '=', 'AssessmentBatch.id')
      .where((q) =>
        q(q.fn.coalesce('ph.actualEntryAt', 'ph.plannedEntryAt'), '<=', sql<Date>`now()`),
      ),
  )
}

/**
 * A batch a participant is in, or was in.
 *
 * Any membership row, not only a live one (§32.56). Being taken off the list
 * ends what somebody may do in the round; it does not unsay that they were in
 * it, and everything they filed while they were is still theirs to look at.
 * What they may still DO is a different question, asked of a different query
 * (activeParticipantByUser) and answered by the authority layer.
 *
 * They are told about the round when it begins - a date in the diary is a
 * plan its administrators are still writing - and they keep it afterwards: a
 * round is archived to stop the work, not to take back what happened in it.
 */
const isParticipant = (userId: string) => {
  const eb = batchRow()
  return eb.and([
    eb.or([
      eb('AssessmentBatch.status', '=', 'archived'),
      eb.and([eb('AssessmentBatch.status', '=', 'active'), hasBegun()]),
    ]),
    eb.exists(
      eb
        .selectFrom('BatchParticipant as bp')
        .select('bp.id')
        .whereRef('bp.tenantId', '=', 'AssessmentBatch.tenantId')
        .whereRef('bp.batchId', '=', 'AssessmentBatch.id')
        .where('bp.userId', '=', userId),
    ),
  ])
}

/**
 * A batch somebody works on, measured by what they can actually do in it.
 *
 * The same arithmetic the batch's own authority uses - what the assignment
 * still carries, intersected with what this batch accepted, minus what it
 * has taken back - rather than a shorter question about whether the grant
 * looks alive. A member of staff whose role has since lost every capability
 * this round accepted has no authority here, and reading the round is one of
 * the things authority is for.
 */
export const isStaff = (userId: string) => {
  const eb = batchRow()
  return eb.exists(
    eb
      .selectFrom('BatchAccessSource as bas')
      .innerJoin('RoleGrant as rg', (join) =>
        join.onRef('rg.tenantId', '=', 'bas.tenantId').onRef('rg.id', '=', 'bas.roleAssignmentId'),
      )
      .innerJoin('Role as ro', (join) =>
        join.onRef('ro.tenantId', '=', 'rg.tenantId').onRef('ro.id', '=', 'rg.roleId'),
      )
      .innerJoin('BatchAccessSourcePermission as sp', (join) =>
        join.onRef('sp.tenantId', '=', 'bas.tenantId').onRef('sp.sourceId', '=', 'bas.id'),
      )
      .select('bas.id')
      .whereRef('bas.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('bas.batchId', '=', 'AssessmentBatch.id')
      .where('bas.subjectId', '=', userId)
      .where('rg.userId', '=', userId)
      .where('rg.revokedAt', 'is', null)
      .where((q) =>
        q.or([q('rg.validFrom', 'is', null), q('rg.validFrom', '<=', sql<Date>`now()`)]),
      )
      .where((q) =>
        q.or([q('rg.validUntil', 'is', null), q('rg.validUntil', '>', sql<Date>`now()`)]),
      )
      .where('ro.status', '=', 'active')
      .where(stillAsAccepted())
      .where((q) =>
        q.or([
          q('ro.permissionMode', '=', 'all-active'),
          q.exists(
            q
              .selectFrom('RolePermission as rp')
              .innerJoin('Permission as pe', 'pe.id', 'rp.permissionId')
              .select('rp.roleId')
              .whereRef('rp.tenantId', '=', 'ro.tenantId')
              .whereRef('rp.roleId', '=', 'ro.id')
              .whereRef('pe.code', '=', 'sp.permissionCode'),
          ),
        ]),
      )
      .where((q) =>
        q.not(
          q.exists(
            q
              .selectFrom('BatchAccessDeny as dn')
              .select('dn.id')
              .whereRef('dn.tenantId', '=', 'bas.tenantId')
              .whereRef('dn.batchId', '=', 'bas.batchId')
              .whereRef('dn.subjectId', '=', 'bas.subjectId')
              .whereRef('dn.permissionCode', '=', 'sp.permissionCode'),
          ),
        ),
      ),
  )
}

/**
 * What one person may see of the batches.
 *
 * Three separate ways in, each with its own rule: administering the whole
 * roster, working on it under an authority that still stands, or being in it
 * once it has begun. They were one predicate before, and the shortest of the
 * three quietly decided the other two.
 */
export const visibleTo = (viewer: { held: AuthorizationScope; userId: string }) =>
  batchRow().or([withinReach(viewer.held), isStaff(viewer.userId), isParticipant(viewer.userId)])

/** whether one batch is one this person may read at all */
export const batchVisibleTo = (
  tenantId: string,
  batchId: string,
  viewer: { held: AuthorizationScope; userId: string },
) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(sql<boolean>`true`.as('visible'))
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .where(visibleTo(viewer))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether this batch is one this person administers - the same question the
 * list answers when it projects `manageable`, asked of one row.
 *
 * It exists so that the write guard cannot ask it any other way. Deciding
 * administration a second time from the anchors as bare node ids gave a
 * different answer the moment org moved a unit: a participant's anchor_path
 * is frozen where org_nodes.path is live, so one relocation left the round
 * listed and manageable for one administrator whose every write was refused,
 * and writable by another who could not see it at all.
 *
 * null when there is no such batch: nothing here can say whose it is, and the
 * caller decides whether that is a refusal or a not-found.
 */
export const batchWithinReach = (tenantId: string, batchId: string, held: AuthorizationScope) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(withinReach(held).as('reachable'))
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : row.reachable === true)))
