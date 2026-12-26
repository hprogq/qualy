import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import {
  decideReviewAtCurrentStage,
  GATED,
  ok,
  one,
  run,
  runningBatch,
  seed,
} from './support/round.ts'
import { pendingChanges, setAccessDeny } from './support/staff.ts'

let db: Awaited<ReturnType<typeof createTestContext>>
beforeAll(async () => {
  if (postgresAvailable) db = await createTestContext('review-tracking', { migrations: 'apply' })
}, 120_000)
afterAll(async () => {
  await db?.dispose()
})

describe.runIf(postgresAvailable)('review tracking and route previews', () => {
  it('requires both entry visibility and tracking permission, then resolves live reviewers', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('tracking')
          const assessment = yield* Assessment
          const policy = {
            normal: {
              stages: [
                {
                  id: 'first',
                  label: 'First review',
                  selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                  quorum: { type: 'any' },
                },
              ],
            },
            escalation: { stages: [] },
          }
          policy.normal.stages.push({
            ...policy.normal.stages[0]!,
            id: 'second',
            label: 'Later review',
          })
          const g = yield* runningBatch(f, {
            profile: [...GATED, 'assessment.review.process'],
            stages: policy.normal.stages,
          })
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            f.principal(f.s1),
          )
          const submitted = yield* assessment.setEntryStatus(
            f.t,
            entry.id,
            'in_review',
            f.principal(f.s1),
          )
          const hidden = yield* assessment.getReviewTracking(f.t, entry.id, f.principal(f.s1))
          const visible = yield* assessment.getReviewTracking(f.t, entry.id, f.principal(f.admin))
          const preview = yield* assessment.previewReviewRoutes(
            f.t,
            g.batch.id,
            { participantId: g.p1, policy },
            f.principal(f.admin),
          )
          const deniedPreview = yield* Effect.exit(
            assessment.previewReviewRoutes(
              f.t,
              g.batch.id,
              { participantId: g.p1, policy },
              f.principal(f.s1),
            ),
          )
          const trackingRole = one<{ id: string }>(
            yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, anchor_mode)
            values (${f.t}, 'tracking-only', 'Tracking only', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`insert into role_permissions (tenant_id, role_id, permission_id)
        select ${f.t}, ${trackingRole}, id from permissions where code = 'assessment.review.track'`)
          yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
        values (${f.t}, ${f.s1}, ${trackingRole}, ${f.classA}, 'self')`)
          const beforeAcceptance = yield* assessment.getReviewTracking(
            f.t,
            entry.id,
            f.principal(f.s1),
          )
          const { offered } = yield* pendingChanges(
            assessment,
            f.t,
            g.batch.id,
            f.principal(f.admin),
          )
          yield* assessment.decideAccessChanges(
            f.t,
            g.batch.id,
            {
              act: 'accept',
              changes: {
                ids: offered
                  .filter(({ codes }) => codes.includes('assessment.review.track'))
                  .map(({ id }) => id),
              },
              reason: null,
            },
            f.principal(f.admin),
          )
          const own = yield* assessment.getReviewTracking(f.t, entry.id, f.principal(f.s1))
          const other = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            f.principal(f.s2),
          )
          yield* assessment.setEntryStatus(f.t, other.id, 'in_review', f.principal(f.s2))
          const outsideOwn = yield* Effect.exit(
            assessment.getReviewTracking(f.t, other.id, f.principal(f.s1)),
          )
          yield* setAccessDeny(
            assessment,
            f.t,
            g.batch.id,
            { userId: f.s1, permission: 'assessment.review.track', denied: true },
            f.principal(f.admin),
          )
          const withdrawn = yield* assessment.getReviewTracking(f.t, entry.id, f.principal(f.s1))

          const foreign = yield* Effect.exit(
            assessment.getReviewTracking(f.t, entry.id, f.principal(f.s2)),
          )
          yield* runSql(
            sql`update role_grants set revoked_at = now() where tenant_id = ${f.t} and user_id = ${f.reviewer}`,
          )
          const revoked = yield* assessment.getReviewTracking(f.t, entry.id, f.principal(f.admin))
          yield* runSql(
            sql`update role_grants set revoked_at = null where tenant_id = ${f.t} and user_id = ${f.reviewer}`,
          )
          const roundId = submitted.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            roundId,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            roundId,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          const concluded = yield* assessment.getReviewTracking(f.t, entry.id, f.principal(f.admin))
          return {
            hidden,
            beforeAcceptance,
            withdrawn,
            visible,
            preview,
            deniedPreview,
            own,
            foreign,
            revoked,
            reviewer: f.reviewer,
            concluded,
            outsideOwn,
          }
        }),
      ),
    )
    expect(result.hidden).toEqual({ available: false })
    expect(result.beforeAcceptance).toEqual({ available: false })
    expect(Exit.isFailure(result.outsideOwn)).toBe(true)
    expect(result.withdrawn).toEqual({ available: false })
    expect(result.visible.available).toBe(true)
    expect(result.preview.stages).toHaveLength(2)
    expect(result.concluded).toMatchObject({ available: true, stages: [] })
    if (!result.visible.available || !result.own.available || !result.revoked.available)
      throw new Error('tracking unavailable')
    expect(result.visible.stages).toHaveLength(1)
    expect(result.visible.stages[0]?.id).toBe('first')
    expect(
      result.visible.stages.find((stage) => stage.current)?.reviewers.map((person) => person.id),
    ).toEqual([result.reviewer])
    expect(result.preview.stages[0]?.reviewers.map((person) => person.id)).toEqual([
      result.reviewer,
    ])
    expect(Exit.isFailure(result.deniedPreview)).toBe(true)
    expect(result.own.stages).toEqual(result.visible.stages)
    expect(Exit.isFailure(result.foreign)).toBe(true)
    expect(result.revoked.stages.find((stage) => stage.current)?.reviewers).toEqual([])
    expect(result.revoked.stages.find((stage) => stage.current)?.blockedReason).toBe('no-assignee')
  })

  it('tells the same to whoever reads that person whole, and never of their own claims', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('tracking-whole')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...GATED, 'assessment.review.process'],
            stages: [
              {
                id: 'first',
                label: 'First review',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const file = (participantId: string, userId: string) =>
            Effect.gen(function* () {
              const entry = yield* assessment.createEntry(
                f.t,
                { itemId: g.item.id, participantId, payload: {} },
                f.principal(userId),
              )
              yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', f.principal(userId))
              return entry.id
            })
          const mine = yield* file(g.p1, f.s1)
          const theirs = yield* file(g.p2, f.s2)
          // one of the people of the round reads all of it as well
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
              values (${f.t}, 'reads-all', 'Reads all', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${role}, id from permissions where code = 'assessment.entry.read-all'`)
          yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.t}, ${f.s1}, ${role}, ${f.classA}, 'self')`)
          const { offered } = yield* pendingChanges(
            assessment,
            f.t,
            g.batch.id,
            f.principal(f.admin),
          )
          yield* assessment.decideAccessChanges(
            f.t,
            g.batch.id,
            {
              act: 'accept',
              changes: {
                ids: offered
                  .filter(({ codes }) => codes.includes('assessment.entry.read-all'))
                  .map(({ id }) => id),
              },
              reason: null,
            },
            f.principal(f.admin),
          )
          return {
            theirs: yield* assessment.getReviewTracking(f.t, theirs, f.principal(f.s1)),
            mine: yield* assessment.getReviewTracking(f.t, mine, f.principal(f.s1)),
            member: yield* assessment.getParticipant(f.t, g.batch.id, g.p2, f.principal(f.s1)),
          }
        }),
      ),
    )
    if (!result.theirs.available) throw new Error('not told whom it waits for')
    // the same people their own page names
    expect(result.theirs.stages[0]?.reviewers.map(({ name }) => name)).toEqual(
      result.member.reviewers[0]?.names,
    )
    expect(result.mine).toEqual({ available: false })
  })
})
