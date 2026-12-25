import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { accept, REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  one,
  run,
  runningBatch,
  seed,
} from './support/round.ts'

// A round handed up, step by step to the end of the escalation route.

describe.runIf(postgresAvailable)('the escalation route', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-flow')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('carries a middle rung\u2019s objection up the ladder, with the opinion on record', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rf-mid-objection')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          // a second and a third judge at the same class, because the ladder
          // refuses whoever already judged an earlier step of the round
          const another = (name: string) =>
            Effect.gen(function* () {
              const who = one<{ id: string }>(
                yield* runSql(sql`
                  insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                  values (${f.t}, ${name}, ${f.studentType}, ${f.classA}) returning id`),
              ).id
              const grant = one<{ id: string }>(
                yield* runSql(sql`
                  insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
                  values (${f.t}, ${who}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
              ).id
              yield* accept(f.t, g.batch.id, who, grant)
              return { who, grant }
            })
          const second = yield* another('Second Judge')
          const groups = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const at = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
            quorum: { type: 'any' },
          })
          const item = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '\u4e2d\u9014\u5f02\u8bae\u7684\u9898',
              scoreGroupId: groups.groups[0]!.id,
              maxEntries: 1,
              config: {
                entryChannels: ['participant'],
                formConfig: {},
                scoringConfig: fixedScoring('1.00'),
                reviewPolicy: {
                  normal: { stages: [at('n1')] },
                  escalation: { stages: [at('d1'), at('d2')] },
                },
              },
            },
            admin,
          )
          yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const instanceId = sent.currentReviewInstanceId!
          const reviewer = f.principal(f.reviewer)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'escalate', comment: '\u62ff\u4e0d\u51c6\uff0c\u63d0\u8bf7\u590d\u6838' },
            reviewer,
          )
          const judge2 = f.principal(second.who)
          const midway = yield* assessment.getReviewInstance(f.t, instanceId, judge2)
          // the objection is an opinion that climbs, never a verdict here
          const objected = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'reject', comment: '\u590d\u6838\u8ba4\u4e3a\u4e0d\u5e94\u8ba4\u5b9a' },
            judge2,
          )
          // both judges of this round are spent: the ladder's last rung has
          // nobody independent left, which blocks rather than skips
          const parked = one<{ state: string; blocked_reason: string; current_stage_id: string }>(
            yield* runSql(sql`
              select state, blocked_reason, current_stage_id
              from review_instances where id = ${instanceId}`),
          )
          // a third judge is appointed, and the patrol releases the round
          const third = yield* another('Third Judge')
          yield* assessment.patrolReviewRounds
          const healed = one<{ state: string; blocked_reason: string | null }>(
            yield* runSql(sql`
              select state, blocked_reason from review_instances where id = ${instanceId}`),
          )
          const settled = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'reject', comment: '\u7ec8\u5ba1\u4e0d\u4e88\u8ba4\u5b9a' },
            f.principal(third.who),
          )
          return { midway, objected, parked, healed, settled }
        }),
      ),
    )
    // every rung may settle the matter, a middle rung may object or climb
    expect(result.midway.chain.route).toBe('escalation')
    expect(result.midway.chain.stageId).toBe('d1')
    expect(result.midway.actions).toMatchObject({
      approve: { state: 'available' },
      reject: { state: 'available' },
      escalate: { state: 'available' },
    })
    // the objection moved the round, and said why nobody could take it yet
    expect(result.objected.chain.stageId).toBe('d2')
    expect(result.parked).toEqual({
      state: 'blocked',
      blocked_reason: 'no-independent-reviewer',
      current_stage_id: 'd2',
    })
    expect(result.healed).toEqual({ state: 'active', blocked_reason: null })
    expect(result.settled.outcome).toBe('rejected')
    // the wait and the release are on the record between the words
    expect(result.settled.events.map((event) => event.kind)).toEqual([
      'submitted',
      'escalated',
      'opinion-rejected',
      'assignee-not-found',
      'assignee-found',
      'rejected',
    ])
  })

  // The escalation route is a pipeline (re-ruled 2026-09-25): a middle step
  // agreeing is an opinion the next step starts from, and only the route's
  // last live step concludes.
  // The patrol reads a stage's membership once and takes each round's own
  // people out of it itself: the participant, and whoever submitted. Both
  // stay out - a class whose only other member is the one who filed has
  // nobody to judge it - and the round comes back once that changes.
  it('holds a round whose remaining members are only the people who filed it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rf-patrol-own-people')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          // the participant and a classmate both hold the stage's role
          for (const who of [f.s1, f.s2]) {
            const grant = one<{ id: string }>(
              yield* runSql(sql`
                insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
                values (${f.t}, ${who}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
            ).id
            yield* accept(f.t, g.batch.id, who, grant)
          }
          const { instanceId } = yield* submitted(f, g, g.p1, f.s1)
          // the class's own reviewer steps down: the classmate is left
          yield* runSql(sql`
            update role_grants set revoked_at = now()
             where tenant_id = ${f.t} and user_id = ${f.reviewer} and role_id = ${f.reviewRole}`)
          const state = () =>
            Effect.map(
              runSql(
                sql`select state, blocked_reason from review_instances where id = ${instanceId}`,
              ),
              (rows) => one<{ state: string; blocked_reason: string | null }>(rows),
            )
          yield* assessment.patrolReviewRounds
          const withClassmate = yield* state()
          // the claim was submitted by the classmate: nobody independent is left
          const submittedBy = (who: string) =>
            runSql(sql`
              update entry_revisions er set actor_id = ${who}
                from review_instances ri
               where ri.id = ${instanceId} and er.id = ri.revision_id`)
          yield* submittedBy(f.s2)
          yield* assessment.patrolReviewRounds
          const ownPeopleOnly = yield* state()
          // submitted by the participant after all: the classmate may judge
          yield* submittedBy(f.s1)
          yield* assessment.patrolReviewRounds
          const released = yield* state()
          return { withClassmate, ownPeopleOnly, released }
        }),
      ),
    )
    expect(result.withClassmate).toEqual({ state: 'active', blocked_reason: null })
    expect(result.ownPeopleOnly).toEqual({
      state: 'blocked',
      blocked_reason: 'no-independent-reviewer',
    })
    expect(result.released).toEqual({ state: 'active', blocked_reason: null })
  })

  it('hands an escalation to the route, where a middle step only gives an opinion', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-escalation')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          // a second judge at the class: the escalator is spent for this round
          const second = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Second Judge', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const secondGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${second}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, second, secondGrant)
          const groups = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const at = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
            quorum: { type: 'any' },
          })
          // one ordinary step and two escalation steps, all landing on the same
          // level: this case is about the machine, not about the org
          const item = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '\u53ef\u63d0\u8bf7\u590d\u6838\u7684\u9898',
              scoreGroupId: groups.groups[0]!.id,
              maxEntries: 1,
              config: {
                entryChannels: ['participant'],
                formConfig: {},
                scoringConfig: fixedScoring('1.00'),
                reviewPolicy: {
                  normal: { stages: [at('n1')] },
                  escalation: { stages: [at('d1'), at('d2')] },
                },
              },
            },
            admin,
          )
          yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const instanceId = sent.currentReviewInstanceId!
          const reviewer = f.principal(f.reviewer)

          const onNormal = yield* assessment.getReviewInstance(f.t, instanceId, reviewer)
          const raised = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'escalate', comment: '\u62ff\u4e0d\u51c6\uff0c\u63d0\u8bf7\u590d\u6838' },
            reviewer,
          )
          // the escalator already judged this round: the ladder is closed to
          // them - the queue empties and even reading is over
          const escalatorQueue = yield* Effect.map(
            assessment.listReviewQueue(f.t, g.batch.id, {}, reviewer),
            (page) => page.items,
          )
          const escalatorRead = yield* Effect.exit(
            assessment.getReviewInstance(f.t, instanceId, reviewer),
          )
          // a middle step agreeing hands the round on with its opinion;
          // it does not settle anything
          const escalated = yield* assessment.getReviewInstance(
            f.t,
            instanceId,
            f.principal(second),
          )
          const opined = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve', comment: '材料可信' },
            f.principal(second),
          )
          const midway = one<{ status: string; recognitions: number }>(
            yield* runSql(sql`
              select e.status,
                (select count(*)::int from entry_recognitions r where r.entry_id = e.id)
                  as recognitions
              from entries e where e.id = ${entry.id}`),
          )
          // both judges at the class are spent for this round: a third one
          // is appointed, and the last step concludes
          const third = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Third Judge', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const thirdGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${third}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, third, thirdGrant)
          yield* assessment.patrolReviewRounds
          const atEnd = yield* assessment.getReviewInstance(f.t, instanceId, f.principal(third))
          const settled = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve' },
            f.principal(third),
          )
          return {
            onNormal,
            raised,
            escalatorQueue,
            escalatorRead,
            escalated,
            opined,
            midway,
            atEnd,
            settled,
          }
        }),
      ),
    )

    // the ordinary route offers to escalate; the ladder is entered whole
    expect(result.onNormal.chain.route).toBe('normal')
    expect(result.onNormal.chain.stageId).toBe('n1')
    expect(result.onNormal.actions).toMatchObject({
      approve: { state: 'available' },
      reject: { state: 'available' },
      escalate: { state: 'available' },
    })
    // raising it leaves the ordinary route entirely rather than carrying on
    expect(result.raised.chain.route).toBe('escalation')
    expect(result.raised.chain.stageId).toBe('d1')
    expect(result.escalatorQueue).toEqual([])
    expect(errorOf<{ _tag: string }>(result.escalatorRead)?._tag).toBe(
      'ASSESSMENT_REVIEW_NOT_FOUND',
    )
    // a middle step holds every word, escalating included, and approving
    // there is not the verdict
    expect(result.escalated.actions).toMatchObject({
      approve: { state: 'available' },
      reject: { state: 'available' },
      escalate: { state: 'available' },
      approvalConcludes: false,
    })
    expect(result.opined.state).toBe('blocked')
    expect(result.opined.chain.stageId).toBe('d2')
    expect(result.midway).toEqual({ status: 'in_review', recognitions: 0 })
    expect(result.atEnd.actions.approvalConcludes).toBe(true)
    expect(result.settled.outcome).toBe('approved')
    expect(result.settled.events.map((event) => event.kind)).toEqual([
      'submitted',
      'escalated',
      'opinion-approved',
      'assignee-not-found',
      'assignee-found',
      'approved',
    ])
  })

  it('steps over a rung held only by this round\u2019s own judges, and blocks on an empty one', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-rung-skip')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          // a role of its own for the last rung, held by somebody fresh
          const finalRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'final-judge', 'Final judge', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${finalRole}, p.id from permissions p
            where p.code = 'assessment.review.process'`)
          const closer = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Closer', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const closerGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${closer}, ${finalRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, closer, closerGrant)
          // and a role nobody holds at all, for the vacancy case
          const emptyRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'nobody-yet', 'Nobody yet', 'org', 'active', 'allow-list') returning id`),
          ).id
          const groups = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const at = (id: string, roleId: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [roleId] },
            quorum: { type: 'any' },
          })
          const filed = (title: string, escalation: unknown[]) =>
            Effect.gen(function* () {
              const item = yield* assessment.createItem(
                f.t,
                g.batch.id,
                {
                  itemType: 'evidence',
                  title,
                  scoreGroupId: groups.groups[0]!.id,
                  maxEntries: 1,
                  config: {
                    entryChannels: ['participant'],
                    formConfig: {},
                    scoringConfig: fixedScoring('1.00'),
                    reviewPolicy: {
                      normal: { stages: [at('n1', f.reviewRole)] },
                      escalation: { stages: escalation },
                    },
                  },
                },
                admin,
              )
              yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
              return item
            })
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)

          // the first rung is held only by the escalator: stepped over, and
          // the round lands on the fresh judge with the skip on record
          const skippable = yield* filed('\u53ef\u8df3\u8fc7\u7684\u68af\u5b50', [
            at('d1', f.reviewRole),
            at('d2', finalRole),
          ])
          const first = yield* assessment.createEntry(
            f.t,
            { itemId: skippable.id, participantId: g.p1, payload: {} },
            s1,
          )
          const firstSent = yield* assessment.setEntryStatus(f.t, first.id, 'in_review', s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            firstSent.currentReviewInstanceId!,
            { decision: 'escalate', comment: '\u63d0\u8bf7\u590d\u6838' },
            reviewer,
          )
          const landed = yield* assessment.getReviewInstance(
            f.t,
            firstSent.currentReviewInstanceId!,
            f.principal(closer),
          )

          // a rung nobody holds at all never skips: the duty is configured
          // and unstaffed, which is the administrator's to fix
          const stuck = yield* filed('\u7f3a\u5458\u7684\u68af\u5b50', [
            at('e1', emptyRole),
            at('e2', finalRole),
          ])
          const second = yield* assessment.createEntry(
            f.t,
            { itemId: stuck.id, participantId: g.p2, payload: {} },
            f.principal(f.s2),
          )
          const secondSent = yield* assessment.setEntryStatus(
            f.t,
            second.id,
            'in_review',
            f.principal(f.s2),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            secondSent.currentReviewInstanceId!,
            { decision: 'escalate', comment: '\u63d0\u8bf7\u590d\u6838' },
            reviewer,
          )
          const parked = one<{ state: string; blocked_reason: string; current_stage_id: string }>(
            yield* runSql(sql`
              select state, blocked_reason, current_stage_id
              from review_instances where id = ${secondSent.currentReviewInstanceId!}`),
          )
          return { landed, parked }
        }),
      ),
    )

    expect(result.landed.chain.route).toBe('escalation')
    expect(result.landed.chain.stageId).toBe('d2')
    // the stepped-over rung says so, on the chain and in the trail
    expect(result.landed.chain.escalation.find((stage) => stage.id === 'd1')?.skipped).toBe(
      'reviewer-conflict',
    )
    expect(result.landed.events.map((event) => event.kind)).toEqual([
      'submitted',
      'escalated',
      'stage-skipped',
    ])
    expect(result.parked).toEqual({
      state: 'blocked',
      blocked_reason: 'no-assignee',
      current_stage_id: 'e1',
    })
  })

  // A sitting held at the end of the ladder. The grammar forbids a panel on
  // the escalation route's last step because a split there would have
  // nowhere to go - but it checks that by POSITION, while a round walks by
  // RESOLUTION: a later step whose selector finds nobody for this
  // participant is stepped over, and the sitting before it becomes the last
  // one. The split has to settle there rather than take the vote down with it.
  it('settles a split sitting that turns out to be the end of the ladder', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-split-end')
          const assessment = yield* Assessment
          // a type nobody in this tenant stands under, so a stage asking for
          // it resolves to no node and the walk steps over it
          const nowhere = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_types (tenant_id, name)
              values (${f.t}, 'Faculty') returning id`),
          ).id
          const at = (id: string, type: string, quorum: unknown) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: type, roleIds: [f.reviewRole] },
            quorum,
          })
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: [at('class', f.classType, { type: 'any' })],
            escalation: [
              at('panel', f.classType, { type: 'all' }),
              // last by position, so the grammar allows the panel before it
              at('faculty', nowhere, { type: 'any' }),
            ],
          })
          // somebody at the panel step who has not judged this round: the
          // reviewer who escalates is excluded from the rungs above
          const colleague = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Colleague', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const grant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${colleague}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, colleague, grant)

          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const round = sent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            round,
            { decision: 'escalate', comment: '拿不准，请上一级看' },
            f.principal(f.reviewer),
          )
          const sitting = one<{ current_stage_id: string }>(
            yield* runSql(sql`
              select current_stage_id from review_instances where id = ${round}`),
          ).current_stage_id
          // the sitting says no, and there is no rung above it to say it to
          const settled = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              round,
              { decision: 'reject', comment: '仍不予认定' },
              f.principal(colleague),
            ),
          )
          const after = one<{ state: string; outcome: string | null; status: string }>(
            yield* runSql(sql`
              select ri.state, ri.outcome, e.status from review_instances ri
              join entries e on e.id = ri.entry_id where ri.id = ${round}`),
          )
          const panel = one<{ state: string; resolution: string | null }>(
            yield* runSql(sql`
              select state, resolution from review_panels
              where review_instance_id = ${round}`),
          )
          return { sitting, settled, after, panel }
        }),
      ),
    )
    // the escalation put the round on the panel, which the walk made the last
    // rung because the one after it resolves to nobody
    expect(result.sitting).toBe('panel')
    expect(Exit.isSuccess(result.settled)).toBe(true)
    // and the split is the refusal, rather than a vote thrown away
    expect(result.after).toMatchObject({
      state: 'completed',
      outcome: 'rejected',
      status: 'rejected',
    })
    // the sitting's own row says what the sitting did, not what a sitting
    // one rung lower would have done with the same split
    expect(result.panel).toEqual({ state: 'resolved', resolution: 'rejected' })
  })
})
