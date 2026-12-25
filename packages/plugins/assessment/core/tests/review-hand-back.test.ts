import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  one,
  refusalOf,
  run,
  runningBatch,
  seed,
  THREE_DAYS,
  withoutDeadlines,
} from './support/round.ts'

// A claim handed back to whoever filed it, by somebody who does not judge it.

describe.runIf(postgresAvailable)('handing a claim back', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-flow')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('lets an administrator hand a claim back without pretending to judge it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-return')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)

          // one waiting on an empty level: the deadlock this exists for
          const stuck = yield* submitted(f, g, g.p1, f.s1)
          yield* runSql(
            sql`update role_grants set revoked_at = now() where user_id = ${f.reviewer}`,
          )
          const blocked = yield* submitted(f, g, g.p2, f.s2)
          const strangerTried = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              blocked.entryId,
              { kind: 'return-for-revision', reason: '不该由我说了算', within: THREE_DAYS },
              f.principal(f.s2),
            ),
          )
          const wordless = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              blocked.entryId,
              { kind: 'return-for-revision', reason: '   ', within: THREE_DAYS },
              admin,
            ),
          )
          const returned = yield* assessment.interveneOnEntry(
            f.t,
            blocked.entryId,
            {
              kind: 'return-for-revision',
              reason: '本级暂无审核人，请补充后重新提交',
              within: THREE_DAYS,
            },
            admin,
          )
          const round = one<{ state: string; outcome: string }>(
            yield* runSql(sql`
              select state, outcome from review_instances where id = ${blocked.instanceId}`),
          )
          const said = yield* runSql(sql`
            select kind from review_events where review_instance_id = ${blocked.instanceId}
            order by created_at, id`)
          const logged = yield* runSql(sql`
            select kind, reason from entry_events where entry_id = ${blocked.entryId}`)
          // handed back is not rejected: it is the owner's to finish again
          const asOwner = yield* assessment.getEntry(f.t, blocked.entryId, f.principal(f.s2))
          const revised = yield* assessment.appendEntryRevision(
            f.t,
            blocked.entryId,
            { payload: {} },
            f.principal(f.s2),
          )

          // and one that was already through: an administrator can ask for
          // more even after it counted, and it is still not a rejection
          yield* runSql(sql`update role_grants set revoked_at = null where user_id = ${f.reviewer}`)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            stuck.instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const afterApproval = yield* assessment.interveneOnEntry(
            f.t,
            stuck.entryId,
            { kind: 'return-for-revision', reason: '证书需要重新上传', within: THREE_DAYS },
            admin,
          )

          return {
            strangerTried,
            wordless,
            returned,
            round,
            said: (said as { rows: { kind: string }[] }).rows.map((row) => row.kind),
            logged: one<{ kind: string; reason: string }>(logged),
            asOwner,
            revised,
            afterApproval,
          }
        }),
      ),
    )

    expect(errorOf<{ _tag: string }>(result.strangerTried)?._tag).toBe('ACCESS_DENIED')
    expect(refusalOf(result.wordless)?.reason).toBe('reason-required')
    expect(result.returned.status).toBe('needs_revision')
    expect(result.returned.currentReviewInstanceId).toBeNull()
    // the capability is the owner's, and an administrator reading it is not
    // being offered the pen
    expect(result.returned.capabilities.edit.state).toBe('hidden')
    expect(result.asOwner.capabilities.edit.state).toBe('available')
    // sent back for revision: only a new version answers, so re-sending the
    // same one is offered disabled with the reason, never quietly
    expect(result.asOwner.capabilities.submit).toEqual({
      state: 'blocked',
      reason: 'must-revise-first',
    })
    // the round ends as superseded, not as a rejection anybody made
    expect(result.round).toEqual({ state: 'completed', outcome: 'superseded' })
    expect(result.said).toEqual(['submitted', 'assignee-not-found', 'returned-for-revision'])
    expect(result.logged.kind).toBe('revision-required')
    expect(result.logged.reason).toBe('本级暂无审核人，请补充后重新提交')
    expect(result.revised.status).toBe('draft')
    expect(result.afterApproval.status).toBe('needs_revision')
  })

  // An approved claim handed back stops counting, and only its owner can
  // make it count again. So it goes back only while they could revise and
  // send it right now; a claim still under review keeps its rescue whatever
  // the phase says.
  it('hands an approved claim back only while its owner could file it again', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-return-gate')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          // the stages alone answer for it: with time given they are not asked
          yield* withoutDeadlines(assessment, f.t, g.batch.id, admin)
          const giveBack = (entryId: string) =>
            Effect.exit(
              assessment.interveneOnEntry(
                f.t,
                entryId,
                { kind: 'return-for-revision', reason: '证书需要重新上传' },
                admin,
              ),
            )
          const approvedOf = (participantId: string, who: string) =>
            Effect.gen(function* () {
              const sent = yield* submitted(f, g, participantId, who)
              yield* decideReviewAtCurrentStage(
                assessment,
                f.t,
                sent.instanceId,
                { decision: 'approve' },
                reviewer,
              )
              return sent.entryId
            })
          const mine = yield* approvedOf(g.p1, f.s1)
          const theirs = yield* approvedOf(g.p2, f.s2)
          // under review at a level nobody holds: the rescue this exists for
          const stuck = yield* submitted(f, g, g.p3, f.s3)

          // off the roster: nobody could file it again
          yield* assessment.setParticipantStatus(
            f.t,
            g.batch.id,
            g.p2,
            'excluded',
            undefined,
            admin,
          )
          const excluded = yield* giveBack(theirs)

          // the phase stops taking edits and submissions
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test closes filing' },
            admin,
          )
          // and the staff screen says so before the press
          const offered = (yield* assessment.listParticipantEntries(
            f.t,
            g.batch.id,
            g.p1,
            {},
            admin,
          )).entries[0]!.corrections.returnForRevision
          const closed = yield* giveBack(mine)
          const rescued = yield* giveBack(stuck.entryId)
          const statusOf = (entryId: string) =>
            Effect.map(
              runSql(sql`select status from entries where id = ${entryId}`),
              (rows) => one<{ status: string }>(rows).status,
            )
          return {
            excluded,
            offered,
            closed,
            rescued,
            mine: yield* statusOf(mine),
            theirs: yield* statusOf(theirs),
          }
        }),
      ),
    )

    expect(refusalOf(result.excluded)?.reason).toBe('owner-cannot-refile')
    expect(result.offered).toEqual({ state: 'blocked', reason: 'owner-cannot-refile' })
    expect(refusalOf(result.closed)?.reason).toBe('owner-cannot-refile')
    expect(result.mine).toBe('approved')
    expect(result.theirs).toBe('approved')
    expect(result.rescued._tag).toBe('Success')
  })

  // The same question asked before the press: the staff screen offers the
  // hand-back from the server, so a button that is lit is a call that goes
  // through. And "could file it again" includes the question still asking
  // participants to file (ruling of 2026-09-25 #13).
  it('offers the hand-back only where it would go through, and asks the question too', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-return-offer')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          const sent = yield* submitted(f, g, g.p1, f.s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const pending = yield* submitted(f, g, g.p2, f.s2)
          const offerOf = (participantId: string) =>
            Effect.map(
              assessment.listParticipantEntries(f.t, g.batch.id, participantId, {}, admin),
              (page) => page.entries[0]!.corrections.returnForRevision,
            )
          const whileOpen = yield* offerOf(g.p1)
          const underReview = yield* offerOf(g.p2)

          // the question stops asking participants to file
          yield* runSql(sql`
            update assessment_item_revisions set entry_channels = '["administrative"]'::jsonb
            where id = (select current_revision_id from assessment_items where id = ${g.item.id})`)
          const noDoor = yield* offerOf(g.p1)
          const refused = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              sent.entryId,
              { kind: 'return-for-revision', reason: '证书需要重新上传', within: THREE_DAYS },
              admin,
            ),
          )
          // a claim under review keeps its rescue, whatever the question says
          const stillRescued = yield* offerOf(g.p2)
          return { whileOpen, underReview, noDoor, refused, stillRescued, pending }
        }),
      ),
    )
    expect(result.whileOpen).toEqual({ state: 'available', reason: null })
    expect(result.underReview).toEqual({ state: 'available', reason: null })
    expect(result.noDoor).toEqual({ state: 'blocked', reason: 'owner-cannot-refile' })
    expect(refusalOf(result.refused)?.reason).toBe('owner-cannot-refile')
    expect(result.stillRescued).toEqual({ state: 'available', reason: null })
  })
})
