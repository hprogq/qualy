import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { accept, NO_DOUBTS } from './support/review-rounds.ts'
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

// A conclusion contested by the person it is about.

describe.runIf(postgresAvailable)('contesting a conclusion', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-flow')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  // An appeal walks the escalation route alone (§32.62). A question
  // configured with no escalation step has nowhere to hear one, which is a
  // different thing to tell the appellant from a route whose steps name no
  // level above them.
  it('tells an appellant when the question has no escalation step at all', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-no-appeal-route')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: [...NO_DOUBTS, 'assessment.entry.appeal'] })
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
          // the card and the detail say it before the press, as the write does
          const card = (yield* assessment.listMyEntries(f.t, g.batch.id, {}, s1)).entries[0]!
          const detail = yield* assessment.getEntry(f.t, entry.id, s1)
          const appealed = yield* Effect.exit(
            assessment.appealEntry(f.t, entry.id, { reason: '请复核' }, s1),
          )
          return { card: card.capabilities, detail: detail.capabilities, appealed }
        }),
      ),
    )
    expect(refusalOf(result.appealed)?.reason).toBe('no-appeal-route')
    expect(result.card.appeal).toEqual({ state: 'blocked', reason: 'no-appeal-route' })
    expect(result.detail.appeal).toEqual({ state: 'blocked', reason: 'no-appeal-route' })
    // the other door out of a rejection stays open
    expect(result.card.submit.state).toBe('available')
  })

  // An escalation route whose every step asks for a kind of unit the
  // appellant sits under none of has nowhere to hear them either, and no
  // appointment mends it: the card says so before the press, as the write
  // does, rather than offering an appeal that comes back refused.
  it('tells an appellant when the escalation route has nowhere to stand for them', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-appeal-no-level')
          const assessment = yield* Assessment
          const department = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_types (tenant_id, name) values (${f.t}, 'Department') returning id`),
          ).id
          const g = yield* runningBatch(f, {
            profile: [...NO_DOUBTS, 'assessment.entry.appeal'],
            escalation: [
              {
                id: 'department',
                selector: { kind: 'roleAt', nodeTypeId: department, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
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
          const card = (yield* assessment.listMyEntries(f.t, g.batch.id, {}, s1)).entries[0]!
          const detail = yield* assessment.getEntry(f.t, entry.id, s1)
          const appealed = yield* Effect.exit(
            assessment.appealEntry(f.t, entry.id, { reason: '请复核' }, s1),
          )
          return { card: card.capabilities, detail: detail.capabilities, appealed }
        }),
      ),
    )
    expect(refusalOf(result.appealed)?.reason).toBe('review-level-missing')
    expect(result.card.appeal).toEqual({ state: 'blocked', reason: 'review-level-missing' })
    expect(result.detail.appeal).toEqual({ state: 'blocked', reason: 'review-level-missing' })
  })

  // What may be done to the claim is read where the claim is held (§32.75):
  // inside the transaction, under the batch lock, after the re-read. Asked
  // at the door instead, the window would be answered from a reading taken
  // before anything was locked, and it would also answer ahead of the
  // staleness test - so somebody contesting a conclusion their claim has
  // already outgrown would be told the window is shut rather than that they
  // are arguing with the wrong conclusion.
  it('contests the conclusion the claim stands on, not one it has outgrown', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-appeal-order')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...NO_DOUBTS, 'assessment.entry.appeal'],
            escalation: [
              {
                id: 'college',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const firstSent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const first = firstSent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            first,
            { decision: 'reject', comment: '材料不足' },
            reviewer,
          )
          // filed again with more in it and approved: the first round is no
          // longer the conclusion the claim stands on
          yield* assessment.appendEntryRevision(f.t, entry.id, { payload: {} }, s1)
          const secondSent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const second = secondSent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            second,
            { decision: 'approve', comment: '这次齐了' },
            reviewer,
          )
          const appealed = yield* assessment.appealEntry(f.t, entry.id, { reason: '不服' }, s1)
          return {
            first,
            second,
            contested: one<{ appealed_instance_id: string | null }>(
              yield* runSql(
                sql`select appealed_instance_id from review_instances where id = ${appealed.id}`,
              ),
            ).appealed_instance_id,
          }
        }),
      ),
    )
    // an appeal contests what the claim stands on now. Naming a round was
    // the old door, and naming an outgrown one was a refusal it had to
    // check for; the claim only ever has one standing decision, so there is
    // nothing left to get wrong
    expect(result.contested).toBe(result.second)
    expect(result.contested).not.toBe(result.first)
  })

  // An appeal argues with the conclusion the claim stands on now. The trail
  // keeps every earlier round so a reader can see how the claim got here,
  // but only the current pointers say what is still open to argument -
  // otherwise a rejection already answered by a later approval could take
  // the claim back off that approval, and reopen it against the older
  // filing, on material the claim itself has moved past.
  it('contests one standing conclusion apiece, and only once at a time', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-superseded')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...NO_DOUBTS, 'assessment.entry.appeal'],
            escalation: [
              {
                id: 'college',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const s2 = f.principal(f.s2)
          const reviewer = f.principal(f.reviewer)

          // one claim rejected, filed again with more in it, and approved:
          // two rounds against two different filings
          const one_ = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const firstSent = yield* assessment.setEntryStatus(f.t, one_.id, 'in_review', s1)
          const first = firstSent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            first,
            { decision: 'reject', comment: '材料不足' },
            reviewer,
          )
          yield* assessment.appendEntryRevision(f.t, one_.id, { payload: {} }, s1)
          const secondSent = yield* assessment.setEntryStatus(f.t, one_.id, 'in_review', s1)
          const second = secondSent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            second,
            { decision: 'approve', comment: '这次齐了' },
            reviewer,
          )
          yield* assessment.appealEntry(f.t, one_.id, { reason: '仍有异议' }, s1)

          // the other claim keeps one filing throughout: rejected, and asked
          // again unchanged, which is the participant's right (§32.65). Both
          // rounds judged the same revision, so only the pointer tells the
          // two conclusions apart
          const two = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            s2,
          )
          const earlySent = yield* assessment.setEntryStatus(f.t, two.id, 'in_review', s2)
          const early = earlySent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            early,
            { decision: 'reject', comment: '不予认定' },
            reviewer,
          )
          const lateSent = yield* assessment.setEntryStatus(f.t, two.id, 'in_review', s2)
          const late = lateSent.currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            late,
            { decision: 'reject', comment: '仍不予认定' },
            reviewer,
          )
          const sameFiling = one<{ same: boolean }>(
            yield* runSql(sql`
              select (select revision_id from review_instances where id = ${early})
                   = (select revision_id from review_instances where id = ${late}) as same`),
          ).same

          // and that live conclusion contested twice at once: the batch lock
          // orders the two, so the claim takes exactly one transition and the
          // loser is told a round is already under way
          const together = yield* Effect.all(
            [
              Effect.exit(assessment.appealEntry(f.t, two.id, { reason: '请复核一次' }, s2)),
              Effect.exit(assessment.appealEntry(f.t, two.id, { reason: '请再复核一次' }, s2)),
            ],
            { concurrency: 'unbounded' },
          )
          const contested = yield* runSql(sql`
            select appealed_instance_id from review_instances
            where origin = 'appeal' and entry_id in (${one_.id}, ${two.id})
            order by created_at, id`)

          return { first, second, sameFiling, late, contested, together }
        }),
      ),
    )
    // two rounds judged one filing, so only the pointer tells the two
    // conclusions apart - and the appeal took the one the claim stands on
    expect(result.sameFiling).toBe(true)
    // sent together, one opens the appeal and the other is refused
    expect(result.together.filter((exit) => Exit.isSuccess(exit))).toHaveLength(1)
    // and every appeal that was allowed contests the round its claim stands
    // on - one apiece, the second and the late one
    expect(
      (result.contested.rows as readonly { appealed_instance_id: string }[]).map(
        (row) => row.appealed_instance_id,
      ),
    ).toEqual([result.second, result.late])
  })

  it('walks an appeal down the ladder, open to the judges of the round it contests', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-appeal')
          const assessment = yield* Assessment
          // an appeal window: no escalating, only appeals and the reviews of them
          const g = yield* runningBatch(f, {
            profile: [
              'assessment.entry.create',
              'assessment.entry.submit',
              'assessment.entry.appeal',
              'assessment.review.process',
            ],
          })
          const admin = f.principal(f.admin)
          // a second judge, for the rung after the first one's objection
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
          const item = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '\u53ef\u7533\u8bc9\u7684\u9898',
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
          const reviewer = f.principal(f.reviewer)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const first = sent.currentReviewInstanceId!
          // escalating is shut off in this window, so the reviewer decides
          const escalationShut = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              first,
              { decision: 'escalate', comment: '\u60f3\u4e0a\u62a5' },
              reviewer,
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            first,
            { decision: 'reject', comment: '\u6750\u6599\u4e0d\u8db3' },
            reviewer,
          )
          // somebody else's decision is not theirs to contest
          const stranger = yield* Effect.exit(
            assessment.appealEntry(f.t, entry.id, { reason: '\u4e0d\u670d' }, f.principal(f.s2)),
          )
          const wordless = yield* Effect.exit(
            assessment.appealEntry(f.t, entry.id, { reason: '  ' }, s1),
          )
          const appealed = yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '\u8bc1\u4e66\u539f\u4ef6\u5df2\u8865\u4ea4\uff0c\u8bf7\u590d\u6838' },
            s1,
          )
          const second_ = appealed.id
          // one open round per claim: the same decision cannot be contested twice
          const again = yield* Effect.exit(
            assessment.appealEntry(f.t, entry.id, { reason: '\u518d\u6765\u4e00\u6b21' }, s1),
          )
          // The judge who rejected the first round is eligible for the appeal
          // on purpose (\u00a732.66): a fresh round means fresh standing, and the
          // rejecter re-examining their own call is re-examination, not
          // self-review. Their queue holds it.
          const rejecterQueue = yield* Effect.map(
            assessment.listReviewQueue(f.t, g.batch.id, {}, reviewer),
            (page) => page.items.map((one) => one.instanceId),
          )
          const midway = yield* assessment.getReviewInstance(f.t, second_, reviewer)
          // a middle rung's rejection is an opinion that climbs
          const objected = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            second_,
            { decision: 'reject', comment: '\u4ecd\u8ba4\u4e3a\u4e0d\u5e94\u8ba4\u5b9a' },
            reviewer,
          )
          const atEnd = yield* assessment.getReviewInstance(f.t, second_, f.principal(second))
          const settled = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            second_,
            { decision: 'reject', comment: '\u590d\u6838\u540e\u4ecd\u4e0d\u4e88\u8ba4\u5b9a' },
            f.principal(second),
          )
          const rounds = yield* runSql(sql`
            select round_no, origin, current_route, revision_id,
                   appealed_instance_id, outcome
            from review_instances where entry_id = ${entry.id} order by round_no`)
          return {
            escalationShut,
            stranger,
            wordless,
            appealed,
            again,
            rejecterQueue,
            midway,
            objected,
            atEnd,
            settled,
            firstId: first,
            secondId: second_,
            rows: (
              rounds as {
                rows: {
                  round_no: number
                  origin: string
                  current_route: string
                  revision_id: string
                  appealed_instance_id: string | null
                  outcome: string | null
                }[]
              }
            ).rows,
          }
        }),
      ),
    )

    // the phase, not the policy, is what shut escalating off
    expect(refusalOf(result.escalationShut)?.reason).toBe('phase-closed')
    expect(errorOf<{ _tag: string }>(result.stranger)?._tag).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    expect(refusalOf(result.wordless)?.reason).toBe('reason-required')
    expect(refusalOf(result.again)?.reason).toBe('review-already-open')

    // the appeal opens on the escalation route against the very same filing
    expect(result.appealed.chain.route).toBe('escalation')
    expect(result.appealed.chain.stageId).toBe('d1')
    expect(result.rows[1]).toMatchObject({
      round_no: 2,
      origin: 'appeal',
      current_route: 'escalation',
      revision_id: result.rows[0]!.revision_id,
      appealed_instance_id: result.firstId,
    })

    // the first round's rejecter takes the appeal like any other judge
    expect(result.rejecterQueue).toContain(result.secondId)
    expect(result.midway.actions).toMatchObject({
      approve: { state: 'available' },
      reject: { state: 'available' },
      // climbing is the ladder's own machinery, not the phase's
      escalate: { state: 'available' },
    })
    // and their objection climbed to somebody who had not yet judged round 2
    expect(result.objected.chain.stageId).toBe('d2')
    expect(result.atEnd.actions).toMatchObject({
      approve: { state: 'available' },
      reject: { state: 'available' },
      escalate: { state: 'blocked', reason: 'route-end' },
    })
    expect(result.settled.outcome).toBe('rejected')
    expect(result.settled.events.map((event) => event.kind)).toEqual([
      'appealed',
      'opinion-rejected',
      'rejected',
    ])
  })
})
