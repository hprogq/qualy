import { Effect } from 'effect'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FieldColumn } from '../src/claims-table/columns.ts'
import {
  determinedDifferently,
  pairOf,
  raisedByItself,
  usualPair,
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
  const level = column('level', { kind: 'choice', ...JUDGED })
  const points = column('points', { kind: 'number', ...JUDGED })
  const place = column('place', { kind: 'number', ...JUDGED, staff: true })
  const fields = [name, level, points, place]

  it('is the first words filed, and a determination that does not tell claims apart', () => {
    // a contest won at two levels is two claims, so their levels are the last to compare
    expect(usualPair({ fields, namedBy: new Set(['name', 'level']) })).toEqual({
      by: name,
      on: points,
    })
    expect(usualPair({ fields: [name, level], namedBy: new Set(['name', 'level']) })).toEqual({
      by: name,
      on: level,
    })
    expect(usualPair({ fields: [level, points], namedBy: new Set() })).toBeNull()
    expect(usualPair({ fields: [name, place], namedBy: new Set() })).toBeNull()
  })

  it('is whatever somebody chose, as long as the question has it', () => {
    const question = { fields, namedBy: new Set<string>() }
    expect(pairOf(question, {})).toEqual({ by: name, on: level })
    expect(pairOf(question, { on: 'points' })).toEqual({ by: name, on: points })
    expect(pairOf(question, { by: 'level', on: 'points' })).toEqual({ by: level, on: points })
    expect(pairOf(question, { by: 'level', on: 'level' })).toBeNull()
    expect(pairOf(question, { on: 'place' })).toBeNull()
    expect(pairOf(question, { on: 'gone' })).toBeNull()
  })

  it('takes two spellings of one figure for one value, and counts the rest by how many said it', () => {
    const claim = (id: string, said: string) => ({ id, fact: id, said })
    const [finding, ...others] = determinedDifferently('item', { by: name, on: points }, [
      {
        itemId: 'item',
        name: 'Clean-up',
        many: 5,
        claims: [claim('1', '0.5'), claim('2', '0.50'), claim('3', '0.20'), claim('4', '0.5')],
      },
      { itemId: 'item', name: 'Choir', many: 2, claims: [claim('5', '1'), claim('6', '1.00')] },
      { itemId: 'item', name: 'Debate', many: 2, claims: null },
    ])
    expect(others).toEqual([])
    expect(finding!.values.map(({ said, claims }) => [said, claims.length])).toEqual([
      ['0.5', 3],
      ['0.20', 1],
    ])
    expect([raisedByItself(3, 1), raisedByItself(3, 2), raisedByItself(0, 0)]).toEqual([
      true,
      false,
      false,
    ])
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
    expect(first.pair).toEqual({ by: 'field:name', on: LEVEL })
    expect(first).toMatchObject({ compared: 3, differing: 1 })
    expect(first.differ!.many).toBe(1)
    const [gamma] = first.differ!.items
    expect(gamma).toMatchObject({
      name: 'Gamma',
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
    expect(result.raised.differ).toEqual([{ itemId: item, many: 1, names: ['Gamma'] }])
    expect(errorOf<{ _tag: string }>(result.others)?._tag).toBe('ACCESS_DENIED')
    expect(errorOf<{ _tag: string }>(result.stale)?._tag).toBe('ASSESSMENT_FINDING_CHANGED')
    expect(result.looked.differ!.items[0]!.checked).toMatchObject({ byName: 'Admin' })
    expect(result.quiet.differ).toEqual([])
    expect(result.theirs.differ!.items[0]!.checked).not.toBeNull()
    // one more of the same name, and it is raised as before
    expect(result.joined.differ!.items[0]).toMatchObject({ many: 3, checked: null })
    expect(result.undone.differ!.items[0]!.checked).toBeNull()
    expect(result.hers.differ!.many).toBe(0)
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
