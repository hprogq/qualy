import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { accept, NO_DOUBTS, REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  one,
  refusalOf,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  seed,
  staged,
  withoutDeadlines,
} from './support/round.ts'

// What a word said of a round does, and when it is refused.

describe.runIf(postgresAvailable)('deciding a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-flow')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('keeps judging shut while the phase is', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-gate')
          const assessment = yield* Assessment
          // the entry phase as it usually is: filing open, judging not yet
          const g = yield* runningBatch(f)
          const { instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const queue = yield* assessment.listReviewQueue(
            f.t,
            g.batch.id,
            {},
            f.principal(f.reviewer),
          )
          const decided = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'approve' },
              f.principal(f.reviewer),
            ),
          )
          const detail = yield* assessment.getReviewInstance(
            f.t,
            instanceId,
            f.principal(f.reviewer),
          )
          return { queue: queue.items, decided, detail }
        }),
      ),
    )

    expect(result.queue).toEqual([])
    expect(refusalOf(result.decided)?.reason).toBe('phase-closed')
    expect(result.detail.capabilities.canDecide).toBe(false)
  })

  it('will not archive over a round still in review, and archives once it is handed back', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-archive-open')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* withoutDeadlines(assessment, f.t, g.batch.id, admin)
          const { entryId } = yield* submitted(f, g, g.p1, f.s1)
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[plan.length - 1]!.id, force: true, reason: 'test reaches the end' },
            admin,
          )
          const refused = yield* Effect.exit(
            assessment.setBatchStatus(f.t, g.batch.id, { status: 'archived' }, admin),
          )
          // nobody may judge in the last phase, so the way out is to hand
          // the claim back, which ends its round
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: 'term closed before it was reviewed' },
            admin,
          )
          yield* assessment.setBatchStatus(f.t, g.batch.id, { status: 'archived' }, admin)
          const archived = yield* assessment.getBatch(f.t, g.batch.id, admin)
          return { refused, archived }
        }),
      ),
    )

    expect(
      errorOf<{ _tag: string; refusal?: string; openRounds?: number }>(result.refused),
    ).toMatchObject({
      _tag: 'ASSESSMENT_BATCH_STATUS_INVALID',
      refusal: 'rounds-open',
      openRounds: 1,
    })
    expect(result.archived.status).toBe('archived')
  })

  it('closes a round exactly once', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-close')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const reviewer = f.principal(f.reviewer)
          const before = yield* assessment.getReviewInstance(f.t, instanceId, reviewer)
          const approved = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve', comment: 'checked against the certificate' },
            reviewer,
          )
          const again = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'reject', comment: 'no' },
              reviewer,
            ),
          )
          const entry = yield* assessment.getEntry(f.t, entryId, f.principal(f.s1))
          const withdraw = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entryId, 'draft', f.principal(f.s1)),
          )
          // single reviewers' determinations were once written unsigned; an
          // unsigned one is still not a sitting's
          yield* runSql(sql`
            update entry_recognitions set created_by = null where review_instance_id = ${instanceId}`)
          const unsigned = yield* assessment.getEntry(f.t, entryId, f.principal(f.admin))
          return { before, approved, again, entry, withdraw, unsigned }
        }),
      ),
    )

    expect(result.before.capabilities.canDecide).toBe(true)
    expect(result.before.state).toBe('active')
    expect(result.approved.state).toBe('completed')
    expect(result.approved.outcome).toBe('approved')
    expect(result.approved.events.map((event) => event.kind)).toEqual(['submitted', 'approved'])
    expect(result.approved.events[1]!.comment).toBe('checked against the certificate')
    expect(errorOf<{ _tag: string }>(result.again)?._tag).toBe('ASSESSMENT_REVIEW_CONFLICT')
    expect(result.entry.status).toBe('approved')
    // one judge determined it, and is not taken for a sitting
    expect(result.entry.recognition?.byPanel).toBe(false)
    expect(result.unsigned.recognition?.byPanel).toBe(false)
    expect(refusalOf(result.withdraw)?.reason).toBe('entry-not-withdrawable')
  })

  // An open round the claim no longer stands on - left behind by a path that
  // moved the claim without ending it - must not move the claim when it is
  // judged: the pointer is compared, not only the status.
  it('moves no claim from a round the claim is not standing on', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-orphan')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          yield* runSql(
            sql`update entries set current_review_instance_id = null where id = ${entryId}`,
          )
          const decided = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'approve' },
              f.principal(f.reviewer),
            ),
          )
          const claim = one<{ status: string; current_recognition_id: string | null }>(
            yield* runSql(
              sql`select status, current_recognition_id from entries where id = ${entryId}`,
            ),
          )
          const round = one<{ state: string }>(
            yield* runSql(sql`select state from review_instances where id = ${instanceId}`),
          )
          return { decided, claim, round }
        }),
      ),
    )

    expect(errorOf<{ _tag: string }>(result.decided)?._tag).toBe('ASSESSMENT_REVIEW_CONFLICT')
    expect(result.claim).toEqual({ status: 'in_review', current_recognition_id: null })
    expect(result.round.state).toBe('active')
  })

  it('rejects only with a word, holds advice to the judged evidence, and reopens as a new round', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-reject')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          const fileA = yield* staged(f.t, f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: { files: [fileA] } },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const instanceId = sent.currentReviewInstanceId!

          const wordless = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'reject' },
              reviewer,
            ),
          )
          const fileB = yield* staged(f.t, f.s1)
          const growing = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'reject',
                comment: 'swap the file',
                suggestedPayload: { files: [fileB] },
              },
              reviewer,
            ),
          )
          const advisedApproval = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'approve', suggestedPayload: { files: [fileA] } },
              reviewer,
            ),
          )
          const rejected = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'reject',
              comment: 'date the certificate',
              suggestedPayload: { files: [fileA], hint: 'add the issue date' },
            },
            reviewer,
          )
          const after = yield* assessment.getEntry(f.t, entry.id, s1)

          // advice moved nothing; the student's own next revision does
          const revised = yield* assessment.appendEntryRevision(
            f.t,
            entry.id,
            { payload: { files: [fileA], dated: '2026-05-01' } },
            s1,
          )
          const resent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const round2 = yield* assessment.getReviewInstance(
            f.t,
            resent.currentReviewInstanceId!,
            reviewer,
          )
          const closed = yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            resent.currentReviewInstanceId!,
            { decision: 'approve' },
            reviewer,
          )
          const final = yield* assessment.getEntry(f.t, entry.id, s1)
          return {
            wordless,
            growing,
            advisedApproval,
            rejected,
            after,
            revised,
            round2,
            closed,
            final,
          }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      errorOf<{ issues: readonly { field: string; reason: string }[] }>(exit)?.issues
    expect(issuesOf(result.wordless)).toEqual([{ field: 'comment', reason: 'required' }])
    expect(issuesOf(result.growing)).toEqual([{ field: 'files', reason: 'attachment-not-cited' }])
    expect(issuesOf(result.advisedApproval)).toEqual([
      { field: 'suggestedPayload', reason: 'not-allowed' },
    ])
    expect(result.rejected.outcome).toBe('rejected')
    const rejection = result.rejected.events[1]!
    expect(rejection.kind).toBe('rejected')
    expect(rejection.comment).toBe('date the certificate')
    expect(rejection.suggestedPayload).toMatchObject({ hint: 'add the issue date' })
    expect(result.after.status).toBe('rejected')
    expect(result.after.currentRevision!.revisionNo).toBe(1)
    expect(result.revised.status).toBe('draft')
    expect(result.round2.roundNo).toBe(2)
    expect(result.round2.revision.revisionNo).toBe(2)
    expect(result.closed.outcome).toBe('approved')
    expect(result.final.status).toBe('approved')
  })

  // Advice for the person who filed rides only a rejection that reaches
  // them. A judge standing mid-ladder writes to the judge above instead, so
  // the workbench must not offer them the suggestion grid - it used to, and
  // the refusal came back as a failed rejection naming a field they had no
  // idea they filled.
  it('says whether a rejection here reaches the person who filed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-returns')
          const assessment = yield* Assessment
          // a second duty, so the two escalation rungs are two different
          // people: a rung resolving to somebody who already judged this
          // round is stepped over, which would make the middle the end
          const seniorRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
              values (${f.t}, 'senior', 'Senior', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${seniorRole}, p.id from permissions p
            where p.code = 'assessment.review.process'`)
          const at = (id: string, roleId: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [roleId] },
            quorum: { type: 'any' },
          })
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: [at('class', f.reviewRole)],
            escalation: [at('middle', f.reviewRole), at('top', seniorRole)],
          })
          const senior = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Senior', ${f.studentType}, ${f.classA}) returning id`),
          ).id
          const seniorGrant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${senior}, ${seniorRole}, ${f.classA}, 'self') returning id`),
          ).id
          yield* accept(f.t, g.batch.id, senior, seniorGrant)
          // the middle rung, seated before the round moves: the walk reads
          // who is available at that moment, and a rung whose only holder
          // has already judged is stepped over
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
          const above = f.principal(colleague)
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const round = sent.currentReviewInstanceId!
          const onTheNormalRoute = yield* assessment.getReviewInstance(f.t, round, reviewer)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            round,
            { decision: 'escalate', comment: '请上一级看' },
            reviewer,
          )
          const midLadder = yield* assessment.getReviewInstance(f.t, round, above)
          // and the server is the same answer, which is what the flag is for
          const advised = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              round,
              { decision: 'reject', comment: '不予认定', suggestedPayload: { hint: 'try again' } },
              above,
            ),
          )
          return { onTheNormalRoute, midLadder, advised }
        }),
      ),
    )
    expect(result.onTheNormalRoute.actions.rejectionReturns).toBe(true)
    expect(result.midLadder.chain.route).toBe('escalation')
    expect(result.midLadder.actions.rejectionReturns).toBe(false)
    expect(
      errorOf<{ issues: readonly { field: string; reason: string }[] }>(result.advised)?.issues,
    ).toEqual([{ field: 'suggestedPayload', reason: 'not-allowed' }])
  })

  // Two judges at one step, deciding at the same moment. Whoever the batch
  // lock lets through first is answered; the other one is answering a step
  // the round has already left, and a word taken against a step its author
  // no longer holds must not be able to close the round from there.
  it('answers a word against the step the round stands on when it is written', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-stale-word')
          const assessment = yield* Assessment
          const senior = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'senior-reviewer', 'Senior reviewer', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${senior}, p.id from permissions p
            where p.code = 'assessment.review.process'`)
          const g = yield* runningBatch(f, {
            profile: NO_DOUBTS,
            stages: [
              {
                id: 'class',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
              {
                id: 'senior',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [senior] },
                quorum: { type: 'any' },
              },
            ],
          })
          // a colleague at the first step, and somebody else entirely at the
          // second - so the step the round moves to is one the colleague has
          // no standing at
          const person = (name: string, role: string) =>
            Effect.gen(function* () {
              const id = one<{ id: string }>(
                yield* runSql(sql`
                  insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                  values (${f.t}, ${name}, ${f.studentType}, ${f.classA}) returning id`),
              ).id
              const grant = one<{ id: string }>(
                yield* runSql(sql`
                  insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
                  values (${f.t}, ${id}, ${role}, ${f.classA}, 'self') returning id`),
              ).id
              yield* accept(f.t, g.batch.id, id, grant)
              return id
            })
          const colleague = yield* person('Colleague', f.reviewRole)
          yield* person('Senior', senior)

          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const round = sent.currentReviewInstanceId!
          // both read the round at its first step, then race for the lock
          const [confirmed, refused] = yield* Effect.all(
            [
              Effect.exit(
                decideReviewAtCurrentStage(
                  assessment,
                  f.t,
                  round,
                  { decision: 'approve', comment: '与证书相符' },
                  f.principal(f.reviewer),
                ),
              ),
              Effect.exit(
                decideReviewAtCurrentStage(
                  assessment,
                  f.t,
                  round,
                  { decision: 'reject', comment: '材料不足' },
                  f.principal(colleague),
                ),
              ),
            ],
            { concurrency: 'unbounded' },
          )
          const after = one<{ state: string; outcome: string | null; current_stage_id: string }>(
            yield* runSql(sql`
              select state, outcome, current_stage_id from review_instances where id = ${round}`),
          )
          return { confirmed, refused, after }
        }),
      ),
    )
    // exactly one of the two words lands
    expect([result.confirmed, result.refused].filter((exit) => Exit.isSuccess(exit))).toHaveLength(
      1,
    )
    // and the round is where that one word put it: either handed to the
    // second step and still open, or closed by the refusal - never handed on
    // and then closed from the step it had left
    if (Exit.isSuccess(result.refused)) {
      expect(result.after).toMatchObject({ state: 'completed', outcome: 'rejected' })
    } else {
      expect(result.after).toMatchObject({ state: 'active', current_stage_id: 'senior' })
    }
  })

  // The same race with an ask instead of a word. An ask pauses the round,
  // and while it waits only the reviewer who sent it still holds the round
  // (§32.70) - so an ask taken against a step the round has already left
  // takes the claim out of the next judge's queue in the name of somebody
  // with no standing there, and no member of staff can take it back: the
  // requester alone may cancel, and their reach ended with the step.
  it('refuses an ask taken against the step the round left', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rv-stale-ask')
          const assessment = yield* Assessment
          const senior = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, 'senior-reviewer', 'Senior reviewer', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${senior}, p.id from permissions p
            where p.code = 'assessment.review.process'`)
          const g = yield* runningBatch(f, {
            profile: NO_DOUBTS,
            stages: [
              {
                id: 'class',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
              {
                id: 'senior',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [senior] },
                quorum: { type: 'any' },
              },
            ],
          })
          const person = (name: string, role: string) =>
            Effect.gen(function* () {
              const id = one<{ id: string }>(
                yield* runSql(sql`
                  insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                  values (${f.t}, ${name}, ${f.studentType}, ${f.classA}) returning id`),
              ).id
              const grant = one<{ id: string }>(
                yield* runSql(sql`
                  insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
                  values (${f.t}, ${id}, ${role}, ${f.classA}, 'self') returning id`),
              ).id
              yield* accept(f.t, g.batch.id, id, grant)
              return id
            })
          const colleague = yield* person('Colleague', f.reviewRole)
          yield* person('Senior', senior)

          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const round = sent.currentReviewInstanceId!
          // the confirmation goes first so it holds the batch while the ask
          // reads the round; the ask then wakes up behind a round that moved
          const [confirmed, asked] = yield* Effect.all(
            [
              Effect.exit(
                decideReviewAtCurrentStage(
                  assessment,
                  f.t,
                  round,
                  { decision: 'approve', comment: '与证书相符' },
                  f.principal(f.reviewer),
                ),
              ),
              Effect.exit(
                Effect.gen(function* () {
                  yield* Effect.sleep('20 millis')
                  return yield* requestSupplementAtCurrentStage(
                    assessment,
                    f.t,
                    round,
                    {
                      instructions: '请补交证书原件',
                      requirements: [{ label: '证书原件', kind: 'file', required: true }],
                    },
                    f.principal(colleague),
                  )
                }),
              ),
            ],
            { concurrency: 'unbounded' },
          )
          const after = one<{ state: string; current_stage_id: string }>(
            yield* runSql(sql`
              select state, current_stage_id from review_instances where id = ${round}`),
          )
          const asks = Number(
            one<{ n: string }>(
              yield* runSql(sql`
                select count(*) as n from review_supplement_requests
                where review_instance_id = ${round}`),
            ).n,
          )
          const askedAt = one<{ stage_id: string | null }>(
            yield* runSql(sql`
              select stage_id from review_events
              where review_instance_id = ${round} and kind = 'supplement-requested'`),
          )?.stage_id
          return { confirmed, asked, after, asks, askedAt }
        }),
      ),
    )
    // one of the two lands, never both: an ask and a confirmation are two
    // claims on the same step
    expect([result.confirmed, result.asked].filter((exit) => Exit.isSuccess(exit))).toHaveLength(1)
    if (Exit.isSuccess(result.asked)) {
      // the ask held the step it was taken at, and paused the round there
      expect(result.after).toEqual({ state: 'awaiting_supplement', current_stage_id: 'class' })
      expect(result.askedAt).toBe('class')
    } else {
      // the confirmation handed the round on, and nothing paused it
      expect(result.after).toEqual({ state: 'active', current_stage_id: 'senior' })
      expect(result.asks).toBe(0)
    }
  })
})
