import { sql } from 'kysely'
import { Effect } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { appointStaff, collegeOf } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound, LEVEL } from './support/round-claims.ts'
import { errorOf, ok, run } from './support/round.ts'

// Every claim of a round, for whoever answers for them: how each stands, what
// it was determined as beside what was filed, and whose they are to read.

describe.runIf(postgresAvailable)('the claims of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-round-claims')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('lists what was handed in, each as it stands, and nothing of a draft', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('claims-list')
          const admin = f.principal(f.admin)
          const list = (request: object = {}) =>
            assessment.listClaims(
              f.t,
              g.batch.id,
              { itemId: g.item.id, ...request },
              'en-US',
              admin,
            )
          return {
            claims,
            item: g.item.id,
            contents: yield* assessment.getClaimContents(f.t, g.batch.id, {}, admin),
            page: yield* list(),
            byState: yield* list({ sort: 'state' }),
            byWaiting: yield* list({ sort: 'waits' }),
            moved: yield* list({ filter: JSON.stringify({ [`moved:${LEVEL}`]: ['yes'] }) }),
            provincial: yield* list({ filter: JSON.stringify({ [LEVEL]: ['provincial'] }) }),
            filed: yield* list({ basis: 'filed', columns: '*' }),
            few: yield* list({ columns: 'field:held' }),
          }
        }),
      ),
    )
    const { claims, page } = result
    expect(result.contents).toEqual({
      items: [{ itemId: result.item, all: 6, review: 2 }],
      acts: 4,
      people: [],
    })
    // every field the form has, and after them what only a reviewer says
    expect(
      page.fields.map(({ key, judged, staff }) => [
        key.replace(/^staff:.*/, 'staff'),
        judged.length > 0,
        staff,
      ]),
    ).toEqual([
      ['field:name', false, false],
      [LEVEL, true, false],
      ['field:held', false, false],
      ['field:proof', false, false],
      ['staff', true, true],
    ])
    expect(page.total).toBe(6)
    const of = (entryId: string) => page.items.find((line) => line.entryId === entryId)!
    expect(of(claims.moved.entryId)).toMatchObject({
      state: 'settled',
      participantName: 'Zhang San',
      businessNo: '2301',
      unitName: 'Class A1',
      cells: { [LEVEL]: 'provincial', 'field:name': 'Alpha cup' },
      was: { [LEVEL]: 'national' },
      recorded: false,
      decidedAt: expect.any(Number) as number,
      corrections: { returnForRevision: { state: 'available' } },
    })
    expect(of(claims.moved.entryId).worth).not.toBeNull()
    expect(of(claims.passed.entryId).was).toEqual({})
    expect(of(claims.refused.entryId)).toMatchObject({
      state: 'refused',
      reason: expect.any(String) as string,
      worth: null,
    })
    expect(of(claims.asked.entryId)).toMatchObject({
      state: 'owner',
      wants: 'supplement',
      dueAt: expect.any(Number) as number,
    })
    expect(of(claims.waiting.entryId)).toMatchObject({
      state: 'review',
      done: 0,
      total: 1,
      waitingSince: expect.any(Number) as number,
    })
    expect(of(claims.stuck.entryId)).toMatchObject({ state: 'stuck', unitName: 'Class B1' })
    // what calls for the office first stands first
    expect(result.byState.items.map(({ state }) => state)).toEqual([
      'stuck',
      'owner',
      'review',
      'refused',
      'settled',
      'settled',
    ])
    // the two that wait for a reviewer, longest first, and nobody waits for the others
    const waits = result.byWaiting.items.map(({ waitingSince }) => waitingSince)
    expect(waits.slice(0, 2)).toEqual(
      [claims.waiting, claims.stuck]
        .map(({ entryId }) => of(entryId).waitingSince!)
        .toSorted((a, b) => a - b),
    )
    expect(waits.slice(2)).toEqual([null, null, null, null])
    expect(result.moved.items.map(({ entryId }) => entryId)).toEqual([claims.moved.entryId])
    // a field says what was determined where it was, and is narrowed by that
    expect(result.provincial.items.map(({ entryId }) => entryId).toSorted()).toEqual(
      [claims.moved, claims.refused, claims.asked, claims.stuck]
        .map(({ entryId }) => entryId)
        .toSorted(),
    )
    const level = (one: typeof page) => one.facts.find(({ column }) => column === LEVEL)!
    expect(level(page).values).toEqual([
      { key: 'provincial', many: 4 },
      { key: 'national', many: 2 },
    ])
    expect(level(result.filed).values).toEqual([
      { key: 'national', many: 3 },
      { key: 'provincial', many: 3 },
    ])
    // only the columns that were asked for are worked out, and all of them are named
    expect(result.few.facts.some(({ column }) => column === 'field:name')).toBe(false)
    expect(result.few.fields).toHaveLength(5)
  })

  it('sums a column of figures up, and leaves out what says none', async () => {
    const { facts, claims } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims: filled } = yield* filledRound('claims-sums')
          const page = yield* assessment.listClaims(
            f.t,
            g.batch.id,
            { itemId: g.item.id },
            'en-US',
            f.principal(f.admin),
          )
          return { facts: page.facts, claims: filled }
        }),
      ),
    )
    expect(Object.keys(claims)).toHaveLength(6)
    const place = facts.find(({ column }) => column.startsWith('staff:'))!
    expect(place).toMatchObject({ filled: 2, blank: 0 })
    expect(place.scale).toMatchObject({ least: 1, most: 2, mean: 1.5, middle: 1.5 })
    expect(place.scale!.deviation).toBeCloseTo(Math.SQRT1_2)
    // so few that each is told by itself, with how many say it
    expect(place.scale!.few).toEqual([
      { at: 1, many: 1 },
      { at: 2, many: 1 },
    ])
    const name = facts.find(({ column }) => column === 'field:name')!
    expect(name).toMatchObject({
      kinds: 4,
      repeated: 1,
      lengths: { mean: 8.833333333333334, most: 9 },
    })
  })

  it('finds people while a name is typed, and claims by what they say', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('claims-find')
          const admin = f.principal(f.admin)
          const find = (search: string, more: object = {}) =>
            assessment.findClaimants(f.t, g.batch.id, { search, ...more }, admin)
          const all = (request: object) =>
            assessment.listClaims(f.t, g.batch.id, request, 'en-US', admin)
          return {
            claims,
            p1: g.p1,
            number: yield* find('2301'),
            part: yield* find('23'),
            besides: yield* find('23', { people: [g.p1] }),
            words: yield* find('cup'),
            acts: yield* find('blurry', { among: 'acts' }),
            hers: yield* assessment.getClaimContents(f.t, g.batch.id, { people: [g.p1] }, admin),
            searched: yield* all({ search: 'provincial' }),
            person: yield* all({ people: [g.p1], search: 'beta' }),
          }
        }),
      ),
    )
    expect(result.number).toEqual({
      many: 3,
      found: 1,
      people: [
        {
          participantId: result.p1,
          name: 'Zhang San',
          businessNo: '2301',
          unitName: 'Class A1',
          many: 3,
        },
      ],
    })
    expect(result.part.people.map(({ name }) => name)).toEqual(['Zhang San', 'Li Si'])
    expect(result.besides.people.map(({ name }) => name)).toEqual(['Li Si'])
    // the words are in the claims and in nobody's name
    expect(result.words).toMatchObject({ many: 6, found: 0, people: [] })
    expect(result.acts).toMatchObject({ many: 1, found: 0 })
    expect(result.hers).toMatchObject({
      items: [{ all: 3, review: 1 }],
      people: [{ participantId: result.p1, name: 'Zhang San' }],
    })
    // where the line would not show the words, it is told which field they are in
    expect(result.searched.items.map(({ found }) => found)).toEqual(
      result.searched.items.map(() => ({ name: 'Level', value: 'Provincial' })),
    )
    expect(result.person.items.map(({ entryId }) => entryId)).toEqual([
      result.claims.refused.entryId,
    ])
  })

  it('shows each reader the claims their authority covers, and nobody else’s', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('claims-reach')
          const college = yield* collegeOf(f)
          const counsellor = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: college,
            codes: ['assessment.entry.read-all'],
          })
          const as = f.principal(counsellor.who)
          const list = (who: string) =>
            assessment.listClaims(f.t, g.batch.id, {}, 'en-US', f.principal(who))
          return {
            claims,
            page: yield* list(counsellor.who),
            contents: yield* assessment.getClaimContents(f.t, g.batch.id, {}, as),
            far: yield* Effect.exit(assessment.getClaim(f.t, g.batch.id, claims.stuck.entryId, as)),
            near: yield* assessment.getClaim(f.t, g.batch.id, claims.moved.entryId, as),
            people: yield* assessment.findClaimants(f.t, g.batch.id, { search: '2' }, as),
            student: yield* Effect.exit(list(f.s1)),
            recorder: yield* Effect.exit(list(f.recorder)),
          }
        }),
      ),
    )
    expect(result.page.total).toBe(5)
    expect(result.page.items.some(({ entryId }) => entryId === result.claims.stuck.entryId)).toBe(
      false,
    )
    expect(result.contents.items).toMatchObject([{ all: 5, review: 1 }])
    expect(errorOf<{ _tag: string }>(result.far)?._tag).toBe('ASSESSMENT_ENTRY_NOT_FOUND')
    // reading is not putting right
    expect(result.near.corrections).toEqual({
      returnForRevision: { state: 'hidden', reason: null },
      reopen: { state: 'hidden', reason: null },
      redetermine: { state: 'hidden', reason: null },
    })
    expect(result.people.people.map(({ businessNo }) => businessNo)).toEqual(['2301', '2302'])
    for (const refused of [result.student, result.recorder])
      expect(errorOf<{ _tag: string }>(refused)?._tag).toBe('ACCESS_DENIED')
  })

  it('leaves out what was given up and whoever left, and still tells a claim that is named', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('claims-gone')
          const admin = f.principal(f.admin)
          yield* runSql(
            sql`update entries set status = 'voided', current_review_instance_id = null
                 where id = ${claims.refused.entryId}`,
          )
          yield* runSql(sql`update batch_participants set status = 'excluded' where id = ${g.p2}`)
          const list = (request: object = {}) =>
            assessment.listClaims(f.t, g.batch.id, request, 'en-US', admin)
          const before = yield* list()
          const one = (entryId: string) => assessment.getClaim(f.t, g.batch.id, entryId, admin)
          const named = {
            given: yield* one(claims.refused.entryId),
            left: yield* one(claims.passed.entryId),
          }
          // a question withdrawn: its claims are in its own list, and in no other
          yield* assessment.setItemStatus(
            f.t,
            g.item.id,
            { status: 'voided', reason: 'asked twice' },
            admin,
          )
          return {
            claims,
            before,
            named,
            whole: yield* list(),
            own: yield* list({ itemId: g.item.id }),
          }
        }),
      ),
    )
    const { claims } = result
    expect(result.before.items.map(({ entryId }) => entryId).toSorted()).toEqual(
      [claims.moved, claims.waiting, claims.stuck].map(({ entryId }) => entryId).toSorted(),
    )
    expect(result.named.given.state).toBe('gone')
    expect(result.named.left.state).toBe('settled')
    expect(result.whole.total).toBe(0)
    expect(new Set(result.own.items.map(({ state }) => state))).toEqual(new Set(['off']))
  })
})
