import { Effect } from 'effect'
import { sql } from 'kysely'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FieldColumn } from '../src/claims-table/columns.ts'
import {
  callsForALook,
  chosenBy,
  comparable,
  determinedDifferently,
  usualBy,
  usualOn,
} from '../src/round-claims/findings.ts'
import { appointStaff, collegeOf } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { contestRound, LEVEL, LEVEL_SLOT } from './support/round-claims.ts'
import { errorOf, ok, run, staged } from './support/round.ts'

// What is worth another look among the claims of a round, and somebody noting
// that they have looked.

const column = (key: string, over: Partial<FieldColumn> = {}): FieldColumn => ({
  key,
  name: key,
  kind: 'text',
  whole: false,
  options: [],
  held: [],
  judged: [],
  staff: false,
  ...over,
})
const JUDGED = { judged: [{ revisionId: 'v1', at: 'r' }] }

describe('what claims are compared by', () => {
  const name = column('name')
  const term = column('term', { kind: 'choice' })
  const level = column('level', { kind: 'choice', ...JUDGED })
  const points = column('points', { kind: 'number', ...JUDGED })
  const place = column('place', { kind: 'number', ...JUDGED, staff: true })
  const proof = column('proof', { kind: 'files' })
  const fields = [term, name, level, points, place, proof]
  const keys = (found: readonly FieldColumn[] | null) => found?.map(({ key }) => key)

  it('is anything there is but files, in anything that was determined', () => {
    const { by, on } = comparable(fields)
    // what only a reviewer fills in is a field like the rest
    expect(keys(by)).toEqual(['term', 'name', 'level', 'points', 'place'])
    expect(keys(on)).toEqual(['level', 'points', 'place'])
  })

  it('begins with what the question calls a claim by', () => {
    const called = (namedBy: readonly string[], of = fields) =>
      usualBy({ fields: of, namedBy: new Set(namedBy) })?.key
    expect(called(['name', 'level'])).toBe('name')
    expect(called(['term', 'name'])).toBe('term')
    // where it names nothing of the kind, the first words filed
    expect(called(['points'])).toBe('name')
    expect(called([], [level, points])).toBe('level')
    expect(called([], [points, place])).toBeUndefined()
    expect(called([], [{ ...level, staff: true }, points])).toBeUndefined()
  })

  it('is whatever somebody chose, as long as the question has it', () => {
    const question = { fields, namedBy: new Set(['name']) }
    expect(keys(chosenBy(question, undefined))).toEqual(['name'])
    expect(keys(chosenBy(question, ['level', 'name']))).toEqual(['name', 'level'])
    expect(keys(chosenBy(question, ['gone', 'proof']))).toEqual(['name'])
  })

  it('looks first at what most names agree in and some do not', () => {
    const told = (column: string, differing: number, compared = 56) => ({
      column,
      compared,
      differing,
    })
    const first = (...agreements: ReturnType<typeof told>[]) =>
      usualOn([level, points, place], agreements)?.key
    expect(first(told('level', 20), told('points', 7), told('place', 20))).toBe('points')
    expect(first(told('level', 6), told('points', 6), told('place', 9))).toBe('level')
    // nothing differs, or nothing is there to compare: the first there is
    expect(first(told('level', 0), told('points', 0))).toBe('level')
    expect(first(told('level', 0), told('points', 50))).toBe('points')
    expect(first()).toBe('level')
    expect(usualOn([], [])).toBeNull()
  })

  it('asks for a look unless hardly a name agrees', () => {
    const asks = (differing: number, compared: number) => callsForALook({ compared, differing })
    expect([asks(7, 56), asks(6, 16), asks(8, 16)]).toEqual([true, true, true])
    expect([asks(9, 16), asks(194, 196)]).toEqual([false, false])
    // a handful of names says nothing of the field yet
    expect([asks(1, 1), asks(4, 7), asks(0, 7)]).toEqual([true, true, false])
  })

  it('takes two spellings of one figure for one value, and tells the ways a name was written', () => {
    const claim = (id: string, said: string) => ({ id, fact: id, person: `of ${id}`, said })
    const group = (key: string, claims: ReturnType<typeof claim>[], spellings = [[key]]) => ({
      ...{ itemId: 'item', key, words: spellings[0]!, spellings, claims },
    })
    const [finding, ...others] = determinedDifferently('item', { by: [name], on: points }, [
      group(
        'cleanup',
        [claim('1', '0.5'), claim('2', '0.50'), claim('3', '0.20'), claim('4', '0.5')],
        [['Clean-up'], ['Clean up'], ['2026 Clean-up']],
      ),
      group('choir', [claim('5', '1'), claim('6', '1.00')]),
    ])
    expect(others).toEqual([])
    expect(finding!.values.map(({ said, claims }) => [said, claims.length])).toEqual([
      ['0.5', 3],
      ['0.20', 1],
    ])
    expect(finding!.words).toEqual(['Clean-up'])
    expect(finding!.others).toEqual([['Clean up'], ['2026 Clean-up']])
  })
})

describe.runIf(postgresAvailable)('the findings of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-round-findings')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  const filed = (name: string, level: string, more: object = {}) => ({
    name,
    [LEVEL_SLOT]: level,
    held: '2026-04-01',
    ...more,
  })

  it('raises what was determined differently until somebody has looked, and again when more joins it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claim, pass } = yield* contestRound('findings-differ')
          const admin = f.principal(f.admin)
          const passed = (who: string, name: string, level: string) =>
            Effect.gen(function* () {
              const { entryId, instanceId } = yield* claim(who, filed(name, level))
              yield* pass(instanceId, { level, ordinal: 1 })
              return entryId
            })
          // three names filed twice each: two agree, the third does not
          for (const name of ['Alpha', 'Beta'])
            for (const who of [g.p1, g.p2]) yield* passed(who, name, 'national')
          yield* passed(g.p1, 'Gamma', 'national')
          const odd = yield* passed(g.p2, 'Gamma', 'provincial')
          const of = (request: object = {}) =>
            assessment.getQuestionFindings(f.t, g.batch.id, g.item.id, request, 'en-US', admin)
          const whole = () => assessment.getRoundFindings(f.t, g.batch.id, 'en-US', admin)
          const first = yield* of()
          const raised = yield* whole()
          const [gamma] = first.differ!.items
          const check = (over: object = {}, who = f.admin) =>
            assessment.checkFinding(
              f.t,
              g.batch.id,
              {
                itemId: g.item.id,
                kind: 'differ',
                finding: gamma!.key,
                stamp: gamma!.stamp,
                checked: true,
                ...over,
              },
              'en-US',
              f.principal(who),
            )
          const reader = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: yield* collegeOf(f),
            codes: ['assessment.entry.read-all'],
          })
          const others = yield* Effect.exit(check({}, reader.who))
          const stale = yield* Effect.exit(check({ stamp: 'f'.repeat(64) }))
          yield* check()
          const looked = yield* of()
          const quiet = yield* whole()
          // whoever reads a part of the round sees that it was looked at as well
          const theirs = yield* assessment.getQuestionFindings(
            f.t,
            g.batch.id,
            g.item.id,
            {},
            'en-US',
            f.principal(reader.who),
          )
          yield* passed(g.p1, 'Gamma', 'national')
          const joined = yield* of()
          yield* check({ stamp: joined.differ!.items[0]!.stamp })
          yield* check({ checked: false })
          return {
            odd,
            item: g.item.id,
            p2: g.p2,
            first,
            raised,
            others,
            stale,
            looked,
            quiet,
            theirs,
            joined,
            undone: yield* of(),
            hers: yield* of({ people: [g.p3] }),
          }
        }),
      ),
    )
    const { first, item } = result
    expect(first.compared).toMatchObject({ by: ['field:name'], on: LEVEL, calls: true })
    // told of every field there is to compare in, whichever is looked at
    expect(first.compared!.fields.map(({ compared, differing }) => [compared, differing])).toEqual([
      [3, 1],
      [3, 0],
    ])
    expect(first.differ).toMatchObject({ many: 1, open: { many: 1, claims: 1, people: 1 } })
    const [gamma] = first.differ!.items
    expect(gamma).toMatchObject({
      words: ['Gamma'],
      others: [],
      ways: 0,
      many: 2,
      people: 2,
      more: 0,
      checked: null,
    })
    expect(gamma!.values.map(({ many }) => many)).toEqual([1, 1])
    // the claims that are not as most are; of two alike, the later one
    expect(gamma!.claims).toHaveLength(1)
    expect(gamma!.claims[0]).toMatchObject({
      entryId: result.odd,
      participantName: 'Li Si',
      said: 'provincial',
      was: null,
      byName: 'Reviewer',
    })
    expect(result.raised.differ).toEqual([
      { itemId: item, many: 1, names: ['Gamma'], on: 'Level', calls: true },
    ])
    expect(errorOf<{ _tag: string }>(result.others)?._tag).toBe('ACCESS_DENIED')
    expect(errorOf<{ _tag: string }>(result.stale)?._tag).toBe('ASSESSMENT_FINDING_CHANGED')
    expect(result.looked.differ!.items[0]!.checked).toMatchObject({ byName: 'Admin' })
    expect(result.looked.differ).toMatchObject({ many: 1, open: { many: 0, claims: 0, people: 0 } })
    expect(result.quiet.differ).toEqual([])
    expect(result.theirs.differ!.items[0]!.checked).not.toBeNull()
    // one more of the same name, and it is raised as before
    expect(result.joined.differ!.items[0]).toMatchObject({ many: 3, checked: null })
    expect(result.undone.differ!.items[0]!.checked).toBeNull()
    expect(result.hers.differ!.many).toBe(0)
  })

  it('lays a name together however it was written, and by more than one field where somebody says so', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claim, pass } = yield* contestRound('findings-written')
          const admin = f.principal(f.admin)
          const hours = { id: 'hours', key: 'hours', type: 'decimal', label: 'Hours' }
          yield* runSql(sql`update assessment_item_revisions
                               set form_config = jsonb_set(form_config, '{fields,9}', ${JSON.stringify(hours)}::jsonb)
                             where tenant_id = ${f.t} and item_id = ${g.item.id}`)
          const passed = (who: string, name: string, level: string, ordinal: number, more = {}) =>
            Effect.gen(function* () {
              const { instanceId } = yield* claim(who, { ...filed(name, level), ...more })
              yield* pass(instanceId, { level, ordinal })
            })
          // one contest in five hands, and pairs of things that are two for all
          // they look alike
          const year = new Date().getFullYear()
          for (const [who, name, level, ordinal] of [
            [g.p1, '第十六届“蓝桥杯”程序设计大赛', 'national', 1],
            [g.p2, '蓝桥杯程序设计大赛', 'provincial', 1],
            [g.p1, `${String(year)}年蓝桥杯 程序设计大赛`, 'provincial', 2],
            [g.p2, `蓝桥杯程序设计大赛（${String(year)}）`, 'provincial', 1],
            [g.p1, `${String(year - 1)}-${String(year)}学年蓝桥杯程序设计大赛 `, 'national', 1],
            ...[
              ['12-305', '123-05'],
              ['3号楼2001室', '3号楼2002室'],
              [`软件${String(year)}级1班`, `软件${String(year - 1)}级1班`],
              [`GR ${String(year)} 0012345`, `GR ${String(year - 1)} 0012345`],
              ['C++程序设计', 'C程序设计'],
            ].flatMap(
              ([one, other]) =>
                [
                  [g.p1, one!, 'national', 1],
                  [g.p2, other!, 'provincial', 1],
                ] as const,
            ),
          ] as const)
            yield* passed(who, name, level, ordinal)
          // filed as one level and determined as another
          const corrected = yield* claim(g.p2, filed('蓝桥杯 程序设计大赛', 'national'))
          yield* pass(corrected.instanceId, { level: 'provincial', ordinal: 1 }, 'as the list says')
          yield* passed(g.p1, 'Tree planting', 'national', 1, { hours: '2.5' })
          yield* passed(g.p2, 'River watch', 'provincial', 1, { hours: '2.50' })
          yield* passed(g.p2, 'Tree planting', 'provincial', 2)
          const of = (request: object = {}) =>
            assessment.getQuestionFindings(f.t, g.batch.id, g.item.id, request, 'en-US', admin)
          const usual = yield* of()
          // the place is filled in by whoever reviews, and is compared like the rest
          const on = usual.on.find(({ staff }) => staff)!.key
          const both = yield* of({ by: ['field:name', LEVEL], on })
          const check = (by: readonly string[]) =>
            assessment.checkFinding(
              f.t,
              g.batch.id,
              {
                ...{ itemId: g.item.id, kind: 'differ', checked: true, by, on },
                ...{ finding: both.differ!.items[0]!.key, stamp: both.differ!.items[0]!.stamp },
              },
              'en-US',
              admin,
            )
          // a note is of what was found, by the fields it was found by
          const elsewhere = yield* Effect.exit(check(['field:name']))
          yield* check(['field:name', LEVEL])
          return {
            on,
            usual,
            first: yield* of({ limit: 1 }),
            both,
            elsewhere,
            noted: yield* of({ by: ['field:name', LEVEL], on }),
            asFiled: yield* of({ by: ['field:name', LEVEL], on: LEVEL }),
            measured: yield* of({ by: ['field:hours'], on: LEVEL }),
            round: yield* assessment.getRoundFindings(f.t, g.batch.id, 'en-US', admin),
          }
        }),
      ),
    )
    const { usual, both } = result
    // of the names there are several of, both differ, and none of the pairs is one
    expect(usual.compared).toMatchObject({ on: LEVEL })
    expect(usual.compared!.fields[0]).toMatchObject({ compared: 2, differing: 2 })
    // as many are listed as are asked for, and all of them are counted
    expect(usual.differ!.items).toHaveLength(2)
    expect(result.first.differ).toMatchObject({ many: 2, open: { many: 2, claims: 3 } })
    expect(result.first.differ!.items.map(({ key }) => key)).toEqual([usual.differ!.items[0]!.key])
    const [contest] = usual.differ!.items
    expect(contest).toMatchObject({ many: 6, people: 2, ways: 5 })
    expect(contest!.values.map(({ said, many }) => [said, many])).toEqual([
      ['provincial', 4],
      ['national', 2],
    ])
    expect(contest!.others).toHaveLength(5)
    expect(result.round.differ).toMatchObject([{ many: 2, on: 'Level', calls: true }])
    // of those that stand at one level, whatever was filed, one was placed
    // otherwise than the others
    expect(both.compared).toMatchObject({ by: ['field:name', LEVEL], on: result.on })
    expect(both.differ!.items).toHaveLength(1)
    expect(both.differ!.items[0]!.words[1]).toBe('provincial')
    expect(both.differ!.items[0]!.values.map(({ many }) => many)).toEqual([3, 1])
    // the level that is compared is taken as it was filed
    expect(result.asFiled.differ!.items).toHaveLength(1)
    expect(result.asFiled.differ!.items[0]!.words[1]).toBe('national')
    expect(result.asFiled.differ!.items[0]!.values.map(({ said, many }) => [said, many])).toEqual([
      ['national', 2],
      ['provincial', 1],
    ])
    expect(errorOf<{ _tag: string }>(result.elsewhere)?._tag).toBe('ASSESSMENT_FINDING_CHANGED')
    expect(result.noted.differ!.items[0]!.checked).not.toBeNull()
    // one figure is one figure, however many places it was written with
    expect(result.measured.differ!.items).toMatchObject([{ words: ['2.5'], ways: 0, many: 2 }])
  })

  it('finds what one person filed twice, a file handed in with two claims, and what was changed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claim, pass, refuse } = yield* contestRound('findings-again')
          const admin = f.principal(f.admin)
          const file = (who: string, bytes: number) => staged(f.t, who, bytes)
          const twice = [
            yield* claim(g.p1, filed('Alpha', 'national', { files: [yield* file(f.s1, 40)] })),
            yield* claim(g.p1, filed('Alpha', 'national', { files: [yield* file(f.s1, 41)] })),
          ]
          // one of the same name refused, one at another level, one of somebody else's
          const refused = yield* claim(g.p1, filed('Alpha', 'national'))
          yield* refuse(refused.instanceId, 'once is enough')
          yield* claim(g.p1, filed('Alpha', 'provincial'))
          const other = yield* claim(
            g.p2,
            filed('Alpha', 'national', { files: [yield* file(f.s2, 40)] }),
          )
          yield* pass(other.instanceId, { level: 'provincial', ordinal: 1 }, 'by the list')
          return {
            twice: twice.map(({ entryId }) => entryId),
            other: other.entryId,
            item: g.item.id,
            question: yield* assessment.getQuestionFindings(
              f.t,
              g.batch.id,
              g.item.id,
              {},
              'en-US',
              admin,
            ),
            round: yield* assessment.getRoundFindings(f.t, g.batch.id, 'en-US', admin),
          }
        }),
      ),
    )
    const { question, round, item } = result
    expect(question.again!.items.map(({ name, many, people }) => [name, many, people])).toEqual([
      ['Alpha', 2, 1],
    ])
    expect(question.again!.items[0]!.claims.map(({ entryId }) => entryId).toSorted()).toEqual(
      result.twice.toSorted(),
    )
    // the same bytes, uploaded by two people
    expect(question.files!.items).toMatchObject([{ name: 'proof.pdf', many: 2, people: 2 }])
    expect(question.files!.items[0]!.claims.map(({ entryId }) => entryId).toSorted()).toEqual(
      [result.twice[0]!, result.other].toSorted(),
    )
    expect(question.moved).toMatchObject([
      {
        column: LEVEL,
        many: 1,
        claims: [
          { entryId: result.other, said: 'provincial', was: 'national', why: 'by the list' },
        ],
      },
    ])
    expect(question.movedClaims).toBe(1)
    expect(round).toEqual({
      differ: [],
      again: [{ itemId: item, many: 1, names: ['Zhang San'] }],
      files: [{ itemId: item, many: 1, names: ['proof.pdf'] }],
      moved: [{ itemId: item, many: 1, names: ['Alpha'] }],
      sharedFiles: 1,
    })
  })
})
