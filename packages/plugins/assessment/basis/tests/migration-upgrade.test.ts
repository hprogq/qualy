import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MIGRATIONS_FOLDER, runMigrations } from '@qualy/plugin-database/migrator'
import { createTestContext, lineageBefore, postgresAvailable } from '@qualy/plugin-database/testkit'

// A dictionary somebody made while one of its columns had the names has the
// same rows told apart by that column afterwards.

const TARGET = '20261229070343_dictionary-keys.sql'
const SOMEBODY = '019fd31f-0a15-7092-b49e-000000000001'

describe.runIf(postgresAvailable)('the columns of dictionaries there already are', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let columns: readonly unknown[] = []
  let positions: readonly unknown[] = []

  beforeAll(async () => {
    db = await createTestContext('dictionary-keys', {
      migrationsFolder: lineageBefore(TARGET, 'dictionary-keys'),
    })
    const id = async (text: string, params: readonly unknown[]) =>
      (await db.row<{ id: string }>(`${text} returning id`, params)).id
    const tenant = await id(`insert into tenants (slug, name) values ('upgrade', $1)`, ['Upgrade'])
    const type = await id(`insert into org_types (tenant_id, name) values ($1, 'Unit')`, [tenant])
    const unit = await id(
      `insert into org_nodes (tenant_id, org_type_id, name, path) values ($1, $2, 'Unit', 'a')`,
      [tenant, type],
    )
    const dictionary = await id(
      `insert into dictionaries (tenant_id, org_node_id, name, created_at, created_by, updated_at, updated_by)
       values ($1, $2, 'List', now(), $3, now(), $3)`,
      [tenant, unit, SOMEBODY],
    )
    const edition = (number: number, own: unknown) =>
      db.query(
        `insert into dictionary_editions
           (tenant_id, dictionary_id, number, state, name, columns, created_at, created_by, updated_at, updated_by)
         values ($1, $2, $3, 'draft', 'List', $4::jsonb, now(), $5, now(), $5)`,
        [tenant, dictionary, number, JSON.stringify(own), SOMEBODY],
      )
    await edition(1, [
      { key: 'b', name: 'Level', kind: 'choice', role: null, options: ['one', 'two'] },
      { key: 'a', name: 'Name', kind: 'text', role: 'name' },
      { key: 'c', name: 'Short', kind: 'text', role: 'other-names' },
    ])
    await edition(2, [])
    await db.query(
      `insert into dictionary_rows (tenant_id, dictionary_id, key, since, position, cells, changed_at, changed_by)
       values ($1, $2, $3, 1, 7, '{"a":"x"}', now(), $3)`,
      [tenant, dictionary, SOMEBODY],
    )
    await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
    columns = (
      await db.query<{ columns: unknown }>(
        `select columns from dictionary_editions order by number`,
      )
    ).rows.map((row) => row.columns)
    positions = (
      await db.query<{ position: unknown; offered: unknown }>(
        `select position, offered from dictionary_rows`,
      )
    ).rows
  })
  afterAll(() => db?.dispose())

  it('tell its rows apart by what had their names, and by nothing else', () => {
    expect(columns).toEqual([
      [
        { key: 'b', name: 'Level', kind: 'choice', prime: false, options: ['one', 'two'] },
        { key: 'a', name: 'Name', kind: 'text', prime: true },
        { key: 'c', name: 'Short', kind: 'text', prime: false },
      ],
      [],
    ])
  })

  it('leave every row where it stood, with nothing to decide about it', () => {
    expect(positions).toEqual([{ position: 7, offered: null }])
  })
})

describe.runIf(postgresAvailable)('the clauses that were published there already are', () => {
  const LEVELS = '20261229081401_charter-levels.sql'
  let db: Awaited<ReturnType<typeof createTestContext>>
  afterAll(() => db?.dispose())

  it('say all they say in their own words, and those nobody published say it later', async () => {
    db = await createTestContext('charter-levels', {
      migrationsFolder: lineageBefore(LEVELS, 'charter-levels'),
    })
    const id = async (text: string, params: readonly unknown[]) =>
      (await db.row<{ id: string }>(`${text} returning id`, params)).id
    const tenant = await id(`insert into tenants (slug, name) values ('levels', $1)`, ['Levels'])
    const type = await id(`insert into org_types (tenant_id, name) values ($1, 'Unit')`, [tenant])
    const unit = await id(
      `insert into org_nodes (tenant_id, org_type_id, name, path) values ($1, $2, 'Unit', 'b')`,
      [tenant, type],
    )
    const file = await id(
      `insert into storage_attachments (id, tenant_id, owner_user_id, backend, filename, declared_mime,
         size, integrity_algorithm, integrity_value, storage_key, status, bound_at)
       values (uuidv7(), $1, $2, 'local', 'a.pdf', 'application/pdf', 1, 'sha256', 'x', 'k', 'bound', now())`,
      [tenant, SOMEBODY],
    )
    const charter = await id(
      `insert into charters (tenant_id, org_node_id, created_at, created_by, updated_at)
       values ($1, $2, now(), $3, now())`,
      [tenant, unit, SOMEBODY],
    )
    for (const [number, state] of [
      [1, 'published'],
      [2, 'proofreading'],
    ] as const) {
      const edition = await id(
        `insert into charter_editions (tenant_id, charter_id, number, state, attachment_id, file_name,
           title, created_at, created_by, updated_at, updated_by, published_at, published_by,
           tidying, drafts)
         values ($1, $2, $3, $4::varchar, $5, 'a.pdf', 'Rules', now(), $6, now(), $6,
           case when $4::varchar = 'published' then now() end,
           case when $4::varchar = 'published' then $6::uuid end,
           case when $4::varchar = 'published' then 'done' else 'drafted' end,
           case when $4::varchar = 'published' then null
             else '{"points":[],"disputes":[],"open":[]}'::jsonb end)`,
        [tenant, charter, number, state, file, SOMEBODY],
      )
      await db.query(
        `insert into charter_clauses (tenant_id, edition_id, kind, position, depth, label, topic, body)
         values ($1, $2, 'section', 0, 0, 'I', 'Hours', ''), ($1, $2, 'clause', 1, 1, '1', '', 'Hours count.')`,
        [tenant, edition],
      )
    }
    await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
    const { rows } = await db.query<{ state: string; whole: string; label: string | null }>(
      `select e.state, c.whole, e.label from charter_clauses c
       join charter_editions e on e.id = c.edition_id order by e.number, c.position`,
    )
    expect(rows).toEqual([
      { state: 'published', whole: '', label: null },
      { state: 'published', whole: 'Hours count.', label: null },
      { state: 'proofreading', whole: '', label: null },
      { state: 'proofreading', whole: '', label: null },
    ])
    // what a model proposed by the clauses there were then is asked for anew, by the paragraphs of the file
    const { rows: proposed } = await db.query<{ tidying: string; none: boolean }>(
      `select tidying, drafts is null as none from charter_editions order by number`,
    )
    expect(proposed).toEqual([
      { tidying: 'done', none: true },
      { tidying: 'proposed', none: true },
    ])
  })
})
