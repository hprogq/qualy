import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type ColumnFacts, narrowingsOf, orderOf } from '@qualy/table'
import { fieldColumnsOf } from '../src/claims-table/columns.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import { errorOf, ok, one, run, runningBatch, seed } from './support/round.ts'

// Claims as a table: a column for every field of the question, narrowed and
// put in order by any of them, each summed up over what the others let
// through. Tried on what waits for a reviewer, which is such a table.

const field = (id: string, type: string, over: object = {}) => ({
  id,
  key: id,
  type,
  label: id.toUpperCase(),
  ...over,
})
const LEVEL = field('level', 'choice', {
  options: [
    { value: 'n', label: 'National' },
    { value: 'p', label: 'Provincial' },
    { value: 's', label: 'School' },
  ],
})
const FORM = {
  fields: [
    field('name', 'text'),
    LEVEL,
    field('rank', 'integer'),
    field('hours', 'decimal'),
    field('held', 'date'),
    field('team', 'boolean'),
    field('proof', 'attachment'),
  ],
}

describe('the columns of a table of claims', () => {
  it('are the fields the form has today, wherever each version of it keeps an answer', () => {
    const older = { fields: [field('name', 'text', { key: 'title' }), field('rank', 'text')] }
    const columns = fieldColumnsOf({ formConfig: FORM }, [
      { id: 'v1', formConfig: older },
      { id: 'v2', formConfig: FORM },
    ])
    expect(columns.map(({ key, kind }) => [key, kind])).toEqual([
      ['field:name', 'text'],
      ['field:level', 'choice'],
      ['field:rank', 'number'],
      ['field:hours', 'number'],
      ['field:held', 'date'],
      ['field:team', 'yes-no'],
      ['field:proof', 'files'],
    ])
    expect(columns[0]!.held).toEqual([
      { revisionId: 'v1', at: 'title' },
      { revisionId: 'v2', at: 'name' },
    ])
    // another type is another field: what was typed then is not read as a number now
    expect(columns[2]!.held).toEqual([{ revisionId: 'v2', at: 'rank' }])
    expect(columns[2]!.whole).toBe(true)
    expect(columns[3]!.whole).toBe(false)
    expect(fieldColumnsOf(null, [])).toEqual([])
  })

  it('are narrowed by what an address says of them, and only of those there are', () => {
    const known = new Set(['round', 'waited'])
    expect(narrowingsOf(undefined, known)).toEqual([])
    expect(
      narrowingsOf('{"round":["first"],"waited":{"from":60},"field:gone":["x"]}', known),
    ).toEqual([
      { column: 'round', values: ['first'] },
      { column: 'waited', from: 60, to: null },
    ])
    // nothing chosen is nothing narrowed
    expect(narrowingsOf('{"round":[],"waited":{}}', known)).toEqual([])
    for (const broken of ['', 'x', '[]', 'null', '{"round":[1]}', '{"waited":{"to":"1"}}'].slice(1))
      expect(narrowingsOf(broken, known), broken).toBeNull()
    const usual = { column: 'waited', down: true }
    expect(orderOf('-round', known, usual)).toEqual({ column: 'round', down: true })
    expect(orderOf('round', known, usual)).toEqual({ column: 'round', down: false })
    expect(orderOf('elsewhere', known, usual)).toBe(usual)
  })
})

describe.runIf(postgresAvailable)('a table of claims', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-claims-table')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  /** claims on one question with these answers, as a table its reviewer asks for */
  const table = (slug: string, answers: readonly Record<string, unknown>[]) =>
    Effect.gen(function* () {
      const f = yield* seed(slug)
      const assessment = yield* Assessment
      const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
      yield* runSql(
        sql`update assessment_items set max_entries = 50 where tenant_id = ${f.t} and id = ${g.item.id}`,
      )
      yield* runSql(
        sql`update assessment_item_revisions set form_config = ${JSON.stringify(FORM)}::jsonb
             where tenant_id = ${f.t} and item_id = ${g.item.id}`,
      )
      for (const [index, payload] of answers.entries()) {
        const mine = index % 2 === 0
        const { entryId } = yield* submitted(f, g, mine ? g.p1 : g.p2, mine ? f.s1 : f.s2)
        yield* runSql(
          sql`update entry_revisions set payload = ${JSON.stringify(payload)}::jsonb
               where tenant_id = ${f.t} and entry_id = ${entryId}`,
        )
      }
      const of = (filter: object = {}, over: { sort?: string; search?: string } = {}) =>
        assessment.listReviewQueue(
          f.t,
          g.batch.id,
          { itemId: g.item.id, filter: JSON.stringify(filter), ...over },
          f.principal(f.reviewer),
        )
      return { f, g, of }
    })

  const ANSWERS = [
    {
      name: 'Alpha',
      level: 'p',
      rank: 1,
      hours: '2.50',
      held: '2026-03-01',
      team: true,
      proof: ['a'],
    },
    {
      name: 'Beta',
      level: 'n',
      rank: 3,
      hours: '10',
      held: '2026-03-20',
      team: false,
      proof: ['a', 'b'],
    },
    { name: 'Gamma', level: 's', rank: 2, hours: '9.75', held: '2026-05-31', team: false },
    { name: 'Delta', level: 'p', rank: 20 },
  ]

  it('is narrowed and put in order by any field, and says what each of the others may still be', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { of } = yield* table('ct-fields', ANSWERS)
          const names = (page: { items: readonly { cells: Readonly<Record<string, string>> }[] }) =>
            page.items.map((item) => item.cells['field:name'])
          return {
            all: yield* of(),
            level: yield* Effect.map(of({ 'field:level': ['p'] }), names),
            rank: yield* Effect.map(of({ 'field:rank': { from: 2, to: 5 } }), names),
            held: yield* Effect.map(of({ 'field:held': { from: 20_514 } }), names),
            both: yield* of({ 'field:level': ['p', 'n'], 'field:rank': { to: 3 } }),
            // whoever says nothing stands last, whichever way it goes
            byHours: yield* Effect.map(of({}, { sort: 'field:hours' }), names),
            byHoursDown: yield* Effect.map(of({}, { sort: '-field:hours' }), names),
            // a choice in the order its form offers it, not by its letters
            byLevel: yield* Effect.map(of({}, { sort: 'field:level' }), names),
            found: yield* Effect.map(of({}, { search: 'national' }), names),
            foundName: yield* Effect.map(of({}, { search: 'amm' }), names),
          }
        }),
      ),
    )
    const facts = (page: typeof told.all, column: string): ColumnFacts =>
      page.facts.find((one) => one.column === column)!
    const values = (page: typeof told.all, column: string) =>
      facts(page, column).values.map(({ key, many }) => [key, many])

    expect(told.all.items.map((item) => item.cells['field:name'])).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
      'Delta',
    ])
    expect(told.all.items[1]!.cells).toEqual({
      'field:name': 'Beta',
      'field:level': 'n',
      'field:rank': '3',
      'field:hours': '10',
      'field:held': '2026-03-20',
      'field:team': 'false',
      'field:proof': '2',
    })
    expect(told.level).toEqual(['Alpha', 'Delta'])
    expect(told.rank).toEqual(['Beta', 'Gamma'])
    expect(told.held).toEqual(['Beta', 'Gamma'])
    expect(told.byHours).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta'])
    expect(told.byHoursDown).toEqual(['Beta', 'Gamma', 'Alpha', 'Delta'])
    expect(told.byLevel).toEqual(['Beta', 'Alpha', 'Delta', 'Gamma'])
    // by the words of a choice, which the claim itself does not hold
    expect(told.found).toEqual(['Beta'])
    expect(told.foundName).toEqual(['Gamma'])

    expect(values(told.all, 'field:level')).toEqual([
      ['p', 2],
      ['n', 1],
      ['s', 1],
    ])
    expect(facts(told.all, 'field:hours')).toMatchObject({
      filled: 3,
      blank: 1,
      scale: { least: 2.5, middle: 9.75, most: 10 },
    })
    const { bins } = facts(told.all, 'field:rank').scale!
    expect(bins.reduce((sum, one) => sum + one, 0)).toBe(4)
    expect([bins[0], bins.at(-1)]).toEqual([1, 1])

    // two narrowed: each says what it would be without its own narrowing
    expect(told.both.total).toBe(2)
    expect(values(told.both, 'field:level')).toEqual([
      ['n', 1],
      ['p', 1],
      ['s', 1],
    ])
    expect(facts(told.both, 'field:rank').scale).toMatchObject({ least: 1, most: 20 })
    expect(values(told.both, 'field:team')).toEqual([
      ['false', 1],
      ['true', 1],
    ])
  })

  it('reads a claim by the form it was filed under', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, of } = yield* table('ct-versions', [
            { name: 'Then', level: 'p' },
            { name: 'Now', level: 'n' },
          ])
          // the first claim stands on an older version that kept the same
          // field elsewhere, and had no levels
          yield* runSql(sql`
            with older as (
              insert into assessment_item_revisions
                select (jsonb_populate_record(r, jsonb_build_object(
                  'id', gen_random_uuid(), 'revision_no', 99,
                  'form_config', ${JSON.stringify({ fields: [field('name', 'text', { key: 'title' })] })}::jsonb))).*
                  from assessment_item_revisions r
                 where r.tenant_id = ${f.t} and r.item_id = ${g.item.id} limit 1
              returning id)
            update entry_revisions er set item_revision_id = older.id, payload = '{"title":"Then","level":"p"}'
              from older, entries e
             where er.tenant_id = ${f.t} and e.id = er.entry_id and e.participant_id = ${g.p1}`)
          return yield* of()
        }),
      ),
    )
    expect(told.items.map((item) => item.cells)).toEqual([
      { 'field:name': 'Then' },
      { 'field:name': 'Now', 'field:level': 'n' },
    ])
    // the version without the field neither says it nor leaves it blank
    expect(told.facts.find((one) => one.column === 'field:level')).toMatchObject({
      filled: 1,
      blank: 0,
    })
  })

  it('counts the people and where they stand, whichever unit is chosen', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g } = yield* table('ct-units', ANSWERS.slice(0, 3))
          const assessment = yield* Assessment
          // the unit of the one who filed nothing
          const elsewhere = one<{ id: string }>(
            yield* runSql(
              sql`select assessment_anchor_node_id as id from batch_participants where id = ${g.p3}`,
            ),
          ).id
          const of = (unitId?: string) =>
            assessment.listReviewQueue(f.t, g.batch.id, { unitId }, f.principal(f.reviewer))
          return {
            all: yield* of(),
            root: yield* of(f.root),
            none: yield* of(elsewhere),
            missing: yield* Effect.exit(of('01900000-0000-7000-8000-000000000000')),
            classA: f.classA,
          }
        }),
      ),
    )
    const standing = told.all.units.filter((unit) => unit.many > 0)
    expect(standing.map(({ id, many }) => [id, many])).toEqual([[told.classA, 3]])
    // the units above are named, each under the one above it
    const [top] = told.all.units
    expect(top).toMatchObject({ parentId: null, many: 0 })
    expect(told.all.units.length).toBeGreaterThan(1)
    expect(told.root.total).toBe(3)
    expect(told.none.total).toBe(0)
    // what else may be chosen does not go away with the choice
    expect(told.none.units.filter((unit) => unit.many > 0)).toHaveLength(1)
    expect(Exit.isSuccess(told.missing) && told.missing.value.total).toBe(0)
    expect(errorOf(told.missing)).toBeUndefined()
  })
})
