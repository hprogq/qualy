import { Effect, Result } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { participantOf, staffReachesParticipant } from '../entry/participant-db.ts'
import type { EntryMethods } from '../entry/service.ts'
import {
  BatchNotFound,
  EntryNotFound,
  EntryPayloadInvalid,
  ItemNotFound,
  ParticipantNotFound,
} from '../errors.ts'
import { validateReviewPolicy } from '../item/policy.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { batchUnits, orgTypesNamed, unitAbove } from '../units/db.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { chainNames, stageNodesOf } from './chain-db.ts'
import { resolvePolicy as resolveTrackingPolicy, type ReviewRoute } from './chain.ts'
import { instanceOf as trackingInstanceOf } from './db.ts'
import { blockedGroups } from './patrol-db.ts'
import { readPolicy as trackingPolicyOf } from './policy.ts'
import {
  itemDemandsOf,
  levelGroupsOf,
  routeDemandsOf,
  unreachableOf,
  unreachablePage,
  unreachableTotal,
} from './reach.ts'
import { NOBODY, reviewersAt } from './reviewers-db.ts'
import { readReviewRoutes, type ReviewRouteStage } from './tracking.ts'

export interface OversightMethods {
  readonly getReviewTracking: (
    tenantId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<
    | { available: false }
    | {
        available: true
        state: string
        roundNo: number | null
        stages: readonly ReviewRouteStage[]
      },
    EntryNotFound | AccessDenied
  >
  readonly previewReviewRoutes: (
    tenantId: string,
    batchId: string,
    input: { participantId: string; policy: unknown },
    as: Principal,
  ) => Effect.Effect<
    { stages: readonly ReviewRouteStage[] },
    BatchNotFound | AccessDenied | ParticipantNotFound | EntryPayloadInvalid
  >
  readonly reviewCoverage: (
    tenantId: string,
    batchId: string,
    stage: { nodeTypeId: string; roleIds: readonly string[] },
    as: Principal,
  ) => Effect.Effect<
    {
      nodes: readonly {
        id: string
        name: string
        /** the unit it is a part of, where the reader runs that as well */
        above: { id: string; name: string } | null
        people: number
        reviewers: number
      }[]
    },
    BatchNotFound | AccessDenied
  >
  /**
   * The people a review route has nowhere to stand for, a page at a time:
   * one question's current route, or the unit kinds a route being composed
   * asks for.
   */
  readonly listUnreachableParticipants: (
    tenantId: string,
    batchId: string,
    query: {
      route:
        | { readonly kind: 'item'; readonly itemId: string; readonly route: ReviewRoute }
        | { readonly kind: 'levels'; readonly nodeTypeIds: readonly string[] }
      page: number
      limit: number
    },
    as: Principal,
  ) => Effect.Effect<
    {
      rows: readonly {
        participantId: string
        userId: string
        displayName: string
        businessNo: string | null
        unitPath: readonly (string | null)[]
      }[]
      total: number
      page: number
    },
    BatchNotFound | ItemNotFound | AccessDenied
  >
  readonly reviewAlerts: (
    tenantId: string,
    batchId: string,
    as: Principal,
    groupPage?: number,
  ) => Effect.Effect<
    {
      blocked: {
        groupPage: number
        groupTotal: number
        pageSize: number
        waiting: number
        units: number
      }
      groups: readonly {
        /** nothing when the step resolved to no unit: a duty nobody holds */
        nodeId: string | null
        nodeName: string | null
        /** the unit from the root down; empty where there is no unit */
        unitPath: readonly string[]
        roleIds: readonly string[]
        roleNames: readonly string[]
        reason: 'no-assignee' | 'no-independent-reviewer' | 'panel-seat-unfilled'
        waiting: number
      }[]
      /** questions whose route has nowhere to stand for some of the roster */
      unreachable: {
        routes: readonly {
          itemId: string
          itemTitle: string
          route: ReviewRoute
          participants: number
          levelNames: readonly string[]
        }[]
        cannotSubmit: number
        cannotAppeal: number
      }
    },
    BatchNotFound | AccessDenied
  >
}

export const makeOversightMethods = (
  { withDb, rbac }: ServiceContext,
  { requireRosterReach, requireBatchAdministration, requireAccountReach }: BatchAuthority,
  entryMethods: EntryMethods,
): OversightMethods => {
  return {
    getReviewTracking: Effect.fn('Assessment.getReviewTracking')(function* (tenantId, entryId, as) {
      const entry = yield* entryMethods.getEntry(tenantId, entryId, as)
      const participant = yield* dieQuery(
        withDb(participantOf(tenantId, entry.batchId, entry.participantId)),
      )
      if (participant === null) return yield* new EntryNotFound()
      const administration = yield* Effect.result(requireRosterReach(as, tenantId, entry.batchId))
      // Whoever reads this person whole is told on their page who may judge
      // each claim of theirs that waits, and is told the same at the claim.
      // Somebody's own claims are not told to them by way of what they are to
      // others: that takes the permission, as before.
      const readsWhole =
        participant.userId !== as.userId &&
        (yield* requireAccountReach(as, tenantId, entry.batchId, entry.participantId).pipe(
          Effect.map((reading) => reading === 'whole'),
          Effect.catch(() => Effect.succeed(false)),
        ))
      const allowed =
        readsWhole ||
        (Result.isSuccess(administration) &&
          (yield* rbac.canAt(as, 'assessment.review.track', participant.anchorNodeId))) ||
        (yield* dieQuery(
          withDb(
            staffReachesParticipant({
              tenantId,
              batchId: entry.batchId,
              userId: as.userId,
              permissionCode: 'assessment.review.track',
              participant,
            }),
          ),
        ))
      if (!allowed) return { available: false } as const
      if (entry.currentReviewInstanceId === null)
        return { available: true, state: entry.status, roundNo: null, stages: [] } as const
      const row = yield* dieQuery(
        withDb(trackingInstanceOf(tenantId, entry.currentReviewInstanceId)),
      )
      if (row === null) return yield* new EntryNotFound()
      if (row.state === 'completed')
        return { available: true, state: row.state, roundNo: row.roundNo, stages: [] } as const
      const stages = yield* dieQuery(
        withDb(
          readReviewRoutes({
            tenantId,
            batchId: row.batchId,
            policy: row.effectivePolicy,
            subjectUserId: row.subjectUserId,
            actorId: row.actorId,
            current: { instanceId: row.id, route: row.currentRoute, stageId: row.currentStageId },
          }),
        ),
      )
      return { available: true, state: row.state, roundNo: row.roundNo, stages } as const
    }),

    previewReviewRoutes: Effect.fn('Assessment.previewReviewRoutes')(
      function* (tenantId, batchId, input, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        // looked at while it is being composed: either route may still be empty
        const issues = validateReviewPolicy(input.policy, { filed: false })
        if (issues.length > 0)
          return yield* new EntryPayloadInvalid({
            issues: issues.map((issue) => ({ field: issue.path, reason: issue.reason })),
          })
        const participant = yield* dieQuery(
          withDb(participantOf(tenantId, batchId, input.participantId)),
        )
        if (participant === null || participant.status !== 'active')
          return yield* new ParticipantNotFound()
        const policy = yield* dieQuery(
          withDb(
            resolveTrackingPolicy({
              tenantId,
              batchId,
              policy: trackingPolicyOf(input.policy),
              lineage: participant.anchorLineage,
            }),
          ),
        )
        const stages = yield* dieQuery(
          withDb(
            readReviewRoutes({
              tenantId,
              batchId,
              policy,
              subjectUserId: participant.userId,
              actorId: participant.userId,
            }),
          ),
        )
        return { stages }
      },
    ),

    /**
     * Whether a review stage, as it is being composed, has anybody in it.
     *
     * Asked of the same definition submission and the queue ask, with a
     * subject nobody can be, so the count is "who could judge here at all"
     * rather than "who could judge this person". A level with no unit and a
     * unit with no reviewer are both answers an administrator can act on -
     * and the only moment acting is cheap is while the question is open.
     */
    reviewCoverage: Effect.fn('Assessment.reviewCoverage')(function* (
      tenantId: string,
      batchId: string,
      stage: { nodeTypeId: string; roleIds: readonly string[] },
      as: Principal,
    ) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      yield* requireRosterReach(as, tenantId, batchId)
      const nodes = yield* dieQuery(
        withDb(stageNodesOf({ tenantId, batchId, nodeTypeId: stage.nodeTypeId })),
      )
      const above = unitAbove(
        yield* dieQuery(
          withDb(batchUnits(tenantId, batchId, yield* rbac.listAuthorizedScope(as, BATCH_MANAGE))),
        ),
      )
      const counted: ((typeof nodes)[number] & {
        above: ReturnType<typeof above>
        reviewers: number
      })[] = []
      for (const node of nodes) {
        const holders = yield* dieQuery(
          withDb(
            reviewersAt({
              tenantId,
              batchId,
              nodeId: node.id,
              roleIds: stage.roleIds,
              // a subject nobody is, so the self-review exclusion takes
              // nobody out of a count that is about the stage, not a filing
              subjectUserId: NOBODY,
              actorId: NOBODY,
            }),
          ),
        )
        counted.push({ ...node, above: above(node.id), reviewers: holders.length })
      }
      return { nodes: counted }
    }),

    listUnreachableParticipants: Effect.fn('Assessment.listUnreachableParticipants')(
      function* (tenantId, batchId, query, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // the same door as the alert panel these people are counted on
        yield* requireRosterReach(as, tenantId, batchId)
        return yield* dieQuery(
          withDb(
            transaction(
              Effect.gen(function* () {
                let levels: readonly string[] | null
                if (query.route.kind === 'levels') {
                  levels = query.route.nodeTypeIds
                } else {
                  const { itemId, route } = query.route
                  const demands = yield* itemDemandsOf(tenantId, batchId, itemId)
                  if (demands === null) return yield* new ItemNotFound()
                  // a route that finds its person wherever they sit, or one nobody's
                  // claim walks, makes no demand and misses nobody
                  levels = demands.find((demand) => demand.route === route)?.levels ?? null
                }
                if (levels === null) return { rows: [], total: 0, page: 1 }
                const total = yield* unreachableTotal(tenantId, batchId, levels)
                const window = pageWindow(query.page, query.limit, total)
                const rows = yield* unreachablePage(tenantId, batchId, levels, {
                  offset: window.offset,
                  limit: query.limit,
                })
                return { rows, total, page: window.page }
              }),
              { isolation: 'repeatable read', readOnly: true },
            ),
          ),
        )
      },
    ),

    /** the rounds nobody can act on, as the batch's own alert panel reads them */
    reviewAlerts: Effect.fn('Assessment.reviewAlerts')(function* (
      tenantId: string,
      batchId: string,
      as: Principal,
      groupPage = 1,
    ) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      yield* requireRosterReach(as, tenantId, batchId)
      const { groups, blocked } = yield* dieQuery(
        withDb(
          transaction(blockedGroups(tenantId, batchId, groupPage), {
            isolation: 'repeatable read',
            readOnly: true,
          }),
        ),
      )
      const roleNames = yield* dieQuery(
        withDb(
          chainNames({
            tenantId,
            nodeIds: [],
            roleIds: groups.flatMap((group) => group.roleIds),
          }),
        ),
      )
      // the rounds that cannot start at all beside the ones that stopped:
      // what no appointment mends, said before anybody files into it
      const reach = unreachableOf(
        yield* dieQuery(withDb(routeDemandsOf(tenantId, batchId))),
        yield* dieQuery(withDb(levelGroupsOf(tenantId, batchId))),
      )
      const levelNames = new Map(
        (yield* dieQuery(
          withDb(orgTypesNamed(tenantId, [...new Set(reach.routes.flatMap((one) => one.levels))])),
        )).map((type) => [type.id, type.name]),
      )
      return {
        blocked,
        groups: groups.map((group) => ({
          nodeId: group.nodeId,
          nodeName: group.nodeName,
          unitPath: group.unitPath,
          roleIds: group.roleIds,
          roleNames: group.roleIds.map((roleId) => roleNames.roles.get(roleId) ?? roleId),
          reason: group.reason,
          waiting: group.waiting,
        })),
        unreachable: {
          routes: reach.routes.map((one) => ({
            itemId: one.itemId,
            itemTitle: one.itemTitle,
            route: one.route,
            participants: one.participants,
            levelNames: one.levels.flatMap((level) => {
              const name = levelNames.get(level)
              return name === undefined ? [] : [name]
            }),
          })),
          cannotSubmit: reach.cannotSubmit,
          cannotAppeal: reach.cannotAppeal,
        },
      }
    }),
  }
}
