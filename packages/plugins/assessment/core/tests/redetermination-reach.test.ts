import { determined, decideReviewAtCurrentStage } from './support/round.ts'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Assessment } from '../src/server/index.ts'
import { twoFactScoring } from './support/catalogs.ts'
import { appointStaff } from './support/correction.ts'
import { recordItem } from './support/administrative.ts'
import { errorOf, GATED, ok, one, run, runningBatch, seed } from './support/round.ts'

// What re-determining reads (ruling of 2026-09-25 #33): the power to change
// a result carries the least reading it takes to exercise it - the
// accounts, claims and histories of the people the holder's accepted
// authority covers - without administering the roster, and nothing of
// anybody else's.

const OPEN = [...GATED, 'assessment.review.process']

/** the results roster as this reader reads it: the people they may open */
const accounts = (tenantId: string, batchId: string, as: Principal) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    return (yield* assessment.listParticipantAccounts(
      tenantId,
      batchId,
      { filter: {}, order: 'name', page: 1, limit: 50 },
      as,
    )).rows
  })

describe.runIf(postgresAvailable)('what re-determining reads', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-redetermination-reach')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('opens the accounts it covers, and re-determines there, with no roster authority', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rr-reach')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: OPEN, scoring: twoFactScoring })
          // the inspection group over the student's class, and nothing else
          const inspector = yield* appointStaff(f, g.batch.id, {
            name: 'Inspector',
            at: f.classA,
            codes: ['assessment.entry.redetermine'],
          })
          const as = f.principal(inspector.who)
          const owner = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            owner,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', owner)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            {
              decision: 'approve',
              recognition: { values: determined(g.item, { level: 'provincial', ordinal: 2 }) },
            },
            f.principal(f.reviewer),
          )

          const batch = yield* assessment.getBatch(f.t, g.batch.id, as)
          const roster = yield* accounts(f.t, g.batch.id, as)
          // the record page's roster is recording's, which this is not
          const recordRoster = yield* Effect.exit(
            assessment.listParticipants(f.t, g.batch.id, { limit: 50 }, as),
          )
          const person = yield* assessment.getParticipant(f.t, g.batch.id, g.p1, as)
          const account = yield* assessment.getParticipantResult(f.t, g.batch.id, g.p1, as)
          const claims = yield* assessment.listParticipantEntries(f.t, g.batch.id, g.p1, {}, as)
          const detail = yield* assessment.getEntry(f.t, entry.id, as)
          const history = yield* assessment.getEntryHistory(f.t, entry.id, as)
          // and out of reach: the student in the other college
          const farPerson = yield* Effect.exit(assessment.getParticipant(f.t, g.batch.id, g.p3, as))
          const farAccount = yield* Effect.exit(
            assessment.getParticipantResult(f.t, g.batch.id, g.p3, as),
          )
          const farClaims = yield* Effect.exit(
            assessment.listParticipantEntries(f.t, g.batch.id, g.p3, {}, as),
          )
          // an id naming nobody gets the same answer as one out of reach
          const nobody = yield* Effect.exit(
            assessment.getParticipantResult(
              f.t,
              g.batch.id,
              '01a0b900-0000-7000-8000-00000000dead',
              as,
            ),
          )
          const redetermined = yield* assessment.redetermineEntry(
            f.t,
            entry.id,
            { decision: 'reject', reason: '材料与事实不符' },
            as,
          )
          const status = one<{ status: string }>(
            yield* runSql(sql`select status from entries where id = ${entry.id}`),
          ).status
          // the participant is told the result was re-made
          const told = (yield* assessment.listMyActivity(
            f.t,
            g.batch.id,
            { perspective: 'participant' },
            owner,
          )).items.map((row) => row.kind)
          return {
            capabilities: batch.capabilities,
            roster: roster.map((row) => row.id),
            recordRoster,
            p2: g.p2,
            p3: g.p3,
            person: person.participant.id,
            personClaims: person.claims,
            accountLines: account.lines.length,
            claims: claims.entries.map((row) => row.entry.id),
            detail: detail.id,
            history: history.rounds.length,
            farPerson,
            farAccount,
            farClaims,
            nobody,
            redetermined,
            status,
            told,
            entryId: entry.id,
            p1: g.p1,
          }
        }),
      ),
    )
    expect(result.capabilities).toEqual(
      expect.objectContaining({ manage: false, redetermine: true }),
    )
    // the people the authority covers, and no others
    expect(result.roster).toEqual(expect.arrayContaining([result.p1, result.p2]))
    expect(result.roster).not.toContain(result.p3)
    expect(errorOf<{ _tag: string }>(result.recordRoster)?._tag).toBe('ACCESS_DENIED')
    expect(result.person).toBe(result.p1)
    expect(result.personClaims).toBe(true)
    expect(result.accountLines).toBeGreaterThan(0)
    expect(result.claims).toEqual([result.entryId])
    expect(result.detail).toBe(result.entryId)
    expect(result.history).toBeGreaterThan(0)
    const refusals: readonly Exit.Exit<unknown, unknown>[] = [
      result.farPerson,
      result.farAccount,
      result.farClaims,
      result.nobody,
    ]
    for (const refused of refusals) {
      expect(Exit.isFailure(refused)).toBe(true)
      expect(errorOf<{ _tag: string }>(refused)?._tag).toBe('ACCESS_DENIED')
    }
    expect(result.status).toBe('rejected')
    expect(result.told).toContain('approval-revoked')
  })

  // Recording on somebody reads their account (2026-09-28, assessment-design
  // §30 #12) - every line and amount, the total is the account's - and none
  // of their claims (ruling of 2026-09-29): listing them has no task behind
  // it, and recording is a power to write. No line names a claim, neither in
  // its provenance nor in its id. The office's own record still opens by
  // itself, which is how the record page reads it.
  it('opens to a recorder the accounts it covers, with none of the claims in them', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rr-recorder')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: OPEN, scoring: twoFactScoring })
          const owner = f.principal(f.s1)
          const filed = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            owner,
          )
          const sent = yield* assessment.setEntryStatus(f.t, filed.id, 'in_review', owner)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            {
              decision: 'approve',
              recognition: { values: determined(g.item, { level: 'provincial', ordinal: 2 }) },
            },
            f.principal(f.reviewer),
          )
          const deduction = yield* recordItem(f, g.batch.id)
          const recorded = yield* assessment.createEntry(
            f.t,
            { itemId: deduction.id, participantId: g.p1, payload: {}, note: '校发〔2026〕9 号' },
            f.principal(f.recorder),
          )
          const as = f.principal(f.recorder)
          const batch = yield* assessment.getBatch(f.t, g.batch.id, as)
          const roster = yield* accounts(f.t, g.batch.id, as)
          const recordRoster = yield* assessment.listParticipants(
            f.t,
            g.batch.id,
            { limit: 50 },
            as,
          )
          const person = yield* assessment.getParticipant(f.t, g.batch.id, g.p1, as)
          const account = yield* assessment.getParticipantResult(f.t, g.batch.id, g.p1, as)
          const whole = yield* assessment.getParticipantResult(
            f.t,
            g.batch.id,
            g.p1,
            f.principal(f.admin),
          )
          const claims = yield* Effect.exit(
            assessment.listParticipantEntries(f.t, g.batch.id, g.p1, {}, as),
          )
          const ownClaim = yield* Effect.exit(assessment.getEntry(f.t, filed.id, as))
          const officeRecord = yield* assessment.getEntry(f.t, recorded.id, as)
          const farAccount = yield* Effect.exit(
            assessment.getParticipantResult(f.t, g.batch.id, g.p3, as),
          )
          return {
            capabilities: batch.capabilities,
            roster: roster.map((row) => row.id),
            recordRoster: recordRoster.map((row) => row.id),
            person: person.participant.id,
            personClaims: person.claims,
            account,
            whole,
            claims,
            ownClaim,
            officeRecord: officeRecord.id,
            farAccount,
            filed: filed.id,
            recorded: recorded.id,
            p1: g.p1,
            p3: g.p3,
          }
        }),
      ),
    )
    expect(result.capabilities).toEqual(
      expect.objectContaining({ record: true, manage: false, redetermine: false }),
    )
    expect(result.roster).toContain(result.p1)
    expect(result.roster).not.toContain(result.p3)
    expect(result.recordRoster).toContain(result.p1)
    expect(result.person).toBe(result.p1)
    expect(result.personClaims).toBe(false)
    // the account is the account: the same total and the same lines
    expect(result.account.total).toBe(result.whole.total)
    expect(result.account.lines.map((line) => line.value)).toEqual(
      result.whole.lines.map((line) => line.value),
    )
    // both claims are on the whole account, and neither is in the
    // recorder's - their lines are named by their place instead
    expect(JSON.stringify(result.whole)).toContain(result.filed)
    expect(JSON.stringify(result.whole)).toContain(result.recorded)
    expect(JSON.stringify(result.account)).not.toContain(result.filed)
    expect(JSON.stringify(result.account)).not.toContain(result.recorded)
    expect(result.account.lines.some((line) => line.lineId.startsWith('line:'))).toBe(true)
    expect(errorOf<{ _tag: string }>(result.claims)?._tag).toBe('ACCESS_DENIED')
    // a claim a reader may not open reads as no such claim (`mayReadEntry`)
    expect(errorOf<{ _tag: string }>(result.ownClaim)?._tag).toBe('ASSESSMENT_ENTRY_NOT_FOUND')
    expect(result.officeRecord).toBe(result.recorded)
    expect(errorOf<{ _tag: string }>(result.farAccount)?._tag).toBe('ACCESS_DENIED')
  })

  it('reads no accounts for somebody holding neither door', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rr-none')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: OPEN })
          const reviewer = f.principal(f.reviewer)
          const batch = yield* assessment.getBatch(f.t, g.batch.id, reviewer)
          const roster = yield* Effect.exit(
            assessment.listParticipants(f.t, g.batch.id, { limit: 50 }, reviewer),
          )
          const account = yield* Effect.exit(
            assessment.getParticipantResult(f.t, g.batch.id, g.p1, reviewer),
          )
          return { capabilities: batch.capabilities, roster, account }
        }),
      ),
    )
    expect(result.capabilities).toEqual(
      expect.objectContaining({ manage: false, redetermine: false }),
    )
    expect(errorOf<{ _tag: string }>(result.roster)?._tag).toBe('ACCESS_DENIED')
    expect(errorOf<{ _tag: string }>(result.account)?._tag).toBe('ACCESS_DENIED')
  })
})
