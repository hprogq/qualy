import { readFile } from './support/content.ts'
import {
  decideReviewAtCurrentStage,
  requestSupplementAtCurrentStage,
  THREE_DAYS,
} from './support/round.ts'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import {
  errorOf,
  GATED,
  ok,
  one,
  run,
  runningBatch,
  seed,
  staged,
  type Seeded,
} from './support/round.ts'

const REVIEW_OPEN = [...GATED, 'assessment.review.process']

// A reviewer's reach is their unfinished duty, not their history. These
// cases hold the whole read boundary to that one sentence, across every
// door a reviewer can knock on - the instance, the entry's history, the
// cited file - because the boundary once differed per door: the instance
// answered a reviewer whose decision had already handed the round on, while
// the history said "not found" to the same person in the same breath.

let db: Awaited<ReturnType<typeof createTestContext>>

beforeAll(async () => {
  if (!postgresAvailable) return
  db = await createTestContext('review-access', { migrations: 'apply' })
}, 120_000)

afterAll(async () => {
  await db?.dispose()
})

/**
 * What one door answered: `ok` when it opened, otherwise the tag of the
 * refusal.
 *
 * Only a real success is `ok`. A defect carries no `_tag`, so reading "no
 * tag" as "opened" made a crash indistinguishable from a door being held -
 * which is the single thing this suite exists to tell apart, and it would
 * have read a 500 on every one of these calls as access granted.
 */
const answerOf = (exit: Exit.Exit<unknown, unknown>): string =>
  Exit.isSuccess(exit) ? 'ok' : (errorOf<{ _tag?: string }>(exit)?._tag ?? 'DIED')

/**
 * A second stage over the seeded world: a college-level review role held at
 * College A, and a second reviewer standing beside the first at the class,
 * so "same node, same role, no decision yet" has somebody to be.
 */
const secondStage = (f: Seeded) =>
  Effect.gen(function* () {
    const collegeType = one<{ id: string }>(
      yield* runSql(sql`select id from org_types where tenant_id = ${f.t} and name = 'College'`),
    ).id
    const collegeA = one<{ id: string }>(
      yield* runSql(sql`select id from org_nodes where tenant_id = ${f.t} and name = 'College A'`),
    ).id
    const person = (name: string, at: string) =>
      runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${f.t}, ${name}, ${f.studentType}, ${at}) returning id`)
    const reviewer2 = one<{ id: string }>(yield* person('Reviewer Two', f.classA)).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${f.t}, ${reviewer2}, ${f.reviewRole}, ${f.classA}, 'self')`)
    const collegeRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'college-reviewer', 'College reviewer', 'org', 'active', 'allow-list') returning id`),
    ).id
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${f.t}, ${collegeRole}, p.id from permissions p
      where p.code = 'assessment.review.process'`)
    const collegeReviewer = one<{ id: string }>(yield* person('College Reviewer', collegeA)).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${f.t}, ${collegeReviewer}, ${collegeRole}, ${collegeA}, 'self')`)
    return { collegeType, collegeRole, reviewer2, collegeReviewer }
  })

describe.runIf(postgresAvailable)('the review read boundary', () => {
  it('follows the duty: each handover strips the last stage, completion strips the last of all', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('access-chain')
          const assessment = yield* Assessment
          const extra = yield* secondStage(f)
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: [
              {
                id: 'class',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
              {
                id: 'college',
                selector: {
                  kind: 'roleAt',
                  nodeTypeId: extra.collegeType,
                  roleIds: [extra.collegeRole],
                },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const file = yield* staged(f.t, f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: { files: [file] } },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const instanceId = sent.currentReviewInstanceId!

          const doors = (who: string) =>
            Effect.all({
              instance: Effect.exit(
                assessment.getReviewInstance(f.t, instanceId, f.principal(who)),
              ),
              history: Effect.exit(assessment.getEntryHistory(f.t, entry.id, f.principal(who))),
              file: Effect.exit(
                readFile(assessment, { kind: 'entry', entryId: entry.id }, file, f.principal(who)),
              ),
            })
          const shape = (three: {
            instance: Exit.Exit<unknown, unknown>
            history: Exit.Exit<unknown, unknown>
            file: Exit.Exit<unknown, unknown>
          }) => ({
            instance: answerOf(three.instance),
            history: answerOf(three.history),
            file: answerOf(three.file),
          })

          // the class stage is open: both of its reviewers hold every door,
          // the college's reviewer none of them yet
          const classDuty = shape(yield* doors(f.reviewer))
          const classPeer = shape(yield* doors(extra.reviewer2))
          const collegeEarly = shape(yield* doors(extra.collegeReviewer))

          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )

          // handed to the college: the class stage - the decider AND the
          // peer who never pressed anything - is stripped at once
          const classAfter = shape(yield* doors(f.reviewer))
          const peerAfter = shape(yield* doors(extra.reviewer2))
          const collegeDuty = shape(yield* doors(extra.collegeReviewer))

          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve' },
            f.principal(extra.collegeReviewer),
          )

          // completed: the last stage loses its doors like every stage
          // before it; the subject and the batch's administration keep
          // theirs, which is what tells an audit apart from a leak
          const collegeAfter = shape(yield* doors(extra.collegeReviewer))
          const subject = shape(yield* doors(f.s1))
          const admin = shape(yield* doors(f.admin))
          return {
            classDuty,
            classPeer,
            collegeEarly,
            classAfter,
            peerAfter,
            collegeDuty,
            collegeAfter,
            subject,
            admin,
          }
        }),
      ),
    )
    const OPEN = { instance: 'ok', history: 'ok', file: 'ok' }
    const SHUT = {
      instance: 'ASSESSMENT_REVIEW_NOT_FOUND',
      history: 'ASSESSMENT_ENTRY_NOT_FOUND',
      file: 'ASSESSMENT_ATTACHMENT_NOT_FOUND',
    }
    expect(result.classDuty).toEqual(OPEN)
    expect(result.classPeer).toEqual(OPEN)
    expect(result.collegeEarly).toEqual(SHUT)
    expect(result.classAfter).toEqual(SHUT)
    expect(result.peerAfter).toEqual(SHUT)
    expect(result.collegeDuty).toEqual(OPEN)
    expect(result.collegeAfter).toEqual(SHUT)
    expect(result.subject).toEqual(OPEN)
    expect(result.admin).toEqual(OPEN)
  })

  // A determination is a round's conclusion. While another round is deciding,
  // and after a claim has been sent back, there is no conclusion to show -
  // and the one it used to have is exactly what is being revisited.
  it('shows the filer a determination only while their claim stands on it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-only')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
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
            { decision: 'approve', comment: 'fine' },
            reviewer,
          )
          const settled = yield* assessment.getEntry(f.t, entry.id, s1)
          // the office reopens it: the same determination is still on the row,
          // and it is no longer the claim's answer
          yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'return-for-revision', reason: '需要补充材料', within: THREE_DAYS },
            f.principal(f.admin),
          )
          const revisited = yield* assessment.getEntry(f.t, entry.id, s1)
          return {
            settled: settled.recognition !== null,
            settledStatus: settled.status,
            revisited: revisited.recognition,
            revisitedStatus: revisited.status,
          }
        }),
      ),
    )
    expect(result.settledStatus).toBe('approved')
    expect(result.settled).toBe(true)
    expect(result.revisited).toBeNull()
    expect(result.revisitedStatus).not.toBe('approved')
  })

  // Who judged a claim is kept from the person who filed it unless the phase
  // of the moment opens it - on the server, so nothing arrives to be hidden.
  it('names the reviewer to the participant only while the phase opens it', async () => {
    const told = async (slug: string, profile: readonly string[]) =>
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed(slug)
            const assessment = yield* Assessment
            const g = yield* runningBatch(f, { profile: [...profile] })
            const s1 = f.principal(f.s1)
            const reviewer = f.principal(f.reviewer)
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
              { decision: 'reject', comment: 'not enough' },
              reviewer,
            )
            const judged = (history: {
              rounds: readonly {
                events: readonly {
                  kind: string
                  actorId: string | null
                  actorName: string | null
                }[]
              }[]
            }) =>
              history.rounds
                .flatMap((round) => round.events)
                .filter((event) => event.actorId !== f.s1)
                .map((event) => event.actorName !== null)
            const own = yield* assessment.getEntryHistory(f.t, entry.id, s1)
            const staff = yield* assessment.getEntryHistory(f.t, entry.id, f.principal(f.admin))
            const card = yield* assessment.getEntry(f.t, entry.id, s1)
            return {
              shown: own.reviewersShown,
              // nobody but the filer is named to the filer
              named: judged(own).some(Boolean),
              refusalNamed: card.refusal?.actorName != null,
              staffNamed: judged(staff).some(Boolean),
            }
          }),
        ),
      )

    expect(await told('veil-shut', REVIEW_OPEN)).toEqual({
      shown: false,
      named: false,
      refusalNamed: false,
      staffNamed: true,
    })
    expect(await told('veil-open', [...REVIEW_OPEN, 'assessment.review.view-reviewers'])).toEqual({
      shown: true,
      named: true,
      refusalNamed: true,
      staffNamed: true,
    })
  })

  // The same rule on every other door the filer reads through: the round
  // itself, the answer to an ask, the desk, the activity line and the
  // claim's own trail. Each of them once handed the names over while the
  // claim's detail held them back.
  it('keeps who judged from the participant on every door, and names them once the phase opens', async () => {
    const told = async (slug: string, profile: readonly string[]) =>
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed(slug)
            const assessment = yield* Assessment
            const g = yield* runningBatch(f, { profile: [...profile] })
            const s1 = f.principal(f.s1)
            const reviewer = f.principal(f.reviewer)
            const admin = f.principal(f.admin)
            const entry = yield* assessment.createEntry(
              f.t,
              { itemId: g.item.id, participantId: g.p1, payload: {} },
              s1,
            )
            const first = (yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1))
              .currentReviewInstanceId!
            yield* requestSupplementAtCurrentStage(
              assessment,
              f.t,
              first,
              {
                instructions: '请补充说明',
                requirements: [{ label: '说明', kind: 'text', required: true }],
              },
              reviewer,
            )
            const asking = (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!
            const ask = (yield* assessment.getEntry(f.t, entry.id, s1)).supplement!
            const answered = yield* assessment.answerSupplement(
              f.t,
              ask.requestId,
              { payload: { f1: '已补充' } },
              s1,
            )
            yield* decideReviewAtCurrentStage(
              assessment,
              f.t,
              first,
              { decision: 'reject', comment: 'not enough' },
              reviewer,
            )
            // a second round, read against how the first one ended
            const second = (yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1))
              .currentReviewInstanceId!
            const firstRound = yield* assessment.getReviewInstance(f.t, first, s1)
            const secondRound = yield* assessment.getReviewInstance(f.t, second, s1)
            const staffFirst = yield* assessment.getReviewInstance(f.t, first, admin)
            const staffSecond = yield* assessment.getReviewInstance(f.t, second, admin)
            // who said the word the first round ended with, in the claim's own story
            const endedBy = (as: typeof s1) =>
              Effect.map(
                assessment.getEntryHistory(f.t, entry.id, as),
                ({ rounds }) =>
                  rounds.find((round) => round.id === first)?.events.at(-1)?.actorName ?? null,
              )
            const previous = { own: yield* endedBy(s1), staff: yield* endedBy(admin) }
            yield* decideReviewAtCurrentStage(
              assessment,
              f.t,
              second,
              { decision: 'approve' },
              reviewer,
            )
            yield* assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'return-for-revision', reason: '证书等级与填写不符', within: THREE_DAYS },
              admin,
            )
            const returned = (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!
            const history = yield* assessment.getEntryHistory(f.t, entry.id, s1)
            const activity = yield* assessment.listMyActivity(
              f.t,
              g.batch.id,
              { perspective: 'participant' },
              s1,
            )
            const others = <A extends { actorId: string | null; actorName: string | null }>(
              events: readonly A[],
              people: readonly string[],
            ) =>
              events
                .filter((event) => event.actorId === null || people.includes(event.actorId))
                .map((event) => event.actorName)
            const judges = [f.reviewer, f.admin]
            const namesIn = (round: typeof firstRound) => ({
              events: round.events
                .filter((event) => event.actorId !== f.s1)
                .map((event) => [event.kind, event.actorId, event.actorName]),
              reviewers: [...round.chain.normal, ...round.chain.escalation].map(
                (stage) => stage.reviewers,
              ),
              askedBy: round.supplements.map((one) => [one.requestedBy, one.requestedByName]),
            })
            return {
              deskAsk: asking.actions.find((one) => one.kind === 'supplement')?.who ?? null,
              deskReturn: returned.actions.find((one) => one.kind === 'revision')?.who ?? null,
              answered: namesIn(answered),
              firstRound: namesIn(firstRound),
              secondRound: {
                ...namesIn(secondRound),
                previous: previous.own,
              },
              staff: {
                events: namesIn(staffFirst).events,
                reviewers: namesIn(staffSecond).reviewers,
                previous: previous.staff,
                // every step by its name, the ones still to come included
                steps: [...staffSecond.chain.normal, ...staffSecond.chain.escalation].map(
                  (stage) => ({
                    named: stage.label !== null || stage.nodeName !== null,
                    veiled: stage.veiled,
                    reviewers: stage.reviewers,
                  }),
                ),
              },
              trail: others(history.events, judges),
              // the story says what was done, and never by whom
              activity: JSON.stringify(activity),
            }
          }),
        ),
      )

    const shut = await told('veil-doors-shut', REVIEW_OPEN)
    expect(shut.deskAsk).toBeNull()
    expect(shut.deskReturn).toBeNull()
    expect(shut.answered.events.length).toBeGreaterThan(0)
    expect(shut.firstRound.events.length).toBeGreaterThan(0)
    for (const round of [shut.answered, shut.firstRound, shut.secondRound]) {
      expect(round.events.every(([, id, name]) => id === null && name === null)).toBe(true)
      expect(round.reviewers.every((names) => names === null)).toBe(true)
      expect(round.askedBy.every(([id, name]) => id === '' && name === null)).toBe(true)
    }
    expect(shut.answered.askedBy).toHaveLength(1)
    expect(shut.secondRound.previous).toBeNull()
    expect(shut.trail).toEqual([null])
    expect(shut.activity).toContain('review-rejected')
    for (const name of ['Reviewer', 'Admin']) expect(shut.activity).not.toContain(name)
    // staff read the same door with the names on it
    expect(shut.staff.previous).toBe('Reviewer')
    expect(shut.staff.reviewers).toContainEqual(['Reviewer'])
    expect(shut.staff.events.some(([, , name]) => name === 'Reviewer')).toBe(true)
    // the route is the question's published shape: a step still to come is
    // named, and only who stands at it may be kept back (§32.101)
    expect(shut.staff.steps.length).toBeGreaterThan(0)
    expect(shut.staff.steps.every((step) => step.named)).toBe(true)
    expect(
      shut.staff.steps.filter((step) => step.veiled).every((step) => step.reviewers === null),
    ).toBe(true)

    const open = await told('veil-doors-open', [...REVIEW_OPEN, 'assessment.review.view-reviewers'])
    expect(open.deskAsk).toBe('Reviewer')
    expect(open.deskReturn).toBe('Admin')
    expect(open.answered.askedBy).toEqual([[expect.any(String), 'Reviewer']])
    expect(open.firstRound.events.some(([, , name]) => name === 'Reviewer')).toBe(true)
    expect(open.secondRound.reviewers).toContainEqual(['Reviewer'])
    expect(open.secondRound.previous).toBe('Reviewer')
    expect(open.trail).toEqual(['Admin'])
    for (const name of ['Reviewer', 'Admin']) expect(open.activity).not.toContain(name)
  })

  // The veil takes judges' names off, never the filer's own: a round the
  // filer ended themselves still reads as theirs in the next round's
  // summary. And a member of staff who is also on the roster reads their
  // own row in the staff list as a filer, veil and all.
  it('keeps the filer their own name, and veils a staff filer on their own row', async () => {
    const told = async (slug: string, profile: readonly string[]) =>
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed(slug)
            const assessment = yield* Assessment
            const g = yield* runningBatch(f, { profile: [...profile] })
            const s1 = f.principal(f.s1)
            const reviewer = f.principal(f.reviewer)
            // withdrawn by the filer, then sent again
            const entry = yield* assessment.createEntry(
              f.t,
              { itemId: g.item.id, participantId: g.p1, payload: {} },
              s1,
            )
            yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
            yield* assessment.setEntryStatus(f.t, entry.id, 'draft', s1)
            const again = (yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1))
              .currentReviewInstanceId!
            const taken = (yield* assessment.getEntryHistory(f.t, entry.id, s1)).rounds
              .find((round) => round.roundNo === 1)!
              .events.at(-1)!
            yield* decideReviewAtCurrentStage(
              assessment,
              f.t,
              again,
              { decision: 'reject', comment: 'not enough' },
              reviewer,
            )
            // two more claims on the same question: one the reviewer asked
            // more of, and one they approved
            yield* runSql(
              sql`update assessment_items set max_entries = null where id = ${g.item.id}`,
            )
            const file = () =>
              Effect.gen(function* () {
                const made = yield* assessment.createEntry(
                  f.t,
                  { itemId: g.item.id, participantId: g.p1, payload: {} },
                  s1,
                )
                const sent = yield* assessment.setEntryStatus(f.t, made.id, 'in_review', s1)
                return { id: made.id, round: sent.currentReviewInstanceId! }
              })
            const asked = yield* file()
            yield* requestSupplementAtCurrentStage(
              assessment,
              f.t,
              asked.round,
              {
                instructions: '请补充说明',
                requirements: [{ label: '说明', kind: 'text', required: true }],
              },
              reviewer,
            )
            const approved = yield* file()
            yield* decideReviewAtCurrentStage(
              assessment,
              f.t,
              approved.round,
              { decision: 'approve' },
              reviewer,
            )
            // the filer is staff here too: they administer the whole round
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id)
              select ${f.t}, ${f.s1}, id from roles
              where tenant_id = ${f.t} and system_key = 'tenant-admin'`)
            const rows = (yield* assessment.listParticipantEntries(f.t, g.batch.id, g.p1, {}, s1))
              .entries
            const rowOf = (id: string) => rows.find((one) => one.entry.id === id)!
            return {
              previous: [taken.kind, taken.actorName],
              ownRow: rowOf(entry.id).entry.refusal?.actorName ?? null,
              askedBy: rowOf(asked.id).entry.supplement?.requestedByName ?? null,
              askOpen: rowOf(asked.id).entry.supplement !== null,
              determinedBy: rowOf(approved.id).recognition?.createdByName ?? null,
              determined: rowOf(approved.id).recognition !== null,
            }
          }),
        ),
      )

    const shut = await told('veil-own-shut', REVIEW_OPEN)
    expect(shut.previous).toEqual(['cancelled-by-submitter', 'Zhang San'])
    expect(shut.ownRow).toBeNull()
    // who asked and who determined are veiled the same way on the own row
    expect(shut.askOpen).toBe(true)
    expect(shut.askedBy).toBeNull()
    expect(shut.determined).toBe(true)
    expect(shut.determinedBy).toBeNull()
    const open = await told('veil-own-open', [...REVIEW_OPEN, 'assessment.review.view-reviewers'])
    expect(open.previous).toEqual(['cancelled-by-submitter', 'Zhang San'])
    expect(open.ownRow).toBe('Reviewer')
    expect(open.askedBy).toBe('Reviewer')
    expect(open.determinedBy).toBe('Reviewer')
  })

  it('keeps the round with its reviewer through an open ask, and a rejection ends it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('access-ask')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const instanceId = sent.currentReviewInstanceId!

          const reads = () =>
            Effect.all({
              instance: Effect.exit(assessment.getReviewInstance(f.t, instanceId, reviewer)),
              history: Effect.exit(assessment.getEntryHistory(f.t, entry.id, reviewer)),
            })
          const shape = (two: {
            instance: Exit.Exit<unknown, unknown>
            history: Exit.Exit<unknown, unknown>
          }) => ({
            instance: answerOf(two.instance),
            history: answerOf(two.history),
          })

          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              instructions: 'ask for more',
              requirements: [{ label: 'why', kind: 'text', required: true }],
            },
            reviewer,
          )
          // the ask is the reviewer's own unfinished task: every door stays
          const whileAsking = shape(yield* reads())
          const mine = yield* assessment.getEntry(f.t, entry.id, s1)
          yield* assessment.answerSupplement(
            f.t,
            mine.supplement!.requestId,
            { payload: { f1: 'answered' } },
            s1,
          )
          const afterAnswer = shape(yield* reads())

          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'reject', comment: 'not enough' },
            reviewer,
          )
          // rejected: the round ended, and with it the reviewer's reach;
          // the person it went back to keeps reading their own claim
          const afterReject = shape(yield* reads())
          const subjectStill = yield* Effect.exit(assessment.getEntryHistory(f.t, entry.id, s1))
          return {
            whileAsking,
            afterAnswer,
            afterReject,
            subjectStill: answerOf(subjectStill),
          }
        }),
      ),
    )
    expect(result.whileAsking).toEqual({ instance: 'ok', history: 'ok' })
    expect(result.afterAnswer).toEqual({ instance: 'ok', history: 'ok' })
    expect(result.afterReject).toEqual({
      instance: 'ASSESSMENT_REVIEW_NOT_FOUND',
      history: 'ASSESSMENT_ENTRY_NOT_FOUND',
    })
    expect(result.subjectStill).toBe('ok')
  })
  it('takes the round from the colleague at every door while an ask is open', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('access-ask-peer')
          const assessment = yield* Assessment
          const extra = yield* secondStage(f)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const s1 = f.principal(f.s1)
          const file = yield* staged(f.t, f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: { files: [file] } },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const instanceId = sent.currentReviewInstanceId!

          const doors = (who: string) =>
            Effect.all({
              instance: Effect.exit(
                assessment.getReviewInstance(f.t, instanceId, f.principal(who)),
              ),
              history: Effect.exit(assessment.getEntryHistory(f.t, entry.id, f.principal(who))),
              file: Effect.exit(
                readFile(assessment, { kind: 'entry', entryId: entry.id }, file, f.principal(who)),
              ),
            })
          const shape = (three: {
            instance: Exit.Exit<unknown, unknown>
            history: Exit.Exit<unknown, unknown>
            file: Exit.Exit<unknown, unknown>
          }) => ({
            instance: answerOf(three.instance),
            history: answerOf(three.history),
            file: answerOf(three.file),
          })

          const peerBefore = shape(yield* doors(extra.reviewer2))
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              instructions: 'ask for more',
              requirements: [{ label: 'why', kind: 'text', required: true }],
            },
            f.principal(f.reviewer),
          )
          // the ask is one reviewer's unfinished business: it holds every
          // door for the asker and closes every one of them to the pool
          const askerDuring = shape(yield* doors(f.reviewer))
          const peerDuring = shape(yield* doors(extra.reviewer2))
          // the administrative view is a different concept and survives
          const adminDuring = shape(yield* doors(f.admin))

          const mine = yield* assessment.getEntry(f.t, entry.id, s1)
          yield* assessment.answerSupplement(
            f.t,
            mine.supplement!.requestId,
            { payload: { f1: 'answered' } },
            s1,
          )
          // answered: the round is back in the shared pool
          const peerAfter = shape(yield* doors(extra.reviewer2))
          return { peerBefore, askerDuring, peerDuring, adminDuring, peerAfter }
        }),
      ),
    )
    const OPEN = { instance: 'ok', history: 'ok', file: 'ok' }
    expect(result.peerBefore).toEqual(OPEN)
    expect(result.askerDuring).toEqual(OPEN)
    expect(result.peerDuring).toEqual({
      instance: 'ASSESSMENT_REVIEW_NOT_FOUND',
      history: 'ASSESSMENT_ENTRY_NOT_FOUND',
      file: 'ASSESSMENT_ATTACHMENT_NOT_FOUND',
    })
    expect(result.adminDuring).toEqual(OPEN)
    expect(result.peerAfter).toEqual(OPEN)
  })
  // The suite reads every door through one helper, so the helper has to be
  // able to say the three things apart. It could not: a fallen door read as
  // an open one, which would have passed every case here on a 500.
  it('tells a door that opened from one that fell over', () => {
    expect(answerOf(Exit.succeed('through'))).toBe('ok')
    expect(answerOf(Exit.fail({ _tag: 'ASSESSMENT_REVIEW_NOT_FOUND' }))).toBe(
      'ASSESSMENT_REVIEW_NOT_FOUND',
    )
    expect(answerOf(Exit.die(new Error('a query failed')))).toBe('DIED')
  })

  it('opens the other claims on the same question, whole, for exactly as long as a round is', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('access-sibling')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          yield* runSql(sql`update assessment_items set max_entries = null where id = ${g.item.id}`)
          // an earlier claim, judged and done: its own round no longer
          // hands the reviewer anything
          const file = yield* staged(f.t, f.s1)
          const earlier = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: { files: [file] } },
            s1,
          )
          const earlierRound = (yield* assessment.setEntryStatus(f.t, earlier.id, 'in_review', s1))
            .currentReviewInstanceId!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            earlierRound,
            { decision: 'approve' },
            reviewer,
          )
          const fileBefore = answerOf(
            yield* Effect.exit(
              readFile(assessment, { kind: 'entry', entryId: earlier.id }, file, reviewer),
            ),
          )

          // a second claim on the same question goes to the same reviewer
          const judged = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const round = (yield* assessment.setEntryStatus(f.t, judged.id, 'in_review', s1))
            .currentReviewInstanceId!
          // a draft beside it, and somebody else's claim on the question
          const draft = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const theirs = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            f.principal(f.s2),
          )
          yield* assessment.setEntryStatus(f.t, theirs.id, 'in_review', f.principal(f.s2))

          const other = (entryId: string, who: string) =>
            Effect.exit(assessment.getOtherClaim(f.t, round, entryId, f.principal(who)))
          const read = yield* assessment.getOtherClaim(f.t, round, earlier.id, reviewer)
          const during = {
            earlier: answerOf(yield* other(earlier.id, f.reviewer)),
            draft: answerOf(yield* other(draft.id, f.reviewer)),
            other: answerOf(yield* other(theirs.id, f.reviewer)),
            stranger: answerOf(yield* other(earlier.id, f.s2)),
            file: answerOf(
              yield* Effect.exit(
                readFile(
                  assessment,
                  { kind: 'other-claim', instanceId: round, entryId: earlier.id },
                  file,
                  reviewer,
                ),
              ),
            ),
            strangerFile: answerOf(
              yield* Effect.exit(
                readFile(
                  assessment,
                  { kind: 'other-claim', instanceId: round, entryId: earlier.id },
                  file,
                  f.principal(f.s2),
                ),
              ),
            ),
          }

          // the round decided, the door it opened shuts with it
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            round,
            { decision: 'approve' },
            reviewer,
          )
          const after = {
            earlier: answerOf(yield* other(earlier.id, f.reviewer)),
            file: answerOf(
              yield* Effect.exit(
                readFile(
                  assessment,
                  { kind: 'other-claim', instanceId: round, entryId: earlier.id },
                  file,
                  reviewer,
                ),
              ),
            ),
          }
          return { fileBefore, read, during, after, file }
        }),
      ),
    )
    expect(result.fileBefore).toBe('ASSESSMENT_ATTACHMENT_NOT_FOUND')
    expect(result.read.state).toBe('settled')
    expect(result.read.payload).toEqual({ files: [result.file] })
    expect(result.read.files).toEqual([{ attachmentId: result.file, added: false, same: false }])
    expect(result.during).toEqual({
      earlier: 'ok',
      draft: 'ASSESSMENT_REVIEW_NOT_FOUND',
      other: 'ASSESSMENT_REVIEW_NOT_FOUND',
      stranger: 'ASSESSMENT_REVIEW_NOT_FOUND',
      file: 'ok',
      strangerFile: 'ASSESSMENT_ATTACHMENT_NOT_FOUND',
    })
    expect(result.after).toEqual({
      earlier: 'ASSESSMENT_REVIEW_NOT_FOUND',
      file: 'ASSESSMENT_ATTACHMENT_NOT_FOUND',
    })
  })
})
