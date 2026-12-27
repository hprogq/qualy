import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PeopleChange } from '@qualy/auth-contract/changes'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { roundsInChange } from '../src/server/people-usage.ts'
import { REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import { ok, run, runningBatch, seed } from './support/round.ts'

// What a change of people means for the rounds under way, said before it is
// done: whose place in a round it reaches, and whose work waits for others.

describe.runIf(postgresAvailable)('rounds under way, as people are changed', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-people-change')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('tell whoever takes part, and what waits for a reviewer who leaves', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('people-change')
        const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
        yield* submitted(f, g, g.p1, f.s1)
        const report = yield* roundsInChange.bind
        const said = (change: PeopleChange, userIds: readonly string[]) =>
          report({ tenantId: f.t, actor: f.principal(f.admin), userIds, change }).pipe(
            Effect.map((effects) => effects.map(({ key, due = false }) => (due ? `${key}!` : key))),
          )
        const type = { kind: 'type', userTypeId: f.studentType, dropRoles: false } as const
        const off = { kind: 'status', status: 'disabled' } as const
        // out of the roster, for only their work to be told of
        yield* runSql(sql`
          update batch_participants set status = 'excluded'
           where tenant_id = ${f.t} and user_id = ${f.reviewer}`)
        const told = {
          move: yield* said({ kind: 'move', unitId: f.root, dropRoles: false }, [f.s1, f.s2]),
          typeHere: yield* said({ ...type, unitId: null }, [f.s1]),
          typeElsewhere: yield* said({ ...type, unitId: f.root }, [f.s1]),
          off: yield* said(off, [f.s1]),
          on: yield* said({ kind: 'status', status: 'active' }, [f.s1]),
          gone: yield* said({ kind: 'delete' }, [f.s1]),
          reviewerMoves: yield* said({ kind: 'move', unitId: f.root, dropRoles: false }, [
            f.reviewer,
          ]),
          reviewerLeaves: yield* said(off, [f.reviewer]),
          together: yield* said({ kind: 'delete' }, [f.reviewer, f.s1]),
        }
        // a round that is over notices nobody
        yield* runSql(sql`
          update assessment_batches set status = 'archived' where id = ${g.batch.id}`)
        return { ...told, over: yield* said({ kind: 'delete' }, [f.reviewer, f.s1]) }
      }),
    )
    expect(ok(exit)).toEqual({
      move: ['assessment/rounds'],
      typeHere: [],
      typeElsewhere: ['assessment/rounds'],
      off: ['assessment/rounds'],
      on: [],
      gone: ['assessment/rounds'],
      reviewerMoves: [],
      reviewerLeaves: ['assessment/reviews!'],
      together: ['assessment/rounds', 'assessment/reviews!'],
      over: [],
    })
  })
})
