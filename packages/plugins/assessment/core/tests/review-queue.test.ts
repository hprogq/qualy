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
            Effect.map(assessment.listReviewInbox(f.t, {}, f.principal(who)), (page) => page.items)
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
      batchName: 'Round',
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
              assessment.listReviewInbox(f.t, {}, f.principal(inspector)),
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

          const s2Queue = yield* assessment.listReviewInbox(f.t, {}, f.principal(f.s2))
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

  it('pages the queue oldest first and clamps out-of-range pages', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-pages')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const first = yield* submitted(f, g, g.p1, f.s1)
          const second = yield* submitted(f, g, g.p2, f.s2)
          const reviewer = f.principal(f.reviewer)
          const page1 = yield* assessment.listReviewInbox(f.t, { limit: '1' }, reviewer)
          const page2 = yield* assessment.listReviewInbox(f.t, { limit: '1', page: '2' }, reviewer)
          const tampered = yield* assessment.listReviewInbox(
            f.t,
            { limit: '1', page: '99' },
            reviewer,
          )
          return { first, second, page1, page2, tampered }
        }),
      ),
    )

    expect(result.page1.items.map((item) => item.instanceId)).toEqual([result.first.instanceId])
    expect(result.page1.total).toBe(2)
    expect(result.page1.page).toBe(1)
    expect(result.page2.items.map((item) => item.instanceId)).toEqual([result.second.instanceId])
    expect(result.page2.page).toBe(2)
    expect(result.tampered.page).toBe(2)
    expect(result.tampered.items).toEqual(result.page2.items)
  })

  it('recommends the largest group even when it falls beyond the first group page', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-largest-group')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* submitted(f, g, g.p1, f.s1)
          const admin = f.principal(f.admin)
          const groups = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          let largestId = ''
          let firstInstanceId = ''
          for (let index = 1; index <= 20; index += 1) {
            const item = yield* assessment.createItem(
              f.t,
              g.batch.id,
              {
                itemType: 'evidence',
                title: `Question ${index}`,
                scoreGroupId: groups.groups[0]!.id,
                maxEntries: 3,
                config: g.item.currentRevision!,
              },
              admin,
            )
            yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
            const first = yield* submitted(f, { item }, g.p1, f.s1)
            if (index === 20) {
              largestId = item.id
              firstInstanceId = first.instanceId
              yield* submitted(f, { item }, g.p1, f.s1)
              yield* submitted(f, { item }, g.p1, f.s1)
            }
          }
          const reviewer = f.principal(f.reviewer)
          const firstPage = yield* assessment.listReviewInbox(
            f.t,
            {
              batchId: g.batch.id,
              view: 'item',
              limit: '1',
            },
            reviewer,
          )
          const largest = yield* assessment.listReviewInbox(
            f.t,
            {
              batchId: g.batch.id,
              view: 'item',
              groupOrder: 'largest',
              limit: '1',
            },
            reviewer,
          )
          // found by its title from any page of them, which narrows the
          // groups and says nothing else of what the queue holds
          const found = yield* assessment.listReviewInbox(
            f.t,
            {
              batchId: g.batch.id,
              view: 'item',
              layout: 'overview',
              groupSearch: ' question 20 ',
              limit: '1',
            },
            reviewer,
          )
          const byNumber = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, view: 'person', groupSearch: 'zhang', limit: '1' },
            reviewer,
          )
          const nobody = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, view: 'person', groupSearch: '100%', limit: '1' },
            reviewer,
          )
          return { firstPage, largest, largestId, firstInstanceId, found, byNumber, nobody }
        }),
      ),
    )
    expect(result.found.groups.map(({ key, count }) => ({ key, count }))).toEqual([
      { key: result.largestId, count: 3 },
    ])
    expect(result.found).toMatchObject({ groupTotal: 1, filteredTotal: 23, queueTotal: 23 })
    expect(result.byNumber.groups).toHaveLength(1)
    expect(result.nobody).toMatchObject({ groups: [], groupTotal: 0, filteredTotal: 23 })
    expect(result.firstPage.groupTotal).toBe(21)
    expect(result.firstPage.groups).toHaveLength(20)
    expect(result.firstPage.groups.some((group) => group.key === result.largestId)).toBe(false)
    expect(result.largest.groups[0]).toMatchObject({
      key: result.largestId,
      count: 3,
      firstInstanceId: result.firstInstanceId,
    })
    expect(result.largest.items).toHaveLength(1)
  })

  it('counts groups in SQL and locates neighbors across page boundaries without returning the whole queue', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-numbered-groups')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* runSql(
            sql`update assessment_items set max_entries = 30 where tenant_id = ${f.t} and id = ${g.item.id}`,
          )
          const created: { entryId: string; instanceId: string }[] = []
          for (let index = 0; index < 23; index += 1)
            created.push(yield* submitted(f, g, g.p1, f.s1))
          const other = yield* submitted(f, g, g.p2, f.s2)
          const reviewer = f.principal(f.reviewer)
          const second = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, page: '2', limit: '7' },
            reviewer,
          )
          const people = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, view: 'person', person: g.p2, limit: '7' },
            reviewer,
          )
          const focused = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, focus: created[7]!.instanceId, limit: '7' },
            reviewer,
          )
          const narrowed = yield* assessment.listReviewInbox(
            f.t,
            {
              batchId: g.batch.id,
              person: g.p1,
              page: '9',
              limit: '7',
              exclude: [created[22]!.instanceId],
            },
            reviewer,
          )
          const small = yield* assessment.listReviewInbox(
            f.t,
            {
              batchId: g.batch.id,
              view: 'person',
              person: g.p2,
              exclude: created.slice(1).map((row) => row.instanceId),
            },
            reviewer,
          )
          const unrelated = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, view: 'person', limit: '7' },
            f.principal(f.s3),
          )
          return {
            created,
            other,
            second,
            people,
            focused,
            narrowed,
            small,
            unrelated,
            p1: g.p1,
            p2: g.p2,
          }
        }),
      ),
    )
    expect(result.second).toMatchObject({ total: 24, page: 2, pageSize: 7, queueTotal: 24 })
    expect(result.second.items.map((item) => item.instanceId)).toEqual(
      result.created.slice(7, 14).map((item) => item.instanceId),
    )
    expect(result.people).toMatchObject({ total: 1, queueTotal: 24, groupTotal: 2 })
    expect(result.people.groups.map(({ key, count }) => ({ key, count }))).toEqual(
      expect.arrayContaining([
        { key: result.p1, count: 23 },
        { key: result.p2, count: 1 },
      ]),
    )
    expect(result.people.items.map((item) => item.instanceId)).toEqual([result.other.instanceId])
    expect(result.focused).toMatchObject({
      page: 2,
      previousId: result.created[6]!.instanceId,
      nextId: result.created[8]!.instanceId,
    })
    expect(result.narrowed).toMatchObject({ total: 22, page: 4 })
    expect(result.narrowed.items.map((item) => item.instanceId)).toEqual([
      result.created[21]!.instanceId,
    ])
    expect(result.small).toMatchObject({ total: 1, filteredTotal: 2, selected: result.p2 })
    expect(result.small.items.map((item) => item.instanceId)).toEqual([result.other.instanceId])
    expect(result.unrelated).toMatchObject({
      total: 0,
      queueTotal: 0,
      groupTotal: 0,
      items: [],
      groups: [],
      itemOptions: [],
      unitOptions: [],
    })
  })

  it('keeps a filtered group and its workbench run on the same rows', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-filtered-run')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const first = yield* submitted(f, g, g.p1, f.s1)
          const second = yield* submitted(f, g, g.p2, f.s2)
          // Fixture the visible resubmitted mark without changing who may review.
          yield* runSql(
            sql`update review_instances set round_no = 2 where tenant_id = ${f.t} and id = ${second.instanceId}`,
          )
          const filters = {
            batchId: g.batch.id,
            unitId: f.classA,
            search: 'Li Si',
            mark: 'resubmitted' as const,
          }
          const reviewer = f.principal(f.reviewer)
          const overview = yield* assessment.listReviewInbox(
            f.t,
            { ...filters, view: 'item', layout: 'overview' },
            reviewer,
          )
          const run = yield* assessment.listReviewInbox(
            f.t,
            { ...filters, itemId: g.item.id, focus: second.instanceId },
            reviewer,
          )
          return { first, second, overview, run }
        }),
      ),
    )
    expect(result.overview.queueTotal).toBe(2)
    expect(result.overview.filteredTotal).toBe(1)
    expect(result.overview.filteredFirstId).toBe(result.second.instanceId)
    expect(result.overview.groups[0]).toMatchObject({
      count: 1,
      firstInstanceId: result.second.instanceId,
    })
    expect(result.run.items.map((item) => item.instanceId)).toEqual([result.second.instanceId])
    expect(result.run.previousId).toBeNull()
    expect(result.run.nextId).toBeNull()
  })

  it('reads a grouped queue as an overview of each group\u2019s oldest filings', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-overview')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* runSql(
            sql`update assessment_items set max_entries = 30 where tenant_id = ${f.t} and id = ${g.item.id}`,
          )
          const many: { instanceId: string }[] = []
          for (let index = 0; index < 5; index += 1) many.push(yield* submitted(f, g, g.p1, f.s1))
          const other = yield* submitted(f, g, g.p2, f.s2)
          const reviewer = f.principal(f.reviewer)
          const overview = yield* assessment.listReviewInbox(
            f.t,
            { batchId: g.batch.id, view: 'person', layout: 'overview', limit: '10' },
            reviewer,
          )
          const named = yield* assessment.listReviewInbox(
            f.t,
            {
              batchId: g.batch.id,
              view: 'person',
              layout: 'overview',
              person: g.p1,
              limit: '10',
            },
            reviewer,
          )
          return { many, other, overview, named, p1: g.p1 }
        }),
      ),
    )
    // nothing named: no group is open, and every group brings its oldest three
    expect(result.overview).toMatchObject({ selected: null, filteredTotal: 6, groupTotal: 2 })
    expect(result.overview.items.map((item) => item.instanceId).sort()).toEqual(
      [...result.many.slice(0, 3), result.other].map((item) => item.instanceId).sort(),
    )
    // a group named is read whole, as without the overview
    expect(result.named.selected).toBe(result.p1)
    expect(result.named.items.map((item) => item.instanceId)).toEqual(
      result.many.map((item) => item.instanceId),
    )
  })

  it('groups review filings on the batch calendar without changing cross-batch dates', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-calendar')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* runSql(
            sql`update assessment_batches set timezone = ${'America/New_York'} where tenant_id = ${f.t} and id = ${g.batch.id}`,
          )
          yield* runSql(
            sql`update assessment_items set max_entries = 30 where tenant_id = ${f.t} and id = ${g.item.id}`,
          )
          const ids: string[] = []
          for (const time of ['04:50', '04:52', '05:10', '05:20', '05:30']) {
            const { instanceId } = yield* submitted(f, g, g.p1, f.s1)
            ids.push(instanceId)
            yield* runSql(
              sql`update review_instances set created_at = ${`2026-03-04T${time}:00Z`}::timestamptz
                where tenant_id = ${f.t} and id = ${instanceId}`,
            )
          }
          const reviewer = f.principal(f.reviewer)
          const calendar = { view: 'time', layout: 'overview', limit: '10' } as const
          const local = yield* assessment.listReviewInbox(
            f.t,
            { ...calendar, batchId: g.batch.id },
            reviewer,
          )
          const day = yield* assessment.listReviewInbox(
            f.t,
            { ...calendar, batchId: g.batch.id, day: '2026-03-03' },
            reviewer,
          )
          const acrossBatches = yield* assessment.listReviewInbox(f.t, calendar, reviewer)
          return { ids, local, day, acrossBatches }
        }),
      ),
    )
    expect(result.local.groups.map(({ key, count }) => [key, count])).toEqual([
      ['2026-03-04', 3],
      ['2026-03-03', 2],
    ])
    expect(result.day.selected).toBe('2026-03-03')
    expect(result.day.items.map(({ instanceId }) => instanceId)).toEqual(result.ids.slice(0, 2))
    expect(result.acrossBatches.groups.map(({ key, count }) => [key, count])).toEqual([
      ['2026-03-04', 5],
    ])
  })
})
