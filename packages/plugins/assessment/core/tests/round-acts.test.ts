import { Effect } from 'effect'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { appointStaff, collegeOf } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound } from './support/round-claims.ts'
import { determined, errorOf, ok, run, THREE_DAYS } from './support/round.ts'

// What everybody did with the claims of a round, for whoever answers for it
// (§32.123 ③): judgments, asks, claims handed back and determined anew.

describe.runIf(postgresAvailable)('the acts of review of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-round-acts')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('tells each act with who did it, at which step, what it changed and how long it took', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('acts-all')
          const admin = f.principal(f.admin)
          // the office: one handed back, one determined anew, one no longer recognised
          yield* assessment.interveneOnEntry(
            f.t,
            claims.waiting.entryId,
            { kind: 'return-for-revision', reason: 'the form changed', within: THREE_DAYS },
            admin,
          )
          const inspector = yield* appointStaff(f, g.batch.id, {
            name: 'Inspector',
            at: yield* collegeOf(f),
            codes: ['assessment.entry.redetermine'],
          })
          const again = f.principal(inspector.who)
          yield* assessment.redetermineEntry(
            f.t,
            claims.moved.entryId,
            {
              decision: 'approve',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 2 }) },
              reason: 'the certificate was misread',
            },
            again,
          )
          yield* assessment.redetermineEntry(
            f.t,
            claims.passed.entryId,
            { decision: 'reject', reason: 'not this year' },
            again,
          )
          const list = (request: object = {}, who = f.admin) =>
            assessment.listRoundActs(f.t, g.batch.id, request, 'en-US', f.principal(who))
          const all = yield* list({ sort: 'done' })
          return {
            f,
            claims,
            all,
            anew: yield* list({ filter: '{"verdict":["anew"]}' }),
            by: yield* list({ filter: JSON.stringify({ by: [f.reviewer] }), search: 'blurry' }),
            person: yield* list({ people: [g.p2] }),
            later: yield* list({ since: Date.now() + 60_000 }),
            inspected: yield* list({}, inspector.who),
            student: yield* Effect.exit(list({}, f.s1)),
          }
        }),
      ),
    )
    const { all, f, claims } = result
    expect(all.items.map(({ verdict, entryId }) => [verdict, entryId])).toEqual([
      ['pass', claims.moved.entryId],
      ['pass', claims.passed.entryId],
      ['refuse', claims.refused.entryId],
      ['ask', claims.asked.entryId],
      ['back', claims.waiting.entryId],
      ['anew', claims.moved.entryId],
      ['anew', claims.passed.entryId],
    ])
    const [passed, plain, refused, asked, back, corrected, revoked] = all.items
    expect(passed).toMatchObject({
      by: { id: f.reviewer, name: 'Reviewer' },
      step: { label: null, nodeName: 'Class A1', roleNames: ['Class reviewer'] },
      participantName: 'Zhang San',
      name: [{ label: null, value: 'Alpha cup' }, { value: 'National' }, { value: '2026-04-01' }],
      comment: null,
      took: expect.any(Number) as number,
    })
    // only what was changed is told: the place was nobody's to change
    expect(passed!.change?.fields).toHaveLength(1)
    const [level] = passed!.change!.fields
    expect([passed!.change!.was[level!.id], passed!.change!.is[level!.id]]).toEqual([
      'national',
      'provincial',
    ])
    expect(plain!.change).toBeNull()
    expect(refused).toMatchObject({ comment: 'too blurry', change: null })
    expect(asked).toMatchObject({
      comment: 'the other side, please',
      step: { nodeName: 'Class A1' },
    })
    expect(back).toMatchObject({
      by: { id: f.admin },
      comment: 'the form changed',
      step: null,
      took: null,
    })
    expect(corrected).toMatchObject({
      by: { name: 'Inspector' },
      comment: 'the certificate was misread',
      change: { turned: null },
    })
    expect(corrected!.change!.was[level!.id]).toBe('provincial')
    expect(corrected!.change!.is[level!.id]).toBe('national')
    expect(revoked!.change).toMatchObject({ turned: 'refused', fields: [] })

    expect(result.anew.total).toBe(2)
    expect(result.by.items.map(({ verdict }) => verdict)).toEqual(['refuse'])
    expect(result.person.items).toHaveLength(3)
    expect(result.later.total).toBe(0)
    // whoever acted is named, whatever the list is narrowed to
    expect(result.later.doers.map(({ name, many }) => [name, many])).toEqual([
      ['Reviewer', 4],
      ['Inspector', 2],
      ['Admin', 1],
    ])
    expect(result.inspected.total).toBe(7)
    expect(errorOf<{ _tag: string }>(result.student)?._tag).toBe('ACCESS_DENIED')
  })

  it('keeps from a reader what was done with their own claims', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment } = yield* filledRound('acts-own')
          // a participant of the round who may also read all of its claims
          yield* appointStaff(f, g.batch.id, {
            name: 'Reading student',
            at: yield* collegeOf(f),
            codes: ['assessment.entry.read-all'],
            who: f.s1,
          })
          const page = yield* assessment.listRoundActs(
            f.t,
            g.batch.id,
            {},
            'en-US',
            f.principal(f.s1),
          )
          const contents = yield* assessment.getClaimContents(
            f.t,
            g.batch.id,
            {},
            f.principal(f.s1),
          )
          return { names: page.items.map(({ participantName }) => participantName), contents }
        }),
      ),
    )
    expect(result.names).toEqual(['Li Si', 'Li Si'])
    expect(result.contents.acts).toBe(2)
  })
})
