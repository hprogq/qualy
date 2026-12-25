import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { accept, NO_DOUBTS, REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  one,
  refusalOf,
  run,
  runningBatch,
  seed,
} from './support/round.ts'

// Rounds under way when an administrator changes the steps they go through.

describe.runIf(postgresAvailable)('a chain that moves under a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-flow')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('carries a stranded round onto the level the administrator just fixed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-reroute')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)

          // the level the question names has nobody in it
          yield* runSql(
            sql`update role_grants set revoked_at = now() where user_id = ${f.reviewer}`,
          )
          const stuck = yield* submitted(f, g, g.p1, f.s1)

          // somebody who does hold a level here, under a different role
          const standIn = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'stand-in', 'Stand-in reviewer', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${standIn}, p.id from permissions p
            where p.code = 'assessment.review.process'`)
          const grant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${f.recorder}, ${standIn}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, f.recorder, grant)

          // the same step, pointed at the role somebody actually holds
          const fixed = {
            entryChannels: ['participant'] as const,
            formConfig: {},
            scoringConfig: fixedScoring('3.00'),
            reviewPolicy: {
              normal: {
                stages: [
                  {
                    id: 'class',
                    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [standIn] },
                    quorum: { type: 'any' },
                  },
                ],
              },
              escalation: { stages: [] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: fixed }, admin),
          )
          const report = errorOf<{
            impactToken: string
            review: { open: number; blocked: number; sameStageMappable: number }
          }>(asked)!
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: fixed,
              reason: '原审核角色无人在岗',
              effects: {
                impactToken: report.impactToken,
                review: { open: 'reroute-blocked', missingCurrentStage: 'refuse' },
              },
            },
            admin,
          )

          const rounds = yield* runSql(sql`
            select id, round_no, state, outcome, origin, current_stage_id, supersedes_instance_id
            from review_instances where entry_id = ${stuck.entryId} order by round_no`)
          const entry = yield* assessment.getEntry(f.t, stuck.entryId, f.principal(f.s1))
          // and the new round is one the stand-in can actually work
          const queue = yield* assessment.listReviewQueue(
            f.t,
            g.batch.id,
            {},
            f.principal(f.recorder),
          )
          // the administrator's one act stays one event, on the round it
          // ended; the new round says how it began through origin alone
          const saidPerRound = yield* runSql(sql`
            select ri.round_no, re.kind from review_events re
            join review_instances ri on ri.id = re.review_instance_id
            where ri.entry_id = ${stuck.entryId}
            order by ri.round_no, re.created_at, re.id`)
          // whoever judges the new round reads the one before it, whatever
          // ended that: a re-routed round must never vanish from the account
          const newRoundId = one<{ id: string }>(
            yield* runSql(sql`
              select id from review_instances
              where entry_id = ${stuck.entryId} and round_no = 2`),
          ).id
          const onNewRound = yield* assessment.getReviewInstance(
            f.t,
            newRoundId,
            f.principal(f.recorder),
          )
          const story = yield* assessment.getEntryHistory(
            f.t,
            onNewRound.entryId,
            f.principal(f.recorder),
          )
          return {
            report,
            saidPerRound: (saidPerRound as { rows: { round_no: number; kind: string }[] }).rows,
            before: story.rounds
              .filter((round) => round.id !== newRoundId)
              .map((round) => [round.roundNo, round.events.at(-1)?.kind]),
            oldId: stuck.instanceId,
            rounds: (
              rounds as {
                rows: {
                  id: string
                  round_no: number
                  state: string
                  outcome: string | null
                  origin: string
                  current_stage_id: string
                  supersedes_instance_id: string | null
                }[]
              }
            ).rows,
            entry,
            queue: queue.items,
          }
        }),
      ),
    )

    expect(result.report.review).toMatchObject({
      open: 1,
      blocked: 1,
      sameStageMappable: 1,
      pastChanged: 0,
    })
    // one administrator act, one event - on the round it ended
    expect(result.saidPerRound).toEqual([
      { round_no: 1, kind: 'submitted' },
      { round_no: 1, kind: 'assignee-not-found' },
      { round_no: 1, kind: 'rerouted' },
    ])
    // the round before is THE round before: ended by a re-route, and said so
    expect(result.before).toEqual([[1, 'rerouted']])
    // the round it was standing in ends as superseded, never edited in place
    expect(result.rounds[0]).toMatchObject({
      round_no: 1,
      state: 'completed',
      outcome: 'superseded',
      origin: 'initial',
    })
    // and a new one opens at the same step, under the new policy
    expect(result.rounds[1]).toMatchObject({
      round_no: 2,
      state: 'active',
      origin: 'reroute',
      current_stage_id: 'class',
      supersedes_instance_id: result.oldId,
    })
    expect(result.entry.status).toBe('in_review')
    expect(result.entry.currentReviewInstanceId).toBe(
      result.rounds[1]!.round_no === 2 ? result.entry.currentReviewInstanceId : null,
    )
    expect(result.queue.map((one) => one.entryId)).toEqual([result.entry.id])
  })

  it('sends migrated rounds back to the start of their route when told to', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-restart')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: [
              {
                id: 'n1',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
              {
                id: 'n2',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const admin = f.principal(f.admin)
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
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          // walk to the second step, so the walked-so-far is real
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          // the same two steps, reordered: both survive, the past does not
          const swapped = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: fixedScoring('3.00'),
            reviewPolicy: {
              normal: {
                stages: [
                  {
                    id: 'n2',
                    selector: {
                      kind: 'roleAt',
                      nodeTypeId: f.classType,
                      roleIds: [f.reviewRole],
                    },
                    quorum: { type: 'any' },
                  },
                  {
                    id: 'n1',
                    selector: {
                      kind: 'roleAt',
                      nodeTypeId: f.classType,
                      roleIds: [f.reviewRole],
                    },
                    quorum: { type: 'any' },
                  },
                ],
              },
              escalation: { stages: [] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: swapped }, admin),
          )
          const report = errorOf<{
            impactToken: string
            review: { sameStageMappable: number; pastChanged: number }
          }>(asked)!
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: swapped,
              reason: '\u8c03\u6574\u5ba1\u6838\u987a\u5e8f',
              effects: {
                impactToken: report.impactToken,
                review: {
                  open: 'reroute-all',
                  missingCurrentStage: 'refuse',
                  // the administrator asked for a full re-review: the round
                  // lands at the start of its own route, not at its step
                  landing: 'route-start',
                },
              },
            },
            admin,
          )
          const rounds = yield* runSql(sql`
            select round_no, state, origin, current_stage_id
            from review_instances where entry_id = ${entryId} order by round_no`)
          return {
            report,
            rounds: (
              rounds as {
                rows: {
                  round_no: number
                  state: string
                  origin: string
                  current_stage_id: string
                }[]
              }
            ).rows,
          }
        }),
      ),
    )

    // both steps survive by identity, but what stands before the current one
    // changed - and the report says so before anybody confirms anything
    expect(result.report.review).toMatchObject({ sameStageMappable: 1, pastChanged: 1 })
    // the fresh round starts the route over, at the route's own first step
    expect(result.rounds[1]).toMatchObject({
      round_no: 2,
      state: 'active',
      origin: 'reroute',
      current_stage_id: 'n2',
    })
  })

  // An open round its claim no longer stands on - left by an older path that
  // moved the claim without ending the round - stays where it is when the
  // chain moves, and the save that moves every other round goes through.
  it('leaves a round its claim no longer stands on where it is when the chain moves', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-reroute-orphan')
          const assessment = yield* Assessment
          const stage = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
            quorum: { type: 'any' },
          })
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: [stage('n1'), stage('n2')],
          })
          const admin = f.principal(f.admin)
          const orphan = yield* submitted(f, g, g.p1, f.s1)
          const moving = yield* submitted(f, g, g.p2, f.s2)
          yield* runSql(
            sql`update entries set current_review_instance_id = null where id = ${orphan.entryId}`,
          )
          const swapped = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: fixedScoring('3.00'),
            reviewPolicy: {
              normal: { stages: [stage('n2'), stage('n1')] },
              escalation: { stages: [] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: swapped }, admin),
          )
          const report = errorOf<{ impactToken: string }>(asked)!
          const saved = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: swapped,
                reason: 'reorder the steps',
                effects: {
                  impactToken: report.impactToken,
                  review: { open: 'reroute-all', missingCurrentStage: 'refuse' },
                },
              },
              admin,
            ),
          )
          const roundsOf = (entryId: string) =>
            Effect.map(
              runSql(sql`
                select state, origin from review_instances
                where entry_id = ${entryId} order by round_no`),
              (rows) => (rows as { rows: { state: string; origin: string }[] }).rows,
            )
          return {
            saved,
            orphan: yield* roundsOf(orphan.entryId),
            moving: yield* roundsOf(moving.entryId),
          }
        }),
      ),
    )

    expect(result.saved._tag).toBe('Success')
    expect(result.orphan).toEqual([{ state: 'active', origin: 'initial' }])
    expect(result.moving).toEqual([
      { state: 'completed', origin: 'initial' },
      { state: 'active', origin: 'reroute' },
    ])
  })

  // A round keeps what it is when an administrator moves it onto a newer
  // chain. An appeal is the one round a claim may not be withdrawn out of -
  // withdrawing would quietly unmake the decision being contested - and the
  // withdrawal rule reads that off the round the claim currently stands on.
  it('keeps an appeal an appeal when the chain moves under it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-reroute-appeal')
          const assessment = yield* Assessment
          const at = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
            quorum: { type: 'any' },
          })
          const g = yield* runningBatch(f, {
            profile: [...NO_DOUBTS, 'assessment.entry.appeal'],
            stages: [at('n1')],
            escalation: [at('d1')],
          })
          const admin = f.principal(f.admin)
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'reject', comment: '材料不足' },
            f.principal(f.reviewer),
          )
          const appealed = yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '证书原件已补交，请复核' },
            s1,
          )
          // the administrator renames the ladder's step, which moves every
          // open round onto the new chain
          const swapped = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: fixedScoring('3.00'),
            reviewPolicy: { normal: { stages: [at('n1')] }, escalation: { stages: [at('d2')] } },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: swapped }, admin),
          )
          const report = errorOf<{ impactToken: string }>(asked)!
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: swapped,
              reason: '改环节名',
              effects: {
                impactToken: report.impactToken,
                review: {
                  open: 'reroute-all',
                  missingCurrentStage: 'refuse',
                  landing: 'route-start',
                },
              },
            },
            admin,
          )
          const moved = one<{ id: string; origin: string; appealed_instance_id: string | null }>(
            yield* runSql(sql`
              select id, origin, appealed_instance_id from review_instances
              where entry_id = ${entry.id} and supersedes_instance_id = ${appealed.id}`),
          )
          // the claim follows its appeal onto the replacement, keeping the
          // refusal it is contesting
          const standing = one<{ status: string; current_review_instance_id: string }>(
            yield* runSql(sql`
              select status, current_review_instance_id from entries where id = ${entry.id}`),
          )
          const seen = yield* assessment.getEntry(f.t, entry.id, s1)
          // and the claim is still not withdrawable out of it
          const withdrawn = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entry.id, 'draft', s1),
          )
          // the replacement is decided like any appeal, and it is still the
          // one appeal: what it concludes cannot be appealed again
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            moved.id,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          const again = yield* Effect.exit(
            assessment.appealEntry(f.t, entry.id, { reason: '认定仍有误' }, s1),
          )
          return {
            moved,
            standing,
            openRound: seen.openRound,
            contested: sent.currentReviewInstanceId!,
            withdrawn,
            again,
          }
        }),
      ),
    )
    expect(result.moved).toMatchObject({
      origin: 'appeal',
      appealed_instance_id: result.contested,
    })
    expect(result.standing).toEqual({
      status: 'rejected',
      current_review_instance_id: result.moved.id,
    })
    expect(result.openRound).toEqual({ origin: 'appeal' })
    expect(refusalOf(result.withdrawn)?.reason).toBe('appeal-not-withdrawable')
    expect(refusalOf(result.again)?.reason).toBe('appeal-exhausted')
  })
})
