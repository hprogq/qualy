import { sql } from 'kysely'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { groupColumn } from '../src/roster/progress.ts'
import type { RosterRequest } from '../src/roster/reading.ts'
import { Assessment } from '../src/server/index.ts'
import { appointStaff } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound } from './support/round-claims.ts'
import { errorOf, ok, one, run, seed } from './support/round.ts'

// The people of a round as a table: whom it lists to whom, what each line
// says, and what it can be narrowed to and put in order by.

const names = (page: { readonly items: readonly { readonly name: string }[] }) =>
  page.items.map(({ name }) => name)

/** a round with claims in every state, and a reader of its roster */
const table = (slug: string) =>
  Effect.gen(function* () {
    const round = yield* filledRound(slug)
    const { f, g, assessment } = round
    const list = (request: RosterRequest = {}, as = f.principal(f.admin)) =>
      assessment.listRoster(f.t, g.batch.id, request, as)
    return { ...round, list }
  })

describe.runIf(postgresAvailable)('the people on a roster', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-roster-table')
    // the round is set up by writing its question's form over
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('says of everybody where they stand, how far their claims have got and what they come to', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, list } = yield* table('people-lines')
          const page = yield* list()
          const accounts = yield* Effect.forEach([g.p1, g.p2, g.p3], (id) =>
            assessment.getParticipantResult(f.t, g.batch.id, id, f.principal(f.admin)),
          )
          return {
            g,
            page,
            contents: yield* assessment.getRoster(f.t, g.batch.id, f.principal(f.admin)),
            totals: accounts.map(({ total }) => total),
          }
        }),
      ),
    )
    const { page, g, contents } = told
    const of = (id: string) => page.items.find(({ participantId }) => participantId === id)!
    // down the units as they are read, and by number within one: whoever has none stands last
    expect(names(page)).toEqual(['Admin', 'Recorder', 'Zhang San', 'Li Si', 'Reviewer', 'Wang Wu'])
    expect(page).toMatchObject({ total: 6, page: 1, pageSize: 50, scoring: false, missing: [] })
    expect(page.scoredAt).not.toBeNull()
    // the same total as each of their accounts says
    expect([g.p1, g.p2, g.p3].map((id) => of(id).total)).toEqual(told.totals)
    expect(Number(of(g.p2).total)).toBeGreaterThan(Number(of(g.p1).total))
    // a draft and a claim taken back are their owner's business
    expect(of(g.p1).claims).toEqual({
      all: 3,
      stuck: 0,
      owner: 0,
      review: 1,
      refused: 1,
      settled: 1,
    })
    expect(of(g.p2).claims).toMatchObject({ all: 2, owner: 1, settled: 1 })
    expect(of(g.p2).dueAt).not.toBeNull()
    expect(of(g.p1).waitingSince).not.toBeNull()
    expect(of(g.p3).claims).toMatchObject({ all: 1, stuck: 1 })
    const states = page.facts.find(({ column }) => column === 'state')!
    expect(new Map(states.values.map(({ key, many }) => [key, many]))).toEqual(
      new Map([
        ['none', 3],
        ['review', 1],
        ['owner', 1],
        ['stuck', 1],
      ]),
    )
    expect(contents).toMatchObject({ begun: true, people: 6 })
    expect(contents.types).toEqual([{ id: expect.any(String), name: 'Student', many: 6 }])
    expect(contents.units.map(({ name, many, within }) => [name, many, within])).toEqual([
      ['Root', 1, 6],
      ['College A', 1, 4],
      ['Class A1', 3, 3],
      ['College B', 0, 1],
      ['Class B1', 1, 1],
    ])
  })

  it('is narrowed by what each column holds, and put in order by any of them', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, list } = yield* table('people-narrow')
          const unit = (name: string) =>
            Effect.map(
              runSql(sql`select id from org_nodes where tenant_id = ${f.t} and name = ${name}`),
              (rows) => one<{ id: string }>(rows).id,
            )
          const collegeA = yield* unit('College A')
          const only = (filter: Record<string, unknown>) => ({ filter: JSON.stringify(filter) })
          const all = yield* list()
          const [group] = all.groups
          return {
            urgent: yield* list({ sort: 'state' }),
            best: yield* list({ sort: '-total' }),
            stuck: yield* list(only({ state: ['stuck', 'owner'] })),
            scored: yield* list(only({ total: { from: 0.01, to: null } })),
            grouped:
              group === undefined
                ? null
                : yield* list({ sort: `-${groupColumn(group.id)}`, limit: '1' }),
            college: yield* list({ unitId: collegeA }),
            nowhere: yield* list({ unitId: '01900000-0000-7000-8000-000000000000' }),
            unitWords: yield* list({ search: 'college a' }),
            numbered: yield* list({ search: '2302' }),
            focused: yield* list({ sort: '-total', limit: '1', focus: g.p1 }),
            unusable: yield* Effect.exit(list({ filter: 'not json' })),
          }
        }),
      ),
    )
    // what nobody can judge calls first, then what waits for its owner, then for a reviewer
    expect(names(told.urgent).slice(0, 3)).toEqual(['Wang Wu', 'Li Si', 'Zhang San'])
    expect(names(told.best).slice(0, 2)).toEqual(['Li Si', 'Zhang San'])
    expect(names(told.stuck)).toEqual(['Li Si', 'Wang Wu'])
    // the column narrowed still says what else could be chosen in it
    expect(told.stuck.facts.find(({ column }) => column === 'state')!.values).toHaveLength(4)
    expect(names(told.scored)).toEqual(['Zhang San', 'Li Si'])
    if (told.grouped !== null) expect(names(told.grouped)).toEqual(['Li Si'])
    // a unit is everybody in it and below it; what else may be chosen does not go away
    expect(names(told.college)).toEqual(['Recorder', 'Zhang San', 'Li Si', 'Reviewer'])
    expect(told.college.units.find(({ name }) => name === 'Class B1')?.many).toBe(1)
    expect(told.nowhere.total).toBe(0)
    expect(names(told.unitWords)).toEqual(['Recorder', 'Zhang San', 'Li Si', 'Reviewer'])
    expect(names(told.numbered)).toEqual(['Li Si'])
    expect(told.focused).toMatchObject({ page: 2, at: { place: 2 } })
    expect(names(told.focused)).toEqual(['Zhang San'])
    expect(errorOf<{ _tag: string }>(told.unusable)?._tag).toBe('BAD_REQUEST')
  })

  it('puts whoever is called exactly what is looked for first', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, list } = yield* table('people-exact')
          yield* runSql(sql`update users set display_name = case id
              when ${f.s3} then 'Li' else display_name end where tenant_id = ${f.t}`)
          return yield* list({ search: 'Li' })
        }),
      ),
    )
    expect(names(told)).toEqual(['Li', 'Li Si'])
  })

  it('finds people by a list of numbers, and says as much of the others as the reader may know', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, list } = yield* table('people-numbers')
          const admin = f.principal(f.admin)
          yield* runSql(sql`
            insert into users (tenant_id, display_name, business_no, user_type_id, primary_org_node_id)
            values (${f.t}, 'Newcomer', '2399', ${f.studentType}, ${f.classA})`)
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p3] }, reason: 'on leave' },
            admin,
          )
          const reader = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: f.classA,
            codes: ['assessment.entry.read-all'],
          })
          const numbers = ['2302', '0000', '2401', '2301', '2399']
          return {
            whole: yield* list({ numbers }),
            part: yield* list({ numbers }, f.principal(reader.who)),
          }
        }),
      ),
    )
    expect(names(told.whole)).toEqual(['Zhang San', 'Li Si'])
    // in the order they were given
    expect(told.whole.missing).toEqual([
      { number: '0000', name: null, removedAt: null, unitName: null },
      { number: '2401', name: 'Wang Wu', removedAt: expect.any(Number), unitName: null },
      { number: '2399', name: 'Newcomer', removedAt: null, unitName: 'Class A1' },
    ])
    // one beyond the reader is not told from one that does not exist
    expect(names(told.part)).toEqual(['Zhang San', 'Li Si'])
    expect(told.part.missing).toEqual(
      ['0000', '2401', '2399'].map((number) => ({
        number,
        name: null,
        removedAt: null,
        unitName: null,
      })),
    )
  })

  it('shows each reader the people their authority covers, and nobody else', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, list } = yield* table('people-reach')
          const inspector = yield* appointStaff(f, g.batch.id, {
            name: 'Inspector',
            at: f.classA,
            codes: ['assessment.entry.redetermine'],
          })
          const as = f.principal(inspector.who)
          return {
            g,
            covered: yield* list({}, as),
            contents: yield* assessment.getRoster(f.t, g.batch.id, as),
            beside: yield* assessment.countBesideRoster(f.t, g.batch.id, {}, as),
            recorder: yield* list({}, f.principal(f.recorder)),
            student: yield* Effect.exit(list({}, f.principal(f.s1))),
            far: yield* Effect.exit(assessment.getParticipant(f.t, g.batch.id, g.p3, as)),
            // somebody the list does not hold leaves the page as it was asked for
            focused: yield* list({ limit: '1', page: '2', focus: g.p3 }, as),
          }
        }),
      ),
    )
    expect(names(told.covered)).toEqual(['Zhang San', 'Li Si', 'Reviewer'])
    expect(told.contents.people).toBe(3)
    // what the organization changed is for whoever runs the round
    expect(told.beside).toEqual({ moved: null, removed: 0 })
    expect(names(told.recorder)).toEqual(['Recorder', 'Zhang San', 'Li Si', 'Reviewer'])
    expect(errorOf<{ _tag: string }>(told.student)?._tag).toBe('ACCESS_DENIED')
    expect(errorOf<{ _tag: string }>(told.far)?._tag).toBe('ACCESS_DENIED')
    expect(names(told.focused)).toEqual(['Li Si'])
    expect(told.focused.at).toBeNull()
  })

  it('has nothing to say of claims and points before anybody could file any', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('people-early')
          const assessment = yield* Assessment
          const batch = yield* assessment.createBatch(
            f.t,
            {
              name: 'Round',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.classA], userTypeIds: [f.studentType] },
            },
            f.principal(f.admin),
          )
          return {
            contents: yield* assessment.getRoster(f.t, batch.id, f.principal(f.admin)),
            page: yield* assessment.listRoster(f.t, batch.id, {}, f.principal(f.admin)),
          }
        }),
      ),
    )
    expect(told.contents).toMatchObject({ begun: false, people: 3 })
    expect(told.page.total).toBe(3)
    expect(told.page.groups).toEqual([])
  })
})
