import { Effect } from 'effect'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { keptPublications } from '../src/server/keeping.ts'
import { confirmed, detailOf, drafted, ok, run, world } from './support/world.ts'

// What the statistics of a round are told of its publications: which there
// are, and what each says everybody came to, question by question.

describe.runIf(postgresAvailable)('the publications a round can be read of', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('publication-keeping')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('are the confirmed ones, each as it was taken', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('keeping')
          const kept = yield* keptPublications.bind
          const first = yield* drafted(w)
          const draft = yield* kept.list(w.t, w.batchId)
          const early = yield* kept.read(w.t, w.batchId, first)
          yield* confirmed(w, first)
          // the round goes on, and the copy stays what it was
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          yield* drafted(w, 'Second', null, first)
          const { publication } = yield* detailOf(w, first)
          const accounts = yield* w.publications.reading.accounts(
            w.t,
            first,
            { page: 1, limit: 50 },
            w.admin,
          )
          return {
            first,
            draft,
            early,
            publication,
            totals: accounts.items.map(({ total }) => total),
            list: yield* kept.list(w.t, w.batchId),
            read: yield* kept.read(w.t, w.batchId, first),
            other: yield* kept.read(w.t, '01900000-0000-7000-8000-000000000000', first),
          }
        }),
      ),
    )
    // nobody is told of one before it is confirmed
    expect(told.draft).toEqual([])
    expect(told.early).toBeNull()
    expect(told.list).toEqual([
      {
        id: told.first,
        name: told.publication.name,
        moment: { at: told.publication.asOf, position: expect.any(String) },
        mark: expect.any(String),
      },
    ])
    const { read } = told
    expect(read!.people).toHaveLength(told.totals.length)
    const sums = read!.people.map(({ items }) =>
      Object.values(items).reduce((sum, amount) => sum + Math.round(Number(amount) * 100), 0),
    )
    // question by question, before the limits of the groups take anything: the
    // first of them came to 900, of which a group let 700 count
    expect(sums.toSorted((a, b) => b - a)).toEqual([900, ...told.totals.slice(1)])
    expect(told.totals[0]).toBe(700)
    expect(read!.people[0]!.units[0]).toEqual({
      id: expect.any(String),
      typeId: expect.any(String),
      name: expect.any(String),
    })
    expect(read!.groups.length).toBeGreaterThan(0)
    expect(read!.items.every(({ channels }) => Array.isArray(channels))).toBe(true)
    // a round is only told of its own
    expect(told.other).toBeNull()
  })
})
