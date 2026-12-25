import { sql } from 'kysely'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { topGroups } from '../src/scoring/standings.ts'
import { Assessment } from '../src/server/index.ts'
import { probeGrantTest, unaskedScoring } from './support/catalogs.ts'
import { rewritableHistory } from './support/history.ts'
import { contestRound, LEVEL_SLOT } from './support/round-claims.ts'
import { breakGrant, ok, one, run, runningBatch, seed } from './support/round.ts'

// What everybody on a roster comes to at once: the same as each of their
// accounts says, brought up to date by what the round's own notes say
// changed, and left unsaid for whoever a rule cannot be reached for.

const group = (id: string, over: { parent?: string; order?: number; cap?: string } = {}) => ({
  id,
  name: id,
  parentGroupId: over.parent ?? null,
  sortOrder: over.order ?? 0,
  cap: over.cap ?? null,
})

describe('the groups a round’s points are told by', () => {
  it('are those nothing stands above, in the round’s own order', () => {
    const groups = [
      group('b', { order: 2 }),
      group('a', { order: 1 }),
      group('a1', { parent: 'a' }),
    ]
    expect(topGroups(groups, new Set(['a1', 'b'])).map(({ id }) => id)).toEqual(['a', 'b'])
  })

  it('are the ones inside the group that holds the round together, where there is one', () => {
    const groups = [
      group('all', { cap: '100' }),
      group('x', { parent: 'all', order: 2 }),
      group('y', { parent: 'all', order: 1 }),
    ]
    expect(topGroups(groups, new Set(['x', 'y'])).map(({ id }) => id)).toEqual(['y', 'x'])
    // a round of one group has its total and nothing else to say
    expect(topGroups([group('all')], new Set(['all']))).toEqual([])
  })

  it('leave out a group nothing is asked in', () => {
    const groups = [group('a'), group('b', { order: 1 }), group('c', { order: 2 })]
    expect(topGroups(groups, new Set(['a', 'c'])).map(({ id }) => id)).toEqual(['a', 'c'])
  })
})

describe.runIf(postgresAvailable)('what everybody comes to', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-roster-standings')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is what each of their accounts says, whatever was decided a moment ago', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claim, pass } = yield* contestRound('standings-follow')
          const admin = f.principal(f.admin)
          const people = [g.p1, g.p2, g.p3]
          const totals = Effect.gen(function* () {
            const { items, scoring } = yield* assessment.listRoster(f.t, g.batch.id, {}, admin)
            const accounts = yield* Effect.forEach(people, (id) =>
              assessment.getParticipantResult(f.t, g.batch.id, id, admin),
            )
            return {
              scoring,
              listed: people.map(
                (id) => items.find(({ participantId }) => participantId === id)?.total ?? null,
              ),
              own: accounts.map(({ total }) => total),
            }
          })
          const before = yield* totals
          const one = yield* claim(g.p1, {
            name: 'Alpha',
            [LEVEL_SLOT]: 'national',
            held: '2026-04-01',
          })
          const filed = yield* totals
          yield* pass(one.instanceId, { level: 'national', ordinal: 1 })
          const passed = yield* totals
          // the rule itself: everybody's
          yield* runSql(sql`update score_groups set cap = 0.5 where batch_id = ${g.batch.id}`)
          const capped = yield* totals
          // and somebody who leaves is no longer among them
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p1] } },
            admin,
          )
          const left = yield* assessment.listRoster(f.t, g.batch.id, {}, admin)
          return { before, filed, passed, capped, left: left.items.map((row) => row.name) }
        }),
      ),
    )
    for (const moment of [told.before, told.filed, told.passed, told.capped]) {
      expect(moment.scoring).toBe(false)
      expect(moment.listed).toEqual(moment.own)
    }
    // handing in counts for nothing, a pass does, and a limit holds everybody
    expect(told.filed.listed).toEqual(told.before.listed)
    expect(Number(told.passed.listed[0])).toBeGreaterThan(Number(told.filed.listed[0]))
    expect(Number(told.capped.listed[0])).toBe(0.5)
    expect(told.left).not.toContain('Zhang San')
  })

  it('is left unsaid while a rule cannot be reached, and nobody is left out for it', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standings-outage')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f)
          const admin = f.principal(f.admin)
          const groups = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const item = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'constant',
              title: 'Granted',
              scoreGroupId: groups.groups[0]!.id,
              maxEntries: null,
              config: {
                entryChannels: [] as const,
                formConfig: {},
                scoringConfig: unaskedScoring({
                  ref: probeGrantTest.ref,
                  config: { amount: '1.00' },
                }),
                reviewPolicy: { mode: 'none' },
              },
            },
            admin,
          )
          yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
          yield* breakGrant(item.id, 'unavailable')
          const page = yield* assessment.listRoster(f.t, g.batch.id, { sort: '-total' }, admin)
          const member = one<{ n: string }>(
            yield* runSql(sql`select count(*) as n from batch_participants
                               where batch_id = ${g.batch.id} and status = 'active'`),
          )
          return { page, members: Number(member.n) }
        }),
      ),
    )
    expect(told.page.total).toBe(told.members)
    expect(told.page.items.map(({ total }) => total)).toEqual(told.page.items.map(() => null))
    expect(told.page.facts.find(({ column }) => column === 'total')).toMatchObject({
      filled: 0,
      blank: told.members,
    })
  })
})
