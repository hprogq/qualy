import { Pool, type PoolClient } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolvePluginModuleUrl } from '@qualy/assembly/host'
import {
  createTestContext,
  postgresAvailable,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { manifestPath } from '../lib/manifest.ts'
import { openProduct, type Product } from '../lib/product.ts'
import { seedDemo, seedInstitution, type SeedOptions } from '../fixtures/seed.ts'

// An institution to work with, made by the product and safe to ask for again,
// and the example that may be put into it.

const ADMIN = { adminEmail: 'Admin@Example.edu', adminPassword: 'quiet seeds under snow' }

/** the recovery account's password digest, found by its address */
const ADMIN_CREDENTIAL = `select b.credential_hash from user_auth_bindings b
  join users u on u.tenant_id = b.tenant_id and u.id = b.user_id
  where u.email = 'admin@example.edu' and b.revoked_at is null`

describe.runIf(postgresAvailable)('an institution to work with', () => {
  let db: TestContext
  let pool: Pool
  let product: Product

  beforeAll(async () => {
    db = await createTestContext('seed')
    pool = new Pool({ connectionString: db.url })
    product = await openProduct({
      url: db.url,
      env: { NODE_ENV: 'development' },
      hooks: ['rbac/permission-catalog'],
    })
  }, 120_000)
  afterAll(async () => {
    await product?.close()
    await pool?.end()
    await db?.dispose()
  })

  const seed = (options: Omit<SeedOptions, 'slug'> = {}) =>
    product.run(seedInstitution({ slug: 'law', ...options }))
  const inTransaction = async <T>(fn: (client: PoolClient) => Promise<T>) => {
    const client = await pool.connect()
    try {
      await client.query('begin')
      const result = await fn(client)
      await client.query('commit')
      return result
    } catch (error) {
      await client.query('rollback')
      throw error
    } finally {
      client.release()
    }
  }
  const demo = (password?: string) =>
    inTransaction((client) => seedDemo(client, { slug: 'law', password }))

  it('is made once, open and with its administrator, and is left alone after that', async () => {
    // nothing is made up for it: who administers it has to be said
    await expect(seed()).rejects.toThrow(/there is no institution law yet.*QUALY_ADMIN_EMAIL/)
    await expect(demo('demo-test-password-1')).rejects.toThrow(/there is no institution law/)
    // and one whose administrator could not have that password is not made by half
    await expect(seed({ ...ADMIN, adminPassword: 'the admin of it all' })).rejects.toThrow(
      /not acceptable/,
    )
    expect((await pool.query(`select 1 from tenants`)).rowCount).toBe(0)
    expect(await seed({ ...ADMIN, name: '法学院' })).toEqual({
      institution: 'created',
      admin: 'created',
    })
    const made = await pool.query(`select slug, name, enabled from tenants`)
    expect(made.rows).toEqual([{ slug: 'law', name: '法学院', enabled: true }])
    // no example without being asked for one
    expect((await pool.query(`select 1 from org_nodes`)).rowCount).toBe(1)
    const before = await pool.query(ADMIN_CREDENTIAL)
    expect(before.rows[0].credential_hash).toMatch(/^\$argon2/)

    // what somebody made of it in the product is theirs
    await pool.query(`update tenants set name = '改名大学', enabled = false`)
    await pool.query(`update org_types set name = '集团'`)
    expect(await seed({ ...ADMIN, name: '法学院', adminPassword: 'other words entirely' })).toEqual(
      {
        institution: 'unchanged',
        admin: 'unchanged',
      },
    )
    const after = await pool.query(`select name, enabled from tenants`)
    expect(after.rows).toEqual([{ name: '改名大学', enabled: false }])
    expect((await pool.query(`select name from org_types`)).rows).toEqual([{ name: '集团' }])
    expect((await pool.query(ADMIN_CREDENTIAL)).rows).toEqual(before.rows)
  })

  it('sets its administrator another password only when that is asked for by name', async () => {
    const before = await pool.query(ADMIN_CREDENTIAL)
    await expect(seed({ resetAdminPassword: true })).rejects.toThrow(/QUALY_ADMIN_PASSWORD/)
    // the rule the sign-in page holds a password to
    await expect(seed({ adminPassword: 'short', resetAdminPassword: true })).rejects.toThrow(
      /not acceptable/,
    )
    const secret = 'a brand new password'
    expect(await seed({ adminPassword: secret, resetAdminPassword: true })).toMatchObject({
      admin: 'reset',
    })
    const after = await pool.query(ADMIN_CREDENTIAL)
    expect(after.rows[0].credential_hash).not.toBe(before.rows[0].credential_hash)
    const { verifyPassword } = (await import(
      resolvePluginModuleUrl('@qualy/plugin-auth-local/password', manifestPath())
    )) as typeof import('../../packages/plugins/base/auth-local/src/password.ts')
    expect(await verifyPassword(after.rows[0].credential_hash, secret)).toBe(true)
  })

  it('gives a link where no password was said, and several stand side by side', async () => {
    const arts = await product.run(seedInstitution({ slug: 'arts', adminEmail: ADMIN.adminEmail }))
    expect(arts).toMatchObject({ institution: 'created', admin: 'created' })
    expect(arts.link).toMatch(/\/reset-password#token=/)
    expect((await pool.query(`select slug from tenants order by slug`)).rows).toEqual([
      { slug: 'arts' },
      { slug: 'law' },
    ])
  })

  it('holds an example on demand, which is put in once', async () => {
    await expect(demo()).rejects.toThrow(/QUALY_DEMO_PASSWORD/)
    // four types and their chain, and the rule hanging the college under
    // whatever the root stands on; a role with six permissions, which the
    // manager holds over the college. No user type receives anything: what a
    // kind of person may do is decided entirely by the roles they hold.
    expect(await demo('demo-test-password-1')).toEqual({
      orgTypes: 4,
      rules: 4,
      nodes: 4,
      userTypes: 2,
      users: 2,
      roles: 1,
      rolePermissions: 6,
      grants: 1,
    })

    // The invariant both plugins can break, asked of the whole tenant at
    // once: every enabled person stands where their type permits, and a
    // system identity stands at the root. Checked here because this is the
    // one place a migration and a seed have both just run.
    const violations = await pool.query(`
      select count(*)::int as count
      from users u
      join user_types t on t.tenant_id = u.tenant_id and t.id = u.user_type_id
      join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
      where not case
        when t.is_system then n.parent_id is null
        when t.placement_mode = 'unrestricted' then true
        else exists (
          select 1 from user_type_allowed_org_types a
          where a.tenant_id = u.tenant_id and a.user_type_id = u.user_type_id
            and a.org_type_id = n.org_type_id)
      end`)
    expect(violations.rows[0].count).toBe(0)

    // and every type says which of the two it means, rather than leaving it
    // to be inferred from whether a list happens to be empty
    const modes = await pool.query(
      `select t.code, t.placement_mode from user_types t join tenants n on n.id = t.tenant_id where n.slug = 'law' order by t.code`,
    )
    expect(modes.rows.map((row) => [row.code, row.placement_mode])).toEqual([
      ['faculty', 'allow-list'],
      ['student', 'allow-list'],
      // the system identity is pinned to the root by rule, not by a stored
      // allow-list that nothing consults
      ['system-account', 'unrestricted'],
    ])

    expect(Object.values(await demo('demo-test-password-1')).every((more) => more === 0)).toBe(true)

    const depths = await pool.query(
      `select o.name, o.depth, nlevel(o.path) as levels from org_nodes o join tenants n on n.id = o.tenant_id where n.slug = 'law' order by o.path`,
    )
    expect(depths.rows.map((row) => [row.name, row.depth, Number(row.levels)])).toEqual([
      ['法学院', 0, 1],
      ['软件学院', 1, 2],
      ['2023级', 2, 3],
      ['计算机科学与技术', 3, 4],
      ['软件2023级1班', 4, 5],
    ])
  })
})
