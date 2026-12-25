import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { accept, REVIEW_OPEN, submitted } from './support/review-rounds.ts'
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

// Who is shown what to judge, and in which order.

describe.runIf(postgresAvailable)('the queue of a reviewer', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-flow')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('answers the queue only to whoever the one definition admits', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-defn')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { instanceId } = yield* submitted(f, g, g.p1, f.s1)

          // somebody holding the same role over the whole college, accepted
          // and all - a subtree grant participates in jurisdiction, never in
          // stage membership
          const collegeA = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_nodes where tenant_id = ${f.t} and name = 'College A'`,
            ),
          ).id
          const wide = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Vice Dean', ${f.studentType}, ${collegeA}) returning id`),
          ).id
          const wideGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${wide}, ${f.reviewRole}, ${collegeA}, 'subtree') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, wide, wideGrant)

          // the same role anchored on the stage node itself, written the way
          // an administrator ordinarily writes one - coverage says nothing
          // about membership, the anchor does
          const near = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Head Teacher', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const nearGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${near}, ${f.reviewRole}, ${f.classA}, 'subtree') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, near, nearGrant)

          const queueOf = (who: string) =>
            Effect.map(
              assessment.listReviewQueue(f.t, g.batch.id, {}, f.principal(who)),
              (page) => page.items,
            )
          const forReviewer = yield* queueOf(f.reviewer)
          const forWide = yield* queueOf(wide)
          const forNear = yield* queueOf(near)
          const forRecorder = yield* queueOf(f.recorder)

          // take the acceptance back: the queue empties, and the next
          // submission cannot even arrive - one definition, both doors
          yield* runSql(sql`
            insert into batch_access_denies (tenant_id, batch_id, subject_id, permission_code)
            values (${f.t}, ${g.batch.id}, ${f.reviewer}, 'assessment.review.process')`)
          const denied = yield* queueOf(f.reviewer)
          // the submission still lands - a round with nobody in it waits for
          // somebody rather than blaming the student - but the queue that
          // one definition governs is empty for the person just denied
          const arrival = yield* submitted(f, g, g.p2, f.s2)
          const afterArrival = yield* queueOf(f.reviewer)

          return {
            instanceId,
            forReviewer,
            forWide,
            forNear,
            forRecorder,
            denied,
            arrival,
            afterArrival,
          }
        }),
      ),
    )

    expect(result.forReviewer).toHaveLength(1)
    expect(result.forReviewer[0]).toMatchObject({
      instanceId: result.instanceId,
      itemTitle: '退役复学',
      participantName: 'Zhang San',
      roundNo: 1,
    })
    // anchored above the stage: jurisdiction, not membership
    expect(result.forWide).toEqual([])
    // anchored on the stage's own node: a member, whatever its coverage
    expect(result.forNear.map((item) => item.instanceId)).toEqual([result.instanceId])
    expect(result.forRecorder).toEqual([])
    expect(result.denied).toEqual([])
    expect(result.arrival.instanceId).toBeDefined()
    expect(result.afterArrival).toEqual([])
  })

  it('admits a stage grant only once the batch accepted that very assignment', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-same-src')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { instanceId } = yield* submitted(f, g, g.p1, f.s1)

          // an inspector: review.process accepted into this batch, through a
          // role that is NOT the stage's
          const inspectorRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'inspector', 'Inspector', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${inspectorRole}, p.id from permissions p
            where p.code = 'assessment.review.process'`)
          const inspector = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Inspector', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const inspectorGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${inspector}, ${inspectorRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, inspector, inspectorGrant)

          // now they are also handed the stage role - but the batch has not
          // accepted THAT assignment, and the older acceptance may not carry it
          const stageGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${inspector}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
          ).id
          const queueOf = () =>
            Effect.map(
              assessment.listReviewQueue(f.t, g.batch.id, {}, f.principal(inspector)),
              (page) => page.items,
            )
          const borrowed = yield* queueOf()
          const judged = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'approve' },
              f.principal(inspector),
            ),
          )

          yield* accept(f.t, g.batch.id, inspector, stageGrant)
          const accepted = yield* queueOf()
          return { borrowed, judged, accepted, instanceId }
        }),
      ),
    )

    expect(result.borrowed).toEqual([])
    // not even readable through the stage: without the accepted stage
    // assignment they are a stranger to this round
    expect(errorOf<{ _tag: string }>(result.judged)?._tag).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    expect(result.accepted.map((item) => item.instanceId)).toEqual([result.instanceId])
  })

  it('shows a round only to its own people, and lets none of them judge themselves', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-people')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          // the second student also holds the review role at the class,
          // accepted and all - distance is the only thing keeping them out
          const peerGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${f.s2}, ${f.reviewRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, f.s2, peerGrant)
          const own = yield* submitted(f, g, g.p2, f.s2)

          const s2Queue = yield* assessment.listReviewQueue(f.t, g.batch.id, {}, f.principal(f.s2))
          const selfJudged = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              own.instanceId,
              { decision: 'approve' },
              f.principal(f.s2),
            ),
          )
          const asSubject = yield* assessment.getReviewInstance(
            f.t,
            own.instanceId,
            f.principal(f.s2),
          )
          const asAdmin = yield* assessment.getReviewInstance(
            f.t,
            own.instanceId,
            f.principal(f.admin),
          )
          const adminJudged = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              own.instanceId,
              { decision: 'approve' },
              f.principal(f.admin),
            ),
          )
          const strangerRead = yield* Effect.exit(
            assessment.getReviewInstance(f.t, own.instanceId, f.principal(f.s3)),
          )
          const strangerJudged = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              own.instanceId,
              { decision: 'approve' },
              f.principal(f.s3),
            ),
          )
          const settled = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            own.instanceId,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          return {
            s2Queue: s2Queue.items,
            selfJudged,
            asSubject,
            asAdmin,
            adminJudged,
            strangerRead,
            strangerJudged,
            settled,
          }
        }),
      ),
    )

    expect(result.s2Queue).toEqual([])
    expect(refusalOf(result.selfJudged)?.reason).toBe('not-reviewer')
    expect(result.asSubject.capabilities.canDecide).toBe(false)
    expect(result.asAdmin.capabilities.canDecide).toBe(false)
    expect(refusalOf(result.adminJudged)?.reason).toBe('not-reviewer')
    expect(errorOf<{ _tag: string }>(result.strangerRead)?._tag).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    expect(errorOf<{ _tag: string }>(result.strangerJudged)?._tag).toBe(
      'ASSESSMENT_REVIEW_NOT_FOUND',
    )
    expect(result.settled.outcome).toBe('approved')
  })

  it('pages the queue whoever waited longest first, and clamps out-of-range pages', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-pages')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const first = yield* submitted(f, g, g.p1, f.s1)
          const second = yield* submitted(f, g, g.p2, f.s2)
          const of = (request: { limit: string; page?: string }) =>
            assessment.listReviewQueue(f.t, g.batch.id, request, f.principal(f.reviewer))
          return {
            first,
            second,
            page1: yield* of({ limit: '1' }),
            page2: yield* of({ limit: '1', page: '2' }),
            tampered: yield* of({ limit: '1', page: '99' }),
          }
        }),
      ),
    )

    expect(result.page1.items.map((item) => item.instanceId)).toEqual([result.first.instanceId])
    expect(result.page1).toMatchObject({ total: 2, page: 1, people: 2 })
    expect(result.page2.items.map((item) => item.instanceId)).toEqual([result.second.instanceId])
    expect(result.page2.page).toBe(2)
    expect(result.tampered.page).toBe(2)
    expect(result.tampered.items.map((item) => item.instanceId)).toEqual([result.second.instanceId])
  })

  it('finds a claim’s page and its neighbours, leaving out what was dealt with a moment ago', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-neighbours')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* runSql(
            sql`update assessment_items set max_entries = 30 where tenant_id = ${f.t} and id = ${g.item.id}`,
          )
          const ids: string[] = []
          for (let index = 0; index < 9; index += 1)
            ids.push((yield* submitted(f, g, g.p1, f.s1)).instanceId)
          const of = (request: { focus: string; exclude?: readonly string[] }) =>
            assessment.listReviewQueue(
              f.t,
              g.batch.id,
              { limit: '4', ...request },
              f.principal(f.reviewer),
            )
          return {
            ids,
            middle: yield* of({ focus: ids[4]! }),
            first: yield* of({ focus: ids[0]! }),
            after: yield* of({ focus: ids[4]!, exclude: [ids[3]!, ids[5]!] }),
            gone: yield* of({ focus: ids[4]!, exclude: [ids[4]!] }),
          }
        }),
      ),
    )
    const { ids } = result
    expect(result.middle).toMatchObject({
      page: 2,
      total: 9,
      firstId: ids[0],
      at: { place: 5, previousId: ids[3], nextId: ids[5] },
    })
    expect(result.middle.items.map((item) => item.instanceId)).toEqual(ids.slice(4, 8))
    expect(result.first.at).toEqual({ place: 1, previousId: null, nextId: ids[1] })
    expect(result.after).toMatchObject({
      total: 7,
      at: { place: 4, previousId: ids[2], nextId: ids[6] },
    })
    // no longer in it: the run goes on from its beginning
    expect(result.gone).toMatchObject({ total: 8, at: null, firstId: ids[0] })
  })

  it('tells each claim by the sort of round it is here in, and narrows to one', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-sorts')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* runSql(
            sql`update assessment_items set max_entries = 30 where tenant_id = ${f.t} and id = ${g.item.id}`,
          )
          const made: string[] = []
          for (let index = 0; index < 4; index += 1)
            made.push(
              (yield* submitted(f, g, index === 3 ? g.p2 : g.p1, index === 3 ? f.s2 : f.s1))
                .instanceId,
            )
          // the marks are the round's own columns: set, without walking there
          yield* runSql(
            sql`update review_instances set round_no = 2 where tenant_id = ${f.t} and id = ${made[1]!}`,
          )
          yield* runSql(sql`
            insert into review_supplement_requests
              (tenant_id, review_instance_id, request_no, requested_by, instructions, requirements, status, answered_at)
            values (${f.t}, ${made[2]!}, 1, ${f.reviewer}, 'more', '[]', 'answered', now())`)
          const of = (request: { filter?: string; unitId?: string; search?: string }) =>
            assessment.listReviewQueue(f.t, g.batch.id, request, f.principal(f.reviewer))
          return {
            made,
            all: yield* of({}),
            again: yield* of({ filter: JSON.stringify({ round: ['again', 'added'] }) }),
            // of the other narrowings as well as the sort of round
            theirs: yield* of({
              filter: JSON.stringify({ round: ['first'] }),
              unitId: f.classA,
              search: 'Li Si',
            }),
          }
        }),
      ),
    )
    expect(result.all.items.map((item) => item.sort)).toEqual(['first', 'again', 'added', 'first'])
    expect(result.again.items.map((item) => item.instanceId)).toEqual(result.made.slice(1, 3))
    // what else might be chosen is counted as if none of them were
    const rounds = (page: typeof result.all) =>
      page.facts.find((one) => one.column === 'round')!.values.map(({ key, many }) => [key, many])
    expect(rounds(result.again)).toEqual([
      ['first', 2],
      ['added', 1],
      ['again', 1],
    ])
    expect(result.theirs.items.map((item) => item.instanceId)).toEqual([result.made[3]])
  })

  it('says how much waits on each question, and keeps the ones judged here before', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-desk')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          const { groups } = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const other = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: 'Another question',
              scoreGroupId: groups[0]!.id,
              maxEntries: 3,
              config: g.item.currentRevision!,
            },
            admin,
          )
          yield* assessment.setItemStatus(f.t, other.id, { status: 'active' }, admin)
          const judged = yield* submitted(f, g, g.p1, f.s1)
          yield* submitted(f, { item: other }, g.p1, f.s1)
          yield* submitted(f, { item: other }, g.p2, f.s2)
          const before = yield* assessment.getReviewDesk(f.t, g.batch.id, reviewer)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            judged.instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const after = yield* assessment.getReviewDesk(f.t, g.batch.id, reviewer)
          const shut = yield* Effect.gen(function* () {
            const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
            yield* assessment.advancePhase(
              f.t,
              g.batch.id,
              { to: plan[1]!.id, force: true, reason: 'nothing is judged from here on' },
              admin,
            )
            return {
              desk: yield* assessment.getReviewDesk(f.t, g.batch.id, reviewer),
              queue: yield* assessment.listReviewQueue(f.t, g.batch.id, {}, reviewer),
            }
          })
          return { before, after, shut, item: g.item.id, other: other.id }
        }),
      ),
    )
    const onEach = ({ items }: typeof result.before) =>
      Object.fromEntries(items.map(({ itemId, waiting }) => [itemId, waiting]))
    expect(result.before).toMatchObject({ judging: true, waiting: 3, asked: 0, judgedToday: 0 })
    expect(onEach(result.before)).toEqual({ [result.item]: 1, [result.other]: 2 })
    expect(result.after).toMatchObject({ waiting: 2, judgedToday: 1 })
    expect(onEach(result.after)).toEqual({ [result.item]: 0, [result.other]: 2 })
    // while the phase keeps judging shut nothing waits, whatever is out
    expect(result.shut.desk).toMatchObject({ judging: false, waiting: 0 })
    expect(result.shut.queue).toMatchObject({ total: 0, items: [], facts: [] })
  })

  it('has nothing to say to whoever the round is not there for, nor to a filter that is none', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-strangers')
          const other = yield* seed('rv-strangers-2')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* submitted(f, g, g.p1, f.s1)
          const stranger = other.principal(other.reviewer)
          const filter = (text: string) =>
            Effect.exit(
              assessment.listReviewQueue(
                f.t,
                g.batch.id,
                { filter: text },
                f.principal(f.reviewer),
              ),
            )
          return {
            desk: yield* Effect.exit(assessment.getReviewDesk(other.t, g.batch.id, stranger)),
            queue: yield* Effect.exit(
              assessment.listReviewQueue(other.t, g.batch.id, {}, stranger),
            ),
            // in the round, and judging nothing in it
            participant: yield* assessment.listReviewQueue(f.t, g.batch.id, {}, f.principal(f.s2)),
            broken: yield* Effect.forEach(
              ['{', '[]', '"x"', '{"round":"first"}', '{"waited":{"from":"now"}}'],
              filter,
            ),
            unknown: yield* assessment.listReviewQueue(
              f.t,
              g.batch.id,
              { filter: '{"field:long-gone":["x"]}', sort: '-nothing' },
              f.principal(f.reviewer),
            ),
          }
        }),
      ),
    )
    expect(refusalOf(result.desk)?._tag).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(refusalOf(result.queue)?._tag).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(result.participant).toMatchObject({ total: 0, items: [], units: [], firstId: null })
    expect(result.broken.map((exit) => refusalOf(exit)?._tag)).toEqual(
      Array.from({ length: 5 }, () => 'BAD_REQUEST'),
    )
    // a column that is gone narrows nothing, and puts nothing in order
    expect(result.unknown.total).toBe(1)
  })
})
