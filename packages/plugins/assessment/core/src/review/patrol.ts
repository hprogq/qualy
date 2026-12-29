import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { nodePathOf } from '../entry/participant-db.ts'
import { advanceReviewInstance, insertReviewEvent } from '../entry/round-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { nearestRoleNode } from './chain-db.ts'
import { stageById } from './chain.ts'
import { setInstanceState } from './db.ts'
import { endPanelAssignment, livePanelSeats, openPanelOf } from './panel-db.ts'
import { openInstances, tenantsWithOpenRounds } from './patrol-db.ts'
import { NOBODY, reviewersAt } from './reviewers-db.ts'

export interface PatrolMethods {
  /** re-resolves every open round's stage and heals both ways (§14) */
  readonly patrolReviewRounds: Effect.Effect<{ blocked: number; released: number }>
}

export const makePatrolMethods = ({ withDb }: ServiceContext): PatrolMethods => {
  return {
    /**
     * The patrol (§14): the one mechanism trusted to keep the queues true.
     *
     * Nothing hooks the writes that change who can review - granting a role,
     * revoking one, moving the tree, editing a policy, disabling a user -
     * because a hook missed is a round stuck forever and a hook added is
     * this logic scattered across ten write paths in two plugins. Instead
     * every open round's current stage is re-resolved on a cadence and the
     * state follows what it finds, in both directions: appoint somebody and
     * the stuck rounds wake by themselves, revoke the last holder and the
     * rounds say so. Idempotent, re-entrant, and safe beside a human doing
     * the same thing - each write is conditional on the state it read.
     */
    patrolReviewRounds: Effect.gen(function* () {
      const tenants = yield* dieQuery(withDb(tenantsWithOpenRounds))
      let blocked = 0
      let released = 0
      for (const tenantId of tenants) {
        const rounds = yield* dieQuery(withDb(openInstances(tenantId)))
        // one membership resolution per (batch, roles, node) rather than per
        // round: a class with forty waiting entries asks the same question
        // forty times. Membership only - the per-filing exclusions are per
        // round. The batch belongs in the key because membership is a batch
        // question: acceptance and denies are recorded per batch, so two
        // batches standing at the same class with the same role can hold
        // different answers, and this loop sees every batch of the tenant.
        const staffing = new Map<string, readonly string[]>()
        for (const round of rounds) {
          // A round stopped at a vacant step - a `nearestRole` nobody held
          // anywhere on the participant's lineage - has no unit to ask about.
          // It is asked again here, along the same frozen lineage: once
          // somebody is appointed, the step finds its unit and the round is
          // placed there, still blocked, and released below by the same
          // staffing question as every other round. The frozen route is not
          // re-resolved; only the step the round stands at is placed.
          let nodeId = round.currentNodeId
          if (nodeId === null) {
            const vacant = stageById(
              round.effectivePolicy,
              round.currentRoute,
              round.currentStageId,
            )
            if (round.state !== 'blocked' || vacant?.selector.kind !== 'nearestRole') continue
            const found = yield* dieQuery(
              withDb(
                nearestRoleNode({
                  tenantId,
                  batchId: round.batchId,
                  roleId: vacant.selector.roleId,
                  lineage: round.lineage,
                }),
              ),
            )
            const path =
              found === null ? null : yield* dieQuery(withDb(nodePathOf(tenantId, found)))
            if (found === null || path === null) continue
            const placed = yield* dieQuery(
              withDb(
                advanceReviewInstance({
                  tenantId,
                  instanceId: round.id,
                  fromRoute: round.currentRoute,
                  fromStageId: round.currentStageId,
                  toRoute: round.currentRoute,
                  toStageId: round.currentStageId,
                  roleIds: vacant.roleIds,
                  nodeId: found,
                  nodePath: path,
                  state: 'blocked',
                  blockedReason: 'no-assignee',
                }),
              ),
            )
            if (!placed) continue
            nodeId = found
          }
          const key = `${round.batchId}:${nodeId}:${[...round.currentRoleIds].sort().join(',')}`
          let staff = staffing.get(key)
          if (staff === undefined) {
            staff = yield* dieQuery(
              withDb(
                reviewersAt({
                  tenantId,
                  batchId: round.batchId,
                  nodeId,
                  roleIds: round.currentRoleIds,
                  subjectUserId: NOBODY,
                  actorId: NOBODY,
                }),
              ),
            )
            staffing.set(key, staff)
          }
          const members = staff.length
          // Who could act on this very round: the filing's own people out,
          // and on an escalation step whoever already judged an earlier one.
          // Every answer below belongs to the step this round stood on when
          // the sweep read it, so every write below names that step and
          // simply misses a round that has moved on since - the next tick
          // will look at it where it now is.
          //
          // Off the escalation route the filing's own people are the whole
          // difference between membership and eligibility - mayReview's last
          // two terms, the participant and whoever submitted - so they are
          // taken out of the membership already read. Asked of the database
          // once per round instead, the same question cost a query each,
          // almost all of it planning: 270 a sweep over the demonstration's
          // 253 open rounds, against 17 distinct memberships.
          const eligible =
            members === 0
              ? ([] as readonly string[])
              : round.currentRoute === 'escalation'
                ? yield* dieQuery(
                    withDb(
                      reviewersAt({
                        tenantId,
                        batchId: round.batchId,
                        nodeId,
                        roleIds: round.currentRoleIds,
                        subjectUserId: round.subjectUserId,
                        actorId: round.actorId,
                        excludeJudgedOfInstanceId: round.id,
                      }),
                    ),
                  )
                : staff.filter((one) => one !== round.subjectUserId && one !== round.actorId)
          const stage = stageById(round.effectivePolicy, round.currentRoute, round.currentStageId)
          let actionable = eligible.length > 0
          let reason = members === 0 ? 'no-assignee' : 'no-independent-reviewer'
          if (stage !== null && stage.quorum.type === 'all') {
            const panel = yield* dieQuery(
              withDb(
                openPanelOf(tenantId, round.id, {
                  route: round.currentRoute,
                  stageId: round.currentStageId,
                }),
              ),
            )
            if (panel !== null) {
              // A constituted sitting: the question is no longer "is anyone
              // eligible" but "can this sitting still complete". Seats whose
              // unvoted occupants lost standing are freed here, so the
              // vacancy is visible to whoever could fill it.
              const seats = yield* dieQuery(withDb(livePanelSeats(tenantId, panel.id)))
              const still = new Set(eligible)
              const occupied = new Set<string>()
              let workable = 0
              let held = 0
              for (const seat of seats) {
                if (seat.voted !== null) {
                  held += 1
                  occupied.add(seat.userId)
                  continue
                }
                if (still.has(seat.userId)) {
                  held += 1
                  workable += 1
                  occupied.add(seat.userId)
                  continue
                }
                const freed = yield* dieQuery(
                  withDb(
                    endPanelAssignment({
                      tenantId,
                      assignmentId: seat.assignmentId,
                      reason: 'eligibility-lost',
                    }),
                  ),
                )
                // a freeing that lost its race means the seat spoke after all
                if (!freed) {
                  held += 1
                  occupied.add(seat.userId)
                }
              }
              const vacancies = panel.seatCount - held
              const fillable = eligible.filter((one) => !occupied.has(one))
              actionable = workable > 0 || (vacancies > 0 && fillable.length > 0)
              if (members > 0) reason = 'panel-seat-unfilled'
            }
          }
          // The move and the event it is, in one transaction. Written as two
          // autocommits they could come apart: a crash in between left a
          // round blocked with nothing in its history saying why, and that
          // history is the only account the person waiting on it has.
          const moveRound = (
            from: 'active' | 'blocked',
            to: 'active' | 'blocked',
            kind: string,
            blockedReason: string | null,
          ) =>
            dieQuery(
              withDb(
                transaction(
                  Effect.gen(function* () {
                    const moved = yield* setInstanceState({
                      tenantId,
                      instanceId: round.id,
                      from,
                      to,
                      blockedReason,
                      at: { route: round.currentRoute, stageId: round.currentStageId },
                    })
                    if (!moved) return false
                    yield* insertReviewEvent({
                      tenantId,
                      reviewInstanceId: round.id,
                      kind,
                      actorId: null,
                    })
                    return true
                  }),
                ),
              ),
            )
          if (round.state === 'active' && !actionable) {
            if (yield* moveRound('active', 'blocked', 'assignee-not-found', reason)) blocked += 1
          } else if (round.state === 'blocked' && actionable) {
            if (yield* moveRound('blocked', 'active', 'assignee-found', null)) released += 1
          } else if (round.state === 'blocked' && round.blockedReason !== reason) {
            // Still stuck, and no longer for the reason it gives: the last
            // holder of a step only its own filer could have judged has left
            // it, say. The alert tells an administrator what to mend by this
            // word, so it follows what the sweep found. Nothing happened to
            // the round, and its history says nothing.
            yield* dieQuery(
              withDb(
                setInstanceState({
                  tenantId,
                  instanceId: round.id,
                  from: 'blocked',
                  to: 'blocked',
                  blockedReason: reason,
                  at: { route: round.currentRoute, stageId: round.currentStageId },
                }),
              ),
            )
          }
        }
      }
      return { blocked, released }
    }).pipe(Effect.withSpan('Assessment.patrolReviewRounds')),
  }
}
