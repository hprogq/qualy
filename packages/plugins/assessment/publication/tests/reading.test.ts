import { Effect } from 'effect'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { openWorkbook, readTable } from '@qualy/spreadsheet'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Audience } from '../src/audience.ts'
import { PublicationReading } from '../src/plugin.ts'
import {
  confirmed,
  decided,
  detailOf,
  drafted,
  ok,
  refused,
  run,
  type World,
  world,
} from './support/world.ts'

// What whoever publishes reads of a publication: how it lies unit by unit,
// who is in it, what is worth looking over, the moment to take it of, and the
// copy of it as a file.

const page = { page: 1, limit: 50 }
const settle = (w: World, id: string, change: Partial<Audience>) =>
  Effect.flatMap(detailOf(w, id), ({ publication }) =>
    decided(w, id, { audience: { ...publication.audience, ...change } }),
  )

describe.runIf(postgresAvailable)('what whoever publishes reads', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('publication-reading')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is told of to another plugin as far as the one who asks may read it', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('read-told')
          const own = yield* PublicationReading
          const first = yield* drafted(w)
          const li = w.principal(w.users.li)
          const list = (as: typeof li) => own.list(w.batchId, { page: 1, limit: 20 }, as)
          const before = yield* list(li)
          yield* confirmed(w, first)
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          return {
            before,
            first,
            shown: yield* list(li),
            all: yield* list(w.admin),
            moved: yield* own.differences(first, 'now', { page: 1, limit: 20 }, w.admin),
            refused: yield* refused(own.differences(first, 'now', { page: 1, limit: 20 }, li)),
          }
        }),
      ),
    )
    // a draft is nobody's but theirs who make it
    expect(told.before).toMatchObject({ publishes: false, items: [] })
    expect(told.shown).toMatchObject({ publishes: false, items: [{ id: told.first }] })
    expect(told.shown.items[0]!.ownTotal).toMatch(/^\d+\.\d\d$/u)
    expect(told.all).toMatchObject({ publishes: true, total: 1, items: [{ state: 'open' }] })
    expect(told.moved.total).toBe(1)
    expect(told.moved.items[0]).toMatchObject({ kind: 'changed' })
    expect(told.moved.items[0]!.items[0]!.title).not.toBe('')
    expect(told.refused).toBe('ACCESS_DENIED')
  })

  it('goes unit by unit, and lists people by what they came to, who moved and who looked', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('read-units')
          const { reading, showing } = w.publications
          const first = yield* drafted(w)
          yield* settle(w, first, { ranks: [w.types.clazz, w.types.school] })
          yield* confirmed(w, first)
          yield* showing.see(w.t, first, w.principal(w.users.li))
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          // the second begins with what was decided about the first
          const second = yield* drafted(w, 'Second', null, first)
          const units = (id: string, q?: string) =>
            Effect.map(reading.units(w.t, id, q, w.admin), ({ units: rows, ring, all }) => ({
              rows: rows.map(({ name, parentId, people, mean, unseen }) => [
                name,
                rows.find(({ id: unit }) => unit === parentId)?.name ?? null,
                people,
                mean,
                unseen,
              ]),
              ring: Object.entries(w.types).find(([, type]) => type === ring)?.[0],
              all,
            }))
          const people = (id: string, filter: Parameters<typeof reading.accounts>[2]) =>
            Effect.map(
              reading.accounts(w.t, id, filter, w.admin),
              ({ items, levels, moved, unseen, total }) => ({
                rows: items.map(({ displayName, unit, places, total: came, change, seenAt }) => [
                  displayName,
                  unit,
                  ...places,
                  came,
                  change,
                  seenAt !== null,
                ]),
                levels: levels.length,
                moved,
                unseen,
                total,
              }),
            )
          const lies = yield* reading.lies(w.t, second, w.units.collegeA, w.admin)
          return {
            settled: (yield* detailOf(w, second)).publication.audience.ranks.length,
            previous: (yield* detailOf(w, second)).previous?.name,
            open: yield* units(first),
            draft: yield* units(second),
            sought: yield* units(first, 'class b'),
            first: yield* people(first, page),
            second: yield* people(second, { ...page, sort: 'change' }),
            moved: yield* people(second, { ...page, moved: true }),
            unseen: yield* people(first, { ...page, unseen: true, sort: 'number' }),
            narrowed: yield* people(first, { ...page, unitId: w.units.classA1, q: '0002' }),
            looked: yield* people(first, { ...page, sort: 'seen', limit: 2 }),
            lies: {
              unit: lies.unit?.name,
              people: lies.people,
              holds: lies.holds.map(({ units: many }) => many),
              seen: lies.seen,
              total: [lies.rows[0]!.mean, lies.rows[0]!.median, lies.rows[0]!.lowest],
              beside: lies.rows[0]!.beside?.filter(Boolean).length,
              names: lies.rows.map(({ name }) => name),
            },
            everybody: (yield* reading.lies(w.t, first, undefined, w.admin)).seen,
          }
        }),
      ),
    )
    expect(seen.settled).toBe(2)
    expect(seen.previous).toBe('First')
    expect(seen.open).toEqual({
      rows: [
        ['College A', null, 4, 350, 3],
        ['Class A1', 'College A', 3, (700 + 300 + 300) / 3, 2],
        ['Class A2', 'College A', 1, 100, 1],
        ['College B', null, 1, -50, 1],
        ['Class B1', 'College B', 1, -50, 1],
      ],
      ring: 'clazz',
      all: true,
    })
    expect(seen.draft.rows[0]).toEqual(['College A', null, 4, 400, null])
    expect(seen.sought.rows).toEqual([['Class B1', null, 1, -50, 1]])
    expect(seen.first).toEqual({
      rows: [
        ['张三', 'Class A1', 1, 1, 700, null, false],
        ['李四', 'Class A1', 2, 2, 300, null, true],
        ['张三', 'Class A1', 2, 2, 300, null, false],
        ['王五', 'Class A2', 4, 1, 100, null, false],
        ['赵六', 'Class B1', 5, 1, -50, null, false],
      ],
      levels: 2,
      moved: null,
      unseen: 4,
      total: 5,
    })
    expect(seen.second).toMatchObject({ moved: 1, unseen: null })
    expect(seen.second.rows[0]).toEqual(['王五', 'Class A2', 2, 1, 300, 200, false])
    expect(seen.moved.rows).toEqual([['王五', 'Class A2', 2, 1, 300, 200, false]])
    expect(seen.unseen.rows.map(([name]) => name)).toEqual(['张三', '张三', '王五', '赵六'])
    expect(seen.narrowed).toMatchObject({ total: 1, unseen: 2 })
    expect(seen.looked.rows.map(([name]) => name)).toEqual(['李四', '张三'])
    expect(seen.lies).toEqual({
      unit: 'College A',
      people: 4,
      holds: [2],
      seen: null,
      total: [400, 300, 300],
      // -0.50, 3.00 and 7.00: three pieces of the whole range have anybody in them
      beside: 3,
      names: ['', 'Conduct', 'Sports'],
    })
    expect(seen.everybody).toBe(1)
  })

  it('finds what is worth looking over: undecided claims, shared places, and what moved', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('read-checks')
          const { checking, making } = w.publications
          const first = yield* drafted(w)
          yield* w.assessment.createEntry(
            w.t,
            { itemId: w.items.race, participantId: w.participant('li'), payload: {} },
            w.principal(w.users.li),
          )
          const before = yield* checking.checks(w.t, first, w.admin)
          yield* making.check(w.t, first, w.admin)
          const checked = (yield* checking.checks(w.t, first, w.admin)).checked?.fine
          yield* confirmed(w, first)
          const uncounted = yield* checking.uncounted(w.t, first, page, w.admin)
          const ties = yield* checking.ties(w.t, first, page, w.admin)
          yield* settle(w, first, { ties: [w.groups.sports] })
          const same = yield* checking.since(w.t, first, w.admin)

          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          yield* w.assessment.replaceScoreGroups(
            w.t,
            w.batchId,
            {
              groups: w.groupsNow.map((group) => ({
                ...group,
                cap: group.id === w.groups.conduct ? '4.00' : group.cap,
              })),
              expectedVersion: w.groupsVersion,
              reason: 'a lower ceiling',
            },
            w.admin,
          )
          const second = yield* drafted(w, 'Second')
          const beside = yield* checking.checks(w.t, second, w.admin)
          const differences = yield* checking.differences(w.t, second, 'previous', page, w.admin)
          return {
            before,
            checked,
            uncounted: uncounted.items.map(({ displayName, itemTitle, status, savedAt }) => [
              displayName,
              itemTitle,
              status,
              savedAt !== null,
            ]),
            ties: ties.items.map(({ place, total, people }) => [
              place,
              total,
              people.map(({ name }) => name),
            ]),
            same,
            beside,
            differences: differences.items.map(
              ({ name, from, to, placeFrom, placeTo, items, kind }) => [
                kind,
                name,
                from,
                to,
                placeFrom,
                placeTo,
                items.map((item) => [differences.titles.get(item.itemId), item.from, item.to]),
              ],
            ),
            none: (yield* checking.differences(w.t, first, 'previous', page, w.admin)).total,
          }
        }),
      ),
    )
    expect(seen.before).toEqual({
      uncounted: { reviewing: 1, unsent: 0 },
      ties: { people: 2, groups: 1 },
      previous: null,
      checked: null,
    })
    expect(seen.checked).toBe(true)
    expect(seen.uncounted).toEqual([['王五', 'Race', 'in_review', true]])
    expect(seen.ties).toEqual([[2, 300, ['李四', '张三']]])
    // a draft written since is nobody's result
    expect(seen.same).toMatchObject({ people: 0, up: 0, down: 0, rules: [] })
    expect(seen.beside.uncounted).toEqual({ reviewing: 0, unsent: 1 })
    expect(seen.beside.previous).toMatchObject({
      name: 'First',
      people: 2,
      up: 1,
      down: 0,
      rules: [{ kind: 'group-limited', name: 'Conduct', from: '5.00', to: '4.00' }],
    })
    expect(seen.differences).toEqual([
      ['changed', '王五', 100, 300, 4, 2, [['Race', '0.00', '2.00']]],
      ['changed', '张三', 700, 600, 1, 1, []],
    ])
    expect(seen.none).toBe(0)
  })

  it('is taken of a moment somebody chose by what the round had then', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('read-moments')
          const { choosing } = w.publications
          yield* Effect.sleep(1100)
          const then = Math.floor(Date.now() / 1000) * 1000
          yield* Effect.sleep(Math.max(0, then + 1100 - Date.now()))
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          yield* Effect.sleep(1100)
          const span = (yield* choosing.span(w.t, w.batchId, w.admin))!
          return {
            steps: [span.steps.length, span.steps[0]!.reviewing, span.steps.at(-1)!.reviewing],
            most: Math.max(...span.steps.map(({ reviewing }) => reviewing)),
            within: span.steps.every(({ at }) => at >= span.from - 1000 && at <= span.to),
            before: yield* choosing.counts(w.t, w.batchId, then, w.admin),
            now: yield* choosing.counts(w.t, w.batchId, null, w.admin),
            moved: yield* choosing.moved(w.t, w.batchId, then, w.admin),
            early: yield* refused(choosing.counts(w.t, w.batchId, span.from - 5000, w.admin)),
          }
        }),
      ),
    )
    expect(seen.steps[0]).toBe(37)
    expect(seen.steps[2]).toBe(0)
    expect(seen.most).toBeGreaterThan(0)
    expect(seen.within).toBe(true)
    expect(seen.before).toEqual({ people: 5, counted: 6, reviewing: 1, unsent: 0 })
    expect(seen.now).toEqual({ people: 5, counted: 7, reviewing: 0, unsent: 0 })
    expect(seen.moved).toBe(1)
    expect(seen.early).toBe('before-round-began')
  })

  it('goes out as a workbook, with as much as was asked for', async () => {
    const { plain, whole } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('read-export')
          const { exporting, showing } = w.publications
          const id = yield* drafted(w)
          yield* settle(w, id, { ranks: [w.types.clazz, w.types.school] })
          yield* confirmed(w, id)
          yield* showing.see(w.t, id, w.principal(w.users.li))
          const least = {
            unitId: null,
            unseen: false,
            ranks: false,
            numbers: false,
            units: false,
            groups: false,
            items: false,
            claims: false,
            seen: false,
            split: null,
          }
          const write = (request: Partial<Parameters<typeof exporting.write>[2]>) =>
            exporting.write(w.t, id, { ...least, ...request }, 'en-US', w.admin)
          return {
            plain: yield* write({ unitId: w.units.classA1, unseen: true }),
            whole: yield* write({
              ranks: true,
              numbers: true,
              units: true,
              groups: true,
              items: true,
              claims: true,
              seen: true,
              split: w.types.college,
            }),
          }
        }),
      ),
    )
    const cells = async (bytes: Uint8Array, name: string) => {
      const table = readTable(await openWorkbook(bytes), name, { headerRow: 1 })
      return {
        heads: table.headers.map(({ text }) => text),
        rows: table.rows.map(({ cells: row }) =>
          table.headers.map(({ column }) => row[column] ?? ''),
        ),
      }
    }
    const few = await cells(plain, 'First')
    expect(few.heads).toEqual(['Name', 'Total'])
    expect(few.rows.map(([name]) => name)).toEqual(['张三', '张三'])
    const college = await cells(whole, 'College A')
    expect(college.heads).toEqual([
      'Rank in School',
      'Rank in Class',
      expect.any(String),
      'Name',
      'Class',
      'College',
      'School',
      'Conduct',
      'Sports',
      'Service',
      'Granted',
      'Offence',
      'Race',
      'Total',
      'First viewed',
    ])
    expect(college.rows).toHaveLength(4)
    expect(college.rows[1]!.at(-1)).not.toBe('')
    expect((await cells(whole, 'College B')).rows).toHaveLength(1)
    const claims = await cells(whole, 'Entries')
    expect(claims.rows.filter((row) => row.includes('Approved'))).toHaveLength(6)
    expect(claims.rows.filter((row) => row.includes('Under review'))).toHaveLength(1)
  })
})
