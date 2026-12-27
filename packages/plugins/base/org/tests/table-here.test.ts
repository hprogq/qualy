import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, databaseFor, postgresAvailable } from '@qualy/plugin-database/testkit'
import type { Narrowing, TableOrder } from '@qualy/table'
import { tableHere } from '@qualy/table/here'
import { readTable } from '@qualy/table/read'
import { entities } from '../src/db/entities.ts'
import { db as orgDb } from '../src/server/db.ts'

// A list that is whole in the browser is told there what its columns hold. It
// has to come to what the same rows come to in the database, or the same head
// of a table would mean two things on two pages.

interface Row {
  readonly id: string
  readonly at: number
  readonly kind: string | null
  readonly many: number | null
  readonly words: string | null
}

/** rows of every sort, the same ones each time */
const made = (count: number): readonly Row[] => {
  let seed = 11
  const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  return Array.from({ length: count }, (_, at) => ({
    id: `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`,
    at,
    kind: next() < 0.1 ? null : ['a', 'b', 'c'][Math.floor(next() * 3)]!,
    many: next() < 0.15 ? null : Math.floor(next() * 40),
    words: next() < 0.2 ? null : 'w'.repeat(1 + Math.floor(next() * 5)),
  }))
}

const asked: readonly { name: string; narrowings: readonly Narrowing[]; order: TableOrder }[] = [
  { name: 'everything', narrowings: [], order: { column: 'many', down: false } },
  {
    name: 'one column narrowed',
    narrowings: [{ column: 'kind', values: ['a', 'c'] }],
    order: { column: 'many', down: true },
  },
  {
    name: 'two of them, one along its scale',
    narrowings: [
      { column: 'kind', values: ['b'] },
      { column: 'many', from: 5, to: 30 },
    ],
    order: { column: 'words', down: false },
  },
  {
    name: 'nothing left',
    narrowings: [
      { column: 'kind', values: ['z'] },
      { column: 'many', from: 100, to: null },
    ],
    order: { column: 'kind', down: true },
  },
]

describe.runIf(postgresAvailable)('a table whose rows are all at hand', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('table-here')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  const stored = (rows: readonly Row[], one: (typeof asked)[number]) =>
    Effect.runPromise(
      Effect.provide(
        orgDb.query((k) =>
          readTable(k, {
            rows: sql`
              select id, null::uuid as person, null::ltree as place,
                     to_timestamp(at) as since, kind, many, words
                from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
                  as r (id uuid, at int, kind text, many int, words text)`,
            standing: [
              { key: 'kind', kind: 'choice', said: sql`b.kind` },
              { key: 'many', kind: 'number', size: sql`b.many::float8` },
              { key: 'words', kind: 'text', said: sql`b.words` },
            ],
            told: [],
            narrowings: one.narrowings,
            under: null,
            order: one.order,
            page: 1,
            limit: 500,
            focus: null,
          }),
        ),
        databaseFor(db.url, { entities: [...entities] }),
      ),
    )

  it.each(asked)('comes to what the database says of it: $name', async (one) => {
    const rows = made(157)
    const here = tableHere({
      rows,
      columns: [
        { key: 'kind', kind: 'choice', said: (row) => row.kind },
        { key: 'many', kind: 'number', size: (row) => row.many },
        { key: 'words', kind: 'text', said: (row) => row.words },
      ],
      narrowings: one.narrowings,
      order: one.order,
      page: 1,
      limit: 500,
    })
    const there = await stored(rows, one)
    expect(here.total).toBe(there.total)
    expect(here.rows.map(({ id }) => id)).toEqual(there.rows.map(({ id }) => id))
    for (const facts of there.facts) {
      const own = here.facts.find(({ column }) => column === facts.column)!
      const { scale, lengths, ...said } = facts
      expect(own).toMatchObject(said)
      expect(own.lengths?.most).toBe(lengths?.most)
      expect(own.lengths?.mean ?? 0).toBeCloseTo(lengths?.mean ?? 0, 9)
      expect(own.scale === null).toBe(scale === null)
      if (scale === null || own.scale === null) continue
      expect(own.scale.bins).toEqual(scale.bins)
      expect(own.scale.few).toEqual(scale.few)
      for (const figure of ['least', 'quarter', 'middle', 'threeQuarters', 'most', 'mean'] as const)
        expect(own.scale[figure]).toBeCloseTo(scale[figure], 9)
      expect(own.scale.deviation ?? 0).toBeCloseTo(scale.deviation ?? 0, 9)
    }
    // a column the database says nothing of holds nothing here either
    for (const own of here.facts)
      if (!there.facts.some(({ column }) => column === own.column))
        expect(own.filled + own.blank).toBe(0)
  })
})
