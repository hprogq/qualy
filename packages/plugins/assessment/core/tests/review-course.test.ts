import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { ResolvedPolicy, ResolvedStage, ReviewRoute } from '../src/review/chain.ts'
import { ENOUGH, forecastOf, medianOf, remainingOf } from '../src/review/pace.ts'
import { type WalkedRound, walkOf } from '../src/review/walk.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  ok,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  type Seeded,
  seed,
  THREE_DAYS,
} from './support/round.ts'

// How far a claim's review has got and how long it may still take: the steps
// told from a round's own events, the time told from how long the same steps
// took over other claims of the batch.

const stage = (route: ReviewRoute, index: number, over: Partial<ResolvedStage> = {}) =>
  ({
    id: `${route[0]}${index}`,
    label: `${route} ${index}`,
    route,
    index,
    selector: { kind: 'roleAt', nodeTypeId: 'x', roleIds: [] },
    quorum: { type: 'any' },
    roleIds: [],
    nodeId: `node-${index}`,
    skipped: null,
    ...over,
  }) as unknown as ResolvedStage

const POLICY: ResolvedPolicy = {
  normal: [stage('normal', 0), stage('normal', 1), stage('normal', 2)],
  escalation: [stage('escalation', 0), stage('escalation', 1)],
}

const round = (over: Partial<WalkedRound> = {}): WalkedRound => ({
  policy: POLICY,
  route: 'normal',
  stageId: 'n0',
  state: 'active',
  outcome: null,
  origin: 'initial',
  startedAt: 100,
  events: [{ kind: 'submitted', route: 'normal', stageId: 'n0', at: 100 }],
  ...over,
})

const said = (kind: string, stageId: string, at: number) => ({
  kind,
  route: stageId.startsWith('n') ? ('normal' as const) : ('escalation' as const),
  stageId,
  at,
})

const drawn = (one: WalkedRound) =>
  walkOf(one)
    .steps.map((step) => `${step.stage.id}:${step.state}`)
    .join(' ')

describe('the steps of a round', () => {
  it('stand before, at and after where it is', () => {
    expect(drawn(round())).toBe('n0:current n1:ahead n2:ahead')
    const second = round({
      stageId: 'n1',
      events: [said('submitted', 'n0', 100), said('approved', 'n0', 300)],
    })
    expect(drawn(second)).toBe('n0:done n1:current n2:ahead')
    // the second step has been the one to act since the first was done with it
    expect(walkOf(second)).toMatchObject({ waitingSince: 300, steps: [{ at: 300 }, {}, {}] })
  })

  it('leave the ordinary route behind once it is escalated', () => {
    const up = round({
      route: 'escalation',
      stageId: 'e0',
      events: [
        said('submitted', 'n0', 100),
        said('approved', 'n0', 200),
        said('escalated', 'n1', 300),
      ],
    })
    expect(drawn(up)).toBe('n0:done n1:done e0:current e1:ahead')
  })

  it('leave out a level the participant sits under none of', () => {
    const policy = {
      ...POLICY,
      normal: [
        stage('normal', 0),
        stage('normal', 1, { skipped: 'no-such-level' }),
        stage('normal', 2),
      ],
    }
    expect(drawn(round({ policy }))).toBe('n0:current n2:ahead')
    // a vacancy is a step of theirs all the same: somebody will be appointed
    const vacant = {
      ...POLICY,
      normal: [stage('normal', 0), stage('normal', 1, { skipped: 'no-holder', nodeId: null })],
    }
    expect(drawn(round({ policy: vacant }))).toBe('n0:current n1:ahead')
  })

  it('end where the round was decided, and show what a refusal kept it from', () => {
    const over = { state: 'completed' as const }
    expect(
      drawn(
        round({
          ...over,
          outcome: 'approved',
          stageId: 'n2',
          events: [said('approved', 'n0', 1), said('approved', 'n1', 2), said('approved', 'n2', 3)],
        }),
      ),
    ).toBe('n0:done n1:done n2:done')
    const refused = round({
      ...over,
      outcome: 'rejected',
      events: [said('submitted', 'n0', 1), said('rejected', 'n0', 2)],
    })
    expect(drawn(refused)).toBe('n0:done n1:ahead n2:ahead')
    expect(walkOf(refused).waitingSince).toBeNull()
  })

  it('stop where a round was taken back or overtaken, with nobody left to act', () => {
    const stopped = round({
      state: 'completed',
      outcome: 'superseded',
      stageId: 'n1',
      events: [
        said('approved', 'n0', 2),
        { kind: 'returned-for-revision', route: null, stageId: null, at: 5 },
      ],
    })
    expect(drawn(stopped)).toBe('n0:done n1:current n2:ahead')
    expect(walkOf(stopped).waitingSince).toBeNull()
  })

  it('count what a round moved onto a newer route had behind it already', () => {
    const moved = round({ origin: 'reroute', stageId: 'n1', events: [] })
    expect(drawn(moved)).toBe('n0:done n1:current n2:ahead')
    // nobody knows from this round when that was
    expect(walkOf(moved)).toMatchObject({ waitingSince: 100, steps: [{ at: null }, {}, {}] })
  })

  it('wait on the reviewers again from the answer, and on nobody while one is awaited', () => {
    const asked = [said('submitted', 'n0', 100), said('supplement-requested', 'n0', 200)]
    expect(walkOf(round({ state: 'awaiting_supplement', events: asked })).waitingSince).toBeNull()
    expect(
      walkOf(round({ events: [...asked, said('supplement-submitted', 'n0', 900)] })).waitingSince,
    ).toBe(900)
  })

  it('take several words of one step for one step', () => {
    const sitting = round({
      route: 'escalation',
      stageId: 'e1',
      events: [said('opinion-approved', 'e0', 5), said('opinion-approved', 'e0', 9)],
    })
    expect(drawn(sitting)).toBe('e0:done e1:current')
    expect(walkOf(sitting).steps[0]!.at).toBe(9)
  })
})

describe('how long a step is likely to take', () => {
  const upTo = (count: number) => Array.from({ length: count }, (_, index) => index + 1)

  it('says nothing over too few claims', () => {
    expect(medianOf(upTo(ENOUGH - 1))).toBeNull()
    expect(medianOf(upTo(ENOUGH))).toBe(5.5)
    expect(medianOf(upTo(11))).toBe(6)
  })

  it('counts on from what was waited already, among the claims that waited as long', () => {
    // of 1 to 30, those of 11 and more: half were done by 20.5
    expect(remainingOf(upTo(30), 11)).toBe(9.5)
    // only nine waited longer than 21: too few to go by
    expect(remainingOf(upTo(30), 22)).toBeNull()
  })

  it('adds the steps ahead, and gives up where one of them is unknown', () => {
    const here = { waited: 0, durations: upTo(10) }
    expect(forecastOf({ here, ahead: [upTo(11)] })).toBe(11.5)
    expect(forecastOf({ here, ahead: [] })).toBe(5.5)
    expect(forecastOf({ here, ahead: [upTo(11), upTo(3)] })).toBeNull()
  })
})

const HOUR = 60 * 60 * 1000

describe.runIf(postgresAvailable)('the course of one’s own claims', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-course')
    // the pace of a step is made by moving when things were said
    await rewritableHistory(db)
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  const steps = (f: Seeded) => {
    const at = (id: string, label: string | null) => ({
      id,
      ...(label === null ? {} : { label }),
      selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
      quorum: { type: 'any' },
    })
    return [at('first', '班级审核'), at('second', null)]
  }

  /** other claims of this question, each done with by the first step so many hours after it was sent */
  const others = (batchId: string, itemId: string, entryId: string, hours: readonly number[]) =>
    runSql(sql`
      with claims as (
        insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
        select e.tenant_id, e.batch_id, e.item_id, e.participant_id, 'self', 'voided'
          from entries e, unnest(${[...hours]}::int[]) hours
         where e.id = ${entryId}
        returning id
      ), revisions as (
        insert into entry_revisions
          (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload, actor_id,
           subject_id, source)
        select r.tenant_id, c.id, r.item_id, r.item_revision_id, 1, r.payload, r.actor_id,
               r.subject_id, r.source
          from claims c, entry_revisions r where r.entry_id = ${entryId}
        returning id, entry_id
      ), rounds as (
        insert into review_instances
          (tenant_id, entry_id, revision_id, round_no, policy_revision_id,
           recognition_revision_id, effective_policy, origin, initiator, current_route,
           current_stage_id, current_role_ids, current_node_id, current_node_path, state,
           outcome, completed_at)
        select i.tenant_id, r.entry_id, r.id, 1, i.policy_revision_id, i.recognition_revision_id,
               i.effective_policy, i.origin, i.initiator, i.current_route, i.current_stage_id,
               i.current_role_ids, i.current_node_id, i.current_node_path, 'completed',
               'cancelled', now()
          from revisions r, review_instances i
         where i.entry_id = ${entryId} and i.round_no = 1
        returning id, tenant_id
      ), placed as (
        select id, tenant_id, row_number() over (order by id) as place from rounds
      )
      insert into review_events (tenant_id, review_instance_id, kind, route, stage_id, created_at)
      select p.tenant_id, p.id, said.kind, 'normal', 'first',
             now() - interval '10 days' + said.after * interval '1 hour'
        from placed p
        join (select hours, row_number() over (order by hours) as place
                from unnest(${[...hours]}::int[]) hours) h on h.place = p.place,
             lateral (values ('submitted', 0), ('approved', h.hours)) as said(kind, after)
       where ${batchId} <> '' and ${itemId} <> ''`)

  it('tells the step, since when, and a date once enough claims have gone before', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('course')
          const assessment = yield* Assessment
          const student = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN, stages: steps(f) })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const mine = Effect.map(
            assessment.listMyCourses(f.t, g.batch.id, student),
            (courses) => courses[0]!,
          )
          const alone = yield* mine
          // the first step is known well, the second not at all
          yield* others(
            g.batch.id,
            g.item.id,
            entryId,
            Array.from({ length: 12 }, () => 6),
          )
          const halfKnown = yield* mine
          const first = yield* assessment.getEntryHistory(f.t, entryId, student)
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              instructions: '请补充',
              requirements: [{ label: '说明', kind: 'text', required: true }],
              within: THREE_DAYS,
            },
            reviewer,
          )
          const asked = yield* mine
          const { supplements } = yield* assessment.getReviewInstance(f.t, instanceId, student)
          yield* assessment.answerSupplement(
            f.t,
            supplements[0]!.id,
            { payload: { f1: '已补充' } },
            student,
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const onward = yield* mine
          // somebody else on the same roster reads their own, which are none
          const neighbour = yield* assessment.listMyCourses(f.t, g.batch.id, f.principal(f.s2))
          return { alone, halfKnown, first, asked, onward, neighbour, entryId }
        }),
      ),
    )
    expect(result.alone).toMatchObject({
      entryId: result.entryId,
      roundNo: 1,
      done: 0,
      total: 2,
      step: { label: '班级审核', nodeName: null, roleNames: [] },
      expectedAt: null,
    })
    expect(Date.now() - result.alone.waitingSince!).toBeLessThan(60_000)
    // one step ahead nobody has ever been through: no date is made up
    expect(result.halfKnown.expectedAt).toBeNull()
    // a step without a name of its own is called by who holds it, and where
    expect(result.first.rounds[0]!.steps).toMatchObject([
      { stageId: 'first', state: 'current', label: '班级审核' },
      { stageId: 'second', state: 'ahead', label: null, roleNames: [expect.any(String)] },
    ])
    expect(result.first.rounds[0]!.events[0]).toMatchObject({ route: 'normal', stageId: 'first' })
    // while it waits on its owner nobody else is holding it up
    expect(result.asked).toMatchObject({ waitingSince: null, step: { label: '班级审核' } })
    expect(result.onward).toMatchObject({ done: 1, total: 2, step: { label: null } })
    expect(result.neighbour).toEqual([])
  }, 120_000)

  it('dates the last step from the pace it has had', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('course-date')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: steps(f).slice(0, 1),
          })
          const { entryId } = yield* submitted(f, g, g.p1, f.s1)
          yield* others(
            g.batch.id,
            g.item.id,
            entryId,
            Array.from({ length: 11 }, (_, index) => 2 + index),
          )
          const [course] = yield* assessment.listMyCourses(f.t, g.batch.id, f.principal(f.s1))
          return course!
        }),
      ),
    )
    // 2 to 12 hours, just sent: seven hours from now, give or take the test's own time
    const ahead = result.expectedAt! - Date.now()
    expect(ahead).toBeGreaterThan(7 * HOUR - 60_000)
    expect(ahead).toBeLessThanOrEqual(7 * HOUR)
  }, 120_000)
})
