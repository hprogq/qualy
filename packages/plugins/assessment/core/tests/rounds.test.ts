import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import type { AdminAlerts } from '../src/client/batch/admin-alert-reads.ts'
import { tasksOf } from '../src/client/desk/tasks.ts'
import { Assessment } from '../src/server/index.ts'
import type { FrontRounds, RoundAtHand } from '../src/standing/rounds.ts'
import {
  decideReviewAtCurrentStage,
  GATED,
  ok,
  one,
  phase,
  refusalOf,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  seed,
  type Seeded,
  THREE_DAYS,
} from './support/round.ts'
import { speaks } from './support/speaks.ts'

// Every round somebody is in, works on or runs, as the page of them all is
// told of them: where each stands, how much waits in it for whoever asks, and
// which of them to go into first.
//
// How much waits is said in two places at once - here, and on the front page
// of the round and beside it in the rail, which draw a line for each - so the
// two are held to each other rather than to numbers alone.

speaks('zh-CN')

const JUDGED = [...GATED, 'assessment.review.process']
const HOUR = 3_600_000

type Service = typeof Assessment.Service

/** how many lines the front page of a round draws for somebody, made as the page makes them */
const linesOnTheFrontPage = (
  assessment: Service,
  f: Seeded,
  batchId: string,
  as: Principal,
  manages: boolean,
) =>
  Effect.gen(function* () {
    const desk = yield* assessment.getMyOverview(f.t, batchId, as)
    const stages = yield* assessment.timeline(f.t, batchId, as.userId)
    let alerts: AdminAlerts | null = null
    if (manages) {
      const review = yield* assessment.reviewAlerts(f.t, batchId, as)
      const beside = yield* assessment.countBesideRoster(f.t, batchId, {}, as)
      const access = yield* assessment.countAccess(f.t, batchId, as)
      alerts = {
        gaps: review.groups,
        blocked: review.blocked,
        unreachable: {
          cannotSubmit: review.unreachable.cannotSubmit,
          cannotAppeal: review.unreachable.cannotAppeal,
          submitItems: [],
          appealItems: [],
        },
        moved: beside.moved ?? 0,
        accessPending: access.pending,
        pending: false,
        failed: false,
        retry: () => undefined,
        retrying: false,
      }
    }
    return tasksOf({
      desk: {
        ...desk,
        reviewer:
          desk.reviewer === null
            ? null
            : {
                ...desk.reviewer,
                steps: desk.reviewer.steps.map((step) => ({
                  ...step,
                  waitingSince: new Date(step.waitingSince).toISOString(),
                })),
              },
      },
      alerts,
      stages: stages.map((stage) => ({
        ...stage,
        entry: {
          kind: stage.entry.kind,
          at: stage.entry.kind === 'pending' ? null : new Date(stage.entry.at).toISOString(),
        },
      })),
      now: Date.now(),
      listed: (items) => items.join('、'),
    }).length
  })

/** the round itself among those the page is told of */
const the = (front: FrontRounds, batchId: string): RoundAtHand =>
  [...front.running.items, ...front.drafts.items, ...front.ended.items].find(
    ({ id }) => id === batchId,
  )!

/** another round of the same tenant, with stages of nothing but a name and a beginning */
const another = (
  f: Seeded,
  from: string,
  round: {
    readonly name: string
    readonly status?: 'draft' | 'active' | 'archived'
    /** when each stage begins, in hours from now; null for one nobody has set */
    readonly stages?: readonly (number | null)[]
    readonly ended?: number
    readonly people?: readonly string[]
  },
) =>
  Effect.gen(function* () {
    const { id } = one<{ id: string }>(
      yield* runSql(sql`
        insert into assessment_batches (
          id, tenant_id, name, description_md, material_range, timezone, status,
          config_revision, score_groups_version, review_reasons, created_at, updated_at
        )
        select uuidv7(), tenant_id, ${round.name}, description_md, material_range, timezone,
               ${round.status ?? 'active'}, config_revision, score_groups_version,
               review_reasons, now(), now()
          from assessment_batches where tenant_id = ${f.t} and id = ${from}
        returning id`),
    )
    for (const [ordinal, hours] of (round.stages ?? []).entries()) {
      const begins = hours === null ? null : new Date(Date.now() + hours * HOUR)
      yield* runSql(sql`
        insert into batch_phases (
          id, tenant_id, batch_id, ordinal, phase_key, display_name, description, entry_note,
          planned_entry_at, actual_entry_at, permission_profile, created_at, updated_at
        ) values (
          uuidv7(), ${f.t}, ${id}, ${ordinal}, ${`s${String(ordinal)}`},
          ${`Stage ${String(ordinal + 1)}`}, '', '', ${begins},
          ${hours !== null && hours <= 0 ? begins : null}, '[]'::jsonb, now(), now()
        )`)
    }
    if (round.ended !== undefined) {
      yield* runSql(sql`
        insert into batch_lifecycle_events (id, tenant_id, batch_id, kind, occurred_at, created_at)
        values (uuidv7(), ${f.t}, ${id}, 'archived', ${new Date(Date.now() + round.ended * HOUR)}, now())`)
    }
    for (const userId of round.people ?? []) {
      yield* runSql(sql`
        insert into batch_participants (
          id, tenant_id, batch_id, user_id, user_type_id, assessment_anchor_node_id, anchor_path,
          anchor_lineage, status, included_at, created_at, updated_at
        )
        select uuidv7(), tenant_id, ${id}, user_id, user_type_id, assessment_anchor_node_id,
               anchor_path, anchor_lineage, 'active', now(), now(), now()
          from batch_participants where batch_id = ${from} and user_id = ${userId}`)
    }
    return id
  })

describe.runIf(postgresAvailable)('the page of rounds', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-rounds')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('counts for whoever takes part exactly what the round’s front page lists for them', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-own')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: JUDGED })
          const [s1, s2] = [f.principal(f.s1), f.principal(f.s2)]
          const judge = f.principal(f.reviewer)
          const admin = f.principal(f.admin)
          const read = (as: Principal) =>
            Effect.gen(function* () {
              const { tasks, unread } = the(
                yield* assessment.frontRounds(f.t, undefined, as),
                g.batch.id,
              )
              return {
                tasks,
                unread,
                lines: yield* linesOnTheFrontPage(assessment, f, g.batch.id, as, false),
              }
            })
          const nothing = yield* read(s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const drafted = yield* read(s1)
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const handedIn = yield* read(s1)
          // asked for more: theirs to answer, whatever its status says
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            {
              instructions: '请补充活动说明',
              requirements: [{ label: '说明', kind: 'text', required: true }],
            },
            judge,
          )
          const asked = yield* read(s1)
          const view = yield* assessment.getReviewInstance(f.t, sent.currentReviewInstanceId!, s1)
          yield* assessment.answerSupplement(
            f.t,
            view.supplements.find((each) => each.status === 'open')!.id,
            { payload: { f1: '已补充活动说明' } },
            s1,
          )
          const answered = yield* read(s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'approve' },
            judge,
          )
          // a result to read, and nothing to do
          const settled = yield* read(s1)
          yield* assessment.markMyEntryRead(f.t, g.batch.id, entry.id, s1)
          const opened = yield* read(s1)

          // sent back with time to put it right, and then being put right
          const other = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            s2,
          )
          yield* assessment.setEntryStatus(f.t, other.id, 'in_review', s2)
          yield* assessment.interveneOnEntry(
            f.t,
            other.id,
            { kind: 'return-for-revision', reason: '证书等级与填写不符', within: THREE_DAYS },
            admin,
          )
          const returned = yield* read(s2)
          yield* assessment.appendEntryRevision(f.t, other.id, { payload: {} }, s2)
          const revising = yield* read(s2)

          return {
            nothing,
            drafted,
            handedIn,
            asked,
            answered,
            settled,
            opened,
            returned,
            revising,
          }
        }),
      ),
    )
    expect(result.nothing).toEqual({ tasks: 0, unread: 0, lines: 0 })
    expect(result.drafted).toEqual({ tasks: 1, unread: 0, lines: 1 })
    expect(result.handedIn).toEqual({ tasks: 0, unread: 0, lines: 0 })
    expect(result.asked).toEqual({ tasks: 1, unread: 0, lines: 1 })
    expect(result.answered).toEqual({ tasks: 0, unread: 0, lines: 0 })
    expect(result.settled).toEqual({ tasks: 0, unread: 1, lines: 0 })
    expect(result.opened).toEqual({ tasks: 0, unread: 0, lines: 0 })
    expect(result.returned).toEqual({ tasks: 1, unread: 0, lines: 1 })
    expect(result.revising).toEqual({ tasks: 1, unread: 0, lines: 1 })
  }, 120_000)

  // An appeal leaves the claim approved while its round of review runs, and an
  // ask on that round is the author's to answer all the same.
  it('counts an ask on an appeal as waiting on whoever filed it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-appeal')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...JUDGED, 'assessment.entry.appeal'],
            escalation: [
              {
                id: 'esc',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const judge = f.principal(f.reviewer)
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
            { decision: 'approve' },
            judge,
          )
          const appealed = yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '认定等级有误' },
            s1,
          )
          const appealing = the(yield* assessment.frontRounds(f.t, undefined, s1), g.batch.id).tasks
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            appealed.id,
            {
              instructions: '请补充获奖证书',
              requirements: [{ label: '证书', kind: 'file', required: true }],
            },
            judge,
          )
          return {
            appealing,
            asked: the(yield* assessment.frontRounds(f.t, undefined, s1), g.batch.id).tasks,
            lines: yield* linesOnTheFrontPage(assessment, f, g.batch.id, s1, false),
          }
        }),
      ),
    )
    expect(result).toEqual({ appealing: 0, asked: 1, lines: 1 })
  }, 120_000)

  // A draft is something to do for as long as a stage from here on takes it
  // from its owner, and what they were asked for stays theirs in any stage.
  it('drops a draft once no stage takes it any more, and keeps what somebody was given time for', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-late')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: JUDGED })
          const write = (userId: string, participantId: string) =>
            assessment.createEntry(
              f.t,
              { itemId: g.item.id, participantId, payload: {} },
              f.principal(userId),
            )
          yield* write(f.s1, g.p1)
          const other = yield* write(f.s2, g.p2)
          yield* assessment.setEntryStatus(f.t, other.id, 'in_review', f.principal(f.s2))
          yield* assessment.interveneOnEntry(
            f.t,
            other.id,
            { kind: 'return-for-revision', reason: '请补充证明', within: THREE_DAYS },
            admin,
          )
          // a last stage that hears from one of them only
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          const specs = plan.map(({ id, phaseKey, displayName, permissionProfile }) => ({
            id,
            phaseKey,
            displayName,
            permissionProfile,
          }))
          const read = Effect.gen(function* () {
            const each = []
            for (const userId of [f.s1, f.s2]) {
              const as = f.principal(userId)
              each.push([
                the(yield* assessment.frontRounds(f.t, undefined, as), g.batch.id).tasks,
                yield* linesOnTheFrontPage(assessment, f, g.batch.id, as, false),
              ])
            }
            return each
          })
          yield* assessment.replacePlan(
            f.t,
            g.batch.id,
            {
              specs: [
                ...specs,
                phase({
                  phaseKey: 'late',
                  permissionProfile: ['assessment.entry.submit'],
                  participantScope: [g.p1],
                }),
              ],
            },
            admin,
          )
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test closes filing' },
            admin,
          )
          const stillTaken = yield* read
          yield* assessment.replacePlan(f.t, g.batch.id, { specs }, admin)
          const over = yield* read
          return { stillTaken, over }
        }),
      ),
    )
    expect(result.stillTaken).toEqual([
      [1, 1],
      [1, 1],
    ])
    expect(result.over).toEqual([
      [0, 0],
      [1, 1],
    ])
  }, 120_000)

  it('counts for a reviewer a line for each step and for each of their asks that came back', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-desk')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: JUDGED })
          const judge = f.principal(f.reviewer)
          const send = (userId: string, participantId: string) =>
            Effect.gen(function* () {
              const as = f.principal(userId)
              const entry = yield* assessment.createEntry(
                f.t,
                { itemId: g.item.id, participantId, payload: {} },
                as,
              )
              const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
              return sent.currentReviewInstanceId!
            })
          const read = Effect.gen(function* () {
            const front = yield* assessment.frontRounds(f.t, undefined, judge)
            return [
              the(front, g.batch.id).tasks,
              yield* linesOnTheFrontPage(assessment, f, g.batch.id, judge, false),
            ]
          })
          const none = yield* read
          const round = yield* send(f.s1, g.p1)
          yield* send(f.s2, g.p2)
          // two claims at one step are one line
          const waiting = yield* read
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            round,
            {
              instructions: '请补充活动说明',
              requirements: [{ label: '说明', kind: 'text', required: true }],
            },
            judge,
          )
          const view = yield* assessment.getReviewInstance(f.t, round, f.principal(f.s1))
          yield* assessment.answerSupplement(
            f.t,
            view.supplements.find((each) => each.status === 'open')!.id,
            { payload: { f1: '已补充活动说明' } },
            f.principal(f.s1),
          )
          const back = yield* read
          // the stage lets nobody judge any more: what came back can still be read
          const plan = yield* assessment.getPlan(f.t, g.batch.id, f.principal(f.admin))
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test closes judging' },
            f.principal(f.admin),
          )
          const shut = yield* read
          return { none, waiting, back, shut }
        }),
      ),
    )
    expect(result.none).toEqual([0, 0])
    expect(result.waiting).toEqual([1, 1])
    expect(result.back).toEqual([2, 2])
    expect(result.shut).toEqual([1, 1])
  }, 120_000)

  it('counts for whoever runs a round what stops it, one by one, and for nobody else', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-owed')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: JUDGED })
          const read = Effect.gen(function* () {
            const front = yield* assessment.frontRounds(f.t, undefined, admin)
            return [
              the(front, g.batch.id).tasks,
              yield* linesOnTheFrontPage(assessment, f, g.batch.id, admin, true),
            ]
          })
          // the two on the roster who sit under no class have nowhere to hand in
          const missed = yield* read
          // the organization gives somebody a part in it the round has not answered
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.t}, ${f.recorder}, ${f.reviewRole}, ${f.classA}, 'self')`)
          const offered = yield* read
          // it has somebody elsewhere by now
          yield* runSql(sql`
            update users set primary_org_node_id = (
              select primary_org_node_id from users where id = ${f.s3}
            ) where id = ${f.s2}`)
          const moved = yield* read
          // and nobody is left to judge what is handed in
          const as = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            as,
          )
          yield* runSql(sql`
            update role_grants set revoked_at = now()
            where tenant_id = ${f.t} and role_id = ${f.reviewRole}`)
          yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
          const stuck = yield* read
          const student = the(yield* assessment.frontRounds(f.t, undefined, as), g.batch.id)
          return { missed, offered, moved, stuck, student: student.tasks }
        }),
      ),
    )
    expect(result.missed).toEqual([1, 1])
    expect(result.offered).toEqual([2, 2])
    expect(result.moved).toEqual([3, 3])
    expect(result.stuck).toEqual([4, 4])
    expect(result.student).toBe(0)
  }, 120_000)

  it('puts what calls for the reader first, then what ends soonest, and tells the others apart', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-order')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const s1 = f.principal(f.s1)
          const g = yield* runningBatch(f, { profile: JUDGED })
          const sent = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const people = [f.s1]
          yield* another(f, g.batch.id, { name: 'soon', stages: [-10, 5], people })
          yield* another(f, g.batch.id, { name: 'later', stages: [-10, 50], people })
          yield* another(f, g.batch.id, { name: 'no end', stages: [-10, null], people })
          yield* another(f, g.batch.id, { name: 'to come', stages: [30, 60], people })
          yield* another(f, g.batch.id, { name: 'being set up', status: 'draft', people })
          for (const [name, ended] of [
            ['over long ago', -500],
            ['over lately', -20],
          ] as const) {
            yield* another(f, g.batch.id, {
              name,
              status: 'archived',
              stages: [-900, -600],
              ended,
              people,
            })
          }
          const names = (front: FrontRounds) => ({
            running: front.running.items.map(({ name }) => name),
            drafts: front.drafts.items.map(({ name }) => name),
            ended: front.ended.items.map(({ name }) => name),
            totals: [front.running.total, front.drafts.total, front.ended.total],
            create: front.capabilities.create,
          })
          const drafting = names(yield* assessment.frontRounds(f.t, undefined, s1))
          // done with: whichever ends soonest is in front again
          yield* assessment.setEntryStatus(f.t, sent.id, 'in_review', s1)
          const done = names(yield* assessment.frontRounds(f.t, undefined, s1))
          const run_ = yield* assessment.frontRounds(f.t, undefined, admin)
          return {
            drafting,
            done,
            admin: names(run_),
            begins: run_.running.items
              .find(({ name }) => name === 'to come')!
              .timeline.map(({ status }) => status),
          }
        }),
      ),
    )
    expect(result.drafting).toEqual({
      running: ['Round', 'soon', 'later', 'no end'],
      drafts: [],
      ended: ['over lately', 'over long ago'],
      totals: [4, 0, 2],
      create: false,
    })
    // the fixture's round has no end either, and was made before the others
    expect(result.done.running).toEqual(['soon', 'later', 'no end', 'Round'])
    // a round still to come is there for whoever runs it, after those under way
    expect(result.admin.running.at(-1)).toBe('to come')
    expect(result.admin.drafts).toEqual(['being set up'])
    expect(result.admin.create).toBe(true)
    expect(result.begins).toEqual(['future', 'future'])
  }, 120_000)

  // The stage in hand is the clock's to say: the pointer a sweep moves is a
  // moment behind at every boundary.
  it('says where a round stands by the clock, whatever the sweep has written down', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-clock')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: JUDGED })
          yield* runSql(sql`
            update assessment_batches set current_phase_id = null
            where tenant_id = ${f.t} and id = ${g.batch.id}`)
          return the(
            yield* assessment.frontRounds(f.t, undefined, f.principal(f.s1)),
            g.batch.id,
          ).timeline.map(({ status }) => status)
        }),
      ),
    )
    expect(result).toEqual(['current', 'future'])
  }, 120_000)

  it('keeps the results of a round that is over to be read, and asks nothing of anybody in it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-over')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: JUDGED })
          const as = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            as,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan.at(-1)!.id, force: true, reason: 'test ends the round' },
            admin,
          )
          yield* assessment.setBatchStatus(f.t, g.batch.id, { status: 'archived' }, admin)
          const mine = yield* assessment.frontRounds(f.t, undefined, as)
          const theirs = yield* assessment.frontRounds(f.t, undefined, admin)
          return {
            running: mine.running.total,
            mine: mine.ended.items.map(({ tasks, unread, endedAt }) => ({
              tasks,
              unread,
              ended: endedAt !== null,
            })),
            theirs: theirs.ended.items.map(({ tasks }) => tasks),
          }
        }),
      ),
    )
    expect(result.running).toBe(0)
    expect(result.mine).toEqual([{ tasks: 0, unread: 1, ended: true }])
    expect(result.theirs).toEqual([0])
  }, 120_000)

  it('goes on from where the last page of ended rounds stopped, and refuses a cursor of another question', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-ended')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: JUDGED })
          for (let at = 0; at < 25; at += 1) {
            yield* another(f, g.batch.id, {
              name: `ended ${String(at).padStart(2, '0')}`,
              status: 'archived',
              // two at a time at one moment, which only the order of the page tells apart
              ended: -100 - Math.floor(at / 2),
            })
          }
          const front = yield* assessment.frontRounds(f.t, undefined, admin)
          const rest = yield* assessment.listEndedRounds(
            f.t,
            { cursor: front.ended.nextCursor!, limit: 20 },
            admin,
          )
          const again = yield* assessment.listEndedRounds(f.t, { limit: 7 }, admin)
          const wrong = yield* Effect.exit(
            assessment.listEndedRounds(
              f.t,
              { q: 'ended', cursor: front.ended.nextCursor!, limit: 20 },
              admin,
            ),
          )
          return {
            first: front.ended.items.map(({ id }) => id),
            total: front.ended.total,
            rest: rest.items.map(({ id }) => id),
            end: rest.nextCursor,
            again: again.items.map(({ id }) => id),
            wrong: refusalOf(wrong)?._tag,
          }
        }),
      ),
    )
    expect(result.total).toBe(25)
    expect(result.first).toHaveLength(20)
    expect(result.rest).toHaveLength(5)
    expect(result.end).toBeNull()
    expect(new Set([...result.first, ...result.rest]).size).toBe(25)
    expect(result.again).toEqual(result.first.slice(0, 7))
    expect(result.wrong).toBe('BAD_REQUEST')
  }, 120_000)

  it('lists them all as a table: what a word finds, one kind of them, a page, an order', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rounds-table')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: JUDGED })
          yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            f.principal(f.s1),
          )
          yield* another(f, g.batch.id, {
            name: '2026 级 软件学院 综合测评',
            stages: [-10, 5],
            people: [f.s1],
          })
          yield* another(f, g.batch.id, { name: '2025 级 软件学院 综合测评', stages: [-10, 50] })
          yield* another(f, g.batch.id, { name: '100% 达标考核', status: 'draft' })
          yield* another(f, g.batch.id, {
            name: '2024 级 软件学院 综合测评',
            status: 'archived',
            ended: -50,
          })
          const table = (asked: Partial<Parameters<typeof assessment.listRounds>[1]>) =>
            Effect.map(
              assessment.listRounds(f.t, { page: 1, limit: 20, ...asked }, admin),
              ({ items, ...page }) => ({ ...page, names: items.map(({ name }) => name) }),
            )
          return {
            all: yield* table({}),
            found: yield* table({ q: '测评 软件' }),
            percent: yield* table({ q: '0%' }),
            over: yield* table({ status: 'archived' }),
            second: yield* table({ page: 2, limit: 2 }),
            past: yield* table({ page: 99, limit: 2 }),
            named: yield* table({ sort: 'name' }),
            people: yield* table({ sort: '-people' }),
            unknown: yield* table({ sort: 'colour' }),
            // the one they have something to do in, although it ends the last
            student: yield* Effect.map(
              assessment.listRounds(f.t, { page: 1, limit: 20, sort: '-tasks' }, f.principal(f.s1)),
              ({ items, statusCounts, capabilities }) => ({
                names: items.map(({ name }) => name),
                statusCounts,
                capabilities,
              }),
            ),
          }
        }),
      ),
    )
    const usual = [
      '2026 级 软件学院 综合测评',
      '2025 级 软件学院 综合测评',
      'Round',
      '100% 达标考核',
      '2024 级 软件学院 综合测评',
    ]
    expect(result.all).toEqual({
      names: usual,
      total: 5,
      page: 1,
      pageSize: 20,
      statusCounts: { draft: 1, active: 3, archived: 1 },
      capabilities: { create: true },
    })
    // words in any order, each of them as it is written
    expect(result.found.names).toEqual([usual[0], usual[1], usual[4]])
    expect(result.found.statusCounts).toEqual({ draft: 0, active: 2, archived: 1 })
    expect(result.percent.names).toEqual(['100% 达标考核'])
    // the counts are of what the search leaves, whichever kind is open
    expect(result.over).toMatchObject({
      names: [usual[4]],
      total: 1,
      statusCounts: { draft: 1, active: 3, archived: 1 },
    })
    expect(result.second.names).toEqual(usual.slice(2, 4))
    expect(result.past).toMatchObject({ page: 3, names: [usual[4]] })
    expect(result.named.names).toEqual([usual[3], usual[4], usual[1], usual[0], 'Round'])
    expect(result.people.names[0]).toBe('Round')
    expect(result.unknown.names).toEqual(usual)
    expect(result.student).toEqual({
      names: ['Round', '2026 级 软件学院 综合测评'],
      statusCounts: { draft: 0, active: 2, archived: 0 },
      capabilities: { create: false },
    })
  }, 120_000)
})
