import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, lineageBefore, postgresAvailable } from '@qualy/plugin-database/testkit'
import { MIGRATIONS_FOLDER, runMigrations } from '@qualy/plugin-database/migrator'

// What was decided about a publication before places could be told in several
// kinds of unit means the same afterwards, on the publication and in the
// record of who decided it.

const TARGET = '20261225214001_publication-settings.sql'
const CLASS = '019fd31f-0a15-7092-b49e-000000000001'

const before = (over: Record<string, unknown>) => ({
  others: 'total',
  items: [],
  within: CLASS,
  ranks: false,
  rankWithin: null,
  ties: [],
  ...over,
})
const after = (over: Record<string, unknown>) => ({
  others: 'total',
  items: [],
  within: CLASS,
  order: 'name',
  numbers: false,
  ranks: [],
  ties: [],
  ...over,
})

describe.runIf(postgresAvailable)('the settings of publications there already are', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let settings: readonly unknown[] = []
  let record: readonly unknown[] = []

  beforeAll(async () => {
    db = await createTestContext('publication-settings', {
      migrationsFolder: lineageBefore(TARGET, 'publication-settings'),
    })
    const id = async (text: string, params: readonly unknown[]) =>
      (await db.row<{ id: string }>(`${text} returning id`, params)).id
    const tenant = await id(`insert into tenants (slug, name) values ('upgrade', $1)`, ['Upgrade'])
    const batch = await id(
      `insert into assessment_batches (tenant_id, name, material_range)
       values ($1, 'Round', daterange('2026-03-01', '2026-09-01'))`,
      [tenant],
    )
    const publication = (name: string, audience: unknown) =>
      id(
        `insert into assessment_publications
           (tenant_id, batch_id, name, as_of, position, round, people, content_hash, made_at,
            made_by, audience, confirmed_at, confirmed_by, opens_at)
         values ($1, $2, $3, now(), 1, '{}', 1, repeat('0', 64), now(), $4, $5::jsonb, now(), $4, now())`,
        [tenant, batch, name, CLASS, JSON.stringify(audience)],
      )
    await publication('none', before({}))
    await publication('round', before({ ranks: true }))
    const one = await publication('class', before({ ranks: true, rankWithin: CLASS }))
    const event = (kind: string, details: unknown) =>
      db.query(
        `insert into assessment_publication_events (tenant_id, publication_id, kind, actor_id, details)
         values ($1, $2, $3, $4, $5::jsonb)`,
        [tenant, one, kind, CLASS, JSON.stringify(details)],
      )
    await event('changed', {
      audience: { from: before({}), to: before({ ranks: true, rankWithin: CLASS }) },
    })
    await event('changed', { name: { from: 'a', to: 'b' } })
    await event('confirmed', { people: 1, audience: before({ ranks: true }) })
    await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
    settings = (
      await db.query<{ audience: unknown }>(
        `select audience from assessment_publications order by created_at, id`,
      )
    ).rows.map(({ audience }) => audience)
    record = (
      await db.query<{ details: unknown }>(
        `select details from assessment_publication_events order by id`,
      )
    ).rows.map(({ details }) => details)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('say the same in the new words', () => {
    expect(settings).toEqual([
      after({}),
      after({ ranks: ['round'], order: 'rank' }),
      after({ ranks: [CLASS], order: 'rank' }),
    ])
  })

  it('and so does the record of who decided them, which stays closed', async () => {
    expect(record).toEqual([
      { audience: { from: after({}), to: after({ ranks: [CLASS], order: 'rank' }) } },
      { name: { from: 'a', to: 'b' } },
      { people: 1, audience: after({ ranks: ['round'], order: 'rank' }) },
    ])
    await expect(
      db.query(`update assessment_publication_events set kind = 'made'`),
    ).rejects.toThrow(/not rewritten/)
  })
})
