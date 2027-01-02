import { Context, Effect, Exit, Layer, Scope } from 'effect'
import { sql, type RawBuilder } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { headlessGraph, headlessHost } from '@qualy/api-kit/headless'
import { lockPathFor, readLock, resolveAssembly } from '@qualy/assembly'
import { loadAssembly } from '@qualy/assembly/runtime'
import { SystemAccounts } from '@qualy/auth-contract/system-account'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { CliCommands, type CliRefused, type RuntimeCliCommand } from '@qualy/plugin-kit/cli'
import { Plugin } from '@qualy/plugin-kit'
import tenancy from '@qualy/plugin-tenancy'
import { manifestPath } from '../src/manifest.ts'

// The tenants of a deployment, from the commands an operator types to
// the rows every plugin keeps: over the whole product as its command line
// builds it, with one database and several tenants in it.

const commands = new Map(
  Plugin.contributionsOf(tenancy, CliCommands).map((command) => [command.name, command]),
)

describe.runIf(postgresAvailable)('the tenants of a deployment', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let scope: Scope.Closeable
  let product: Context.Context<unknown>

  beforeAll(async () => {
    db = await createTestContext('tenants')
    const manifest = manifestPath()
    const resolution = await resolveAssembly({
      manifestPath: manifest,
      previousLock: readLock(lockPathFor(manifest)),
    })
    const graph = headlessGraph(loadAssembly(resolution, { host: [headlessHost] }), {
      env: {
        ...process.env,
        DATABASE_URL: db.url,
        NODE_ENV: 'development',
        QUALY_MIGRATIONS: 'off',
        QUALY_MAIL_RESEND_API_KEY: 're_test_only',
        QUALY_PUBLIC_URL: 'https://qualy.example.edu',
      },
    }) as Layer.Layer<unknown, unknown>
    scope = await Effect.runPromise(Scope.make())
    product = await Effect.runPromise(Layer.buildWithScope(graph, scope))
  }, 120_000)
  afterAll(async () => {
    if (scope) await Effect.runPromise(Scope.close(scope, Exit.void))
    await db?.dispose()
  })

  const within = <A, E>(effect: Effect.Effect<A, E, any>) => {
    const whole: Effect.Effect<A, E> = Effect.provideContext(effect, product as never) as never
    return Effect.runPromiseExit(whole)
  }

  /** what is said on the terminal when the command is typed, and the code it ends with */
  const qualy = async (name: string, ...args: readonly string[]) => {
    const said: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((line: string) => void said.push(line))
    try {
      const { run } = await (commands.get(name) as RuntimeCliCommand).load()
      const exit = await within(run({ args }))
      if (Exit.isSuccess(exit)) return { code: 0, said: said.join('\n') }
      const refused = exit.cause.reasons.find((reason) => reason._tag === 'Fail')
      if (refused === undefined) throw new Error(String(exit.cause), { cause: exit.cause })
      const { message, exitCode } = refused.error as CliRefused
      return { code: exitCode, said: message }
    } finally {
      log.mockRestore()
    }
  }

  const rows = async <T>(query: RawBuilder<T>): Promise<readonly T[]> => {
    const exit = await within(runSql(query))
    if (Exit.isSuccess(exit)) return exit.value.rows
    throw new Error(String(exit.cause), { cause: exit.cause })
  }

  it('makes one closed, with all it begins with and nobody able to sign in', async () => {
    const made = await qualy(
      'create',
      'law',
      '--name=法学院',
      '--admin-email=Dean@Law.example',
      '--storage=20GB',
    )
    expect(made).toMatchObject({ code: 0 })
    expect(made.said).toContain('law is made: 法学院')
    expect(made.said).toContain('qualy tenant enable law')

    const [tenant] = await rows(sql`select enabled, listed, expires_at from tenants`)
    expect(tenant).toEqual({ enabled: false, listed: true, expires_at: null })
    // one unit named like it, one kind of unit, one door, one account at the
    // root, and the office that reaches every capability there is
    expect(
      await rows(sql`
        select n.name as unit, t.name as kind, n.depth, nlevel(n.path) as levels
          from org_nodes n join org_types t on t.id = n.org_type_id`),
    ).toEqual([{ unit: '法学院', kind: '机构', depth: 0, levels: 1 }])
    expect(
      await rows(sql`
        select u.display_name, u.email, y.code, y.is_system, n.parent_id is null as at_root,
               r.system_key, r.permission_mode, g.org_node_id
          from users u
          join user_types y on y.id = u.user_type_id
          join org_nodes n on n.id = u.primary_org_node_id
          join role_grants g on g.user_id = u.id
          join roles r on r.id = g.role_id`),
    ).toEqual([
      {
        display_name: '系统管理员',
        email: 'dean@law.example',
        code: 'system-account',
        is_system: true,
        at_root: true,
        system_key: 'tenant-admin',
        permission_mode: 'all-active',
        org_node_id: null,
      },
    ])
    // it stands first on the sign-in page, which has nothing else to offer
    expect(
      await rows(sql`select code, name, prominence, is_system, enabled from auth_providers`),
    ).toEqual([
      { code: 'local', name: '邮箱密码', prominence: 'primary', is_system: true, enabled: true },
    ])
    // the people of the tenant read that the system did it, and not with what
    expect(
      await rows(sql`select action_code, actor_kind, actor_label, source from audit_events`),
    ).toEqual([
      { action_code: 'tenancy.create', actor_kind: 'system', actor_label: null, source: 'cli' },
    ])

    const shown = await qualy('show', 'law')
    expect(shown.said).toMatch(/address +https:\/\/law\.qualy\.example\.edu/)
    expect(shown.said).toMatch(/state +closed/)
    expect(shown.said).toMatch(/--storage +0 B of 20 GB \(0%\), given to it/)
    expect(shown.said).toMatch(/--ai +0 of 40,000 credits in 30 days \(0%\)$/m)
    expect(shown.said).toContain('no password yet, never used')
  })

  it('refuses a name nobody could go to, one that is taken, and what it does not know', async () => {
    const create = (slug: string, ...more: readonly string[]) =>
      qualy('create', slug, '--name', 'X', '--admin-email', 'x@x.example', ...more)
    for (const [refused, why] of [
      [await create('Law'), '"Law" cannot be an address'],
      [await create('files'), "kept for the deployment's own use"],
      [await create('law'), 'law is the address of 法学院 already'],
      [await create('arts', '--ai', 'lots'), '--ai lots is no amount'],
      [await create('arts', '--expires', '2027-02-30'), '--expires 2027-02-30 is no date'],
      [await create('arts', '--colour', 'red'), "Unknown option '--colour'"],
      [await qualy('create', 'arts', '--name', 'X'), 'needs --name and --admin-email'],
      [
        await qualy('create', 'arts', '--name', ' 法学院 ', '--admin-email', 'x@x.example'),
        'law goes by the name 法学院 already',
      ],
      [
        await qualy('create', 'arts', '--name', 'X', '--admin-email', 'nobody'),
        'not an email address',
      ],
      [await qualy('show', 'arts'), 'there is no tenant arts'],
      [await qualy('enable'), 'which tenant?'],
    ] as const) {
      expect(refused.code).toBeGreaterThan(0)
      expect(refused.said).toContain(why)
    }
    // nothing of any of them was left behind
    expect(await rows(sql`select slug from tenants`)).toEqual([{ slug: 'law' }])
  })

  it('opens it with a link for the first password, until one is set', async () => {
    const opened = await qualy('enable', 'law')
    expect(opened.said).toContain('law is open: https://law.qualy.example.edu')
    expect(opened.said).toContain('dean@law.example sets a password here, once, until ')
    expect(opened.said).toMatch(
      /https:\/\/law\.qualy\.example\.edu\/reset-password#token=\S{43}&first=1/,
    )
    // whoever looks at it again before then is given another
    expect((await qualy('enable', 'law')).said).toContain('law is open already')
    expect((await qualy('enable', 'law')).said).toContain('#token=')
    await rows(sql`
      insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, credential_hash)
      select u.tenant_id, u.id, p.id, 'digest' from users u join auth_providers p on p.tenant_id = u.tenant_id`)
    expect((await qualy('enable', 'law')).said).not.toContain('#token=')
    expect((await qualy('show', 'law')).said).toContain('password set')
  })

  it('changes what it is told to and says what was before, in the trail without the amounts', async () => {
    await qualy('create', 'arts', '--name', '艺术学院', '--admin-email', 'dean@law.example')
    // the name of another is not to be had
    const same = await qualy('set', 'law', '--name', '艺术学院')
    expect(same.said).toContain('arts goes by the name 艺术学院 already')
    const changed = await qualy(
      'set',
      'law',
      '--name',
      '法学与政治学院',
      '--slug',
      'graduate-law',
      '--ai=50,000',
      '--storage',
      'default',
      '--expires',
      '2999-12-31',
      '--hidden',
    )
    expect(changed.said).toMatch(/name +法学院 -> 法学与政治学院/)
    expect(changed.said).toMatch(/slug +law -> graduate-law/)
    expect(changed.said).toMatch(/expires +never -> 2999-12-31 23:59/)
    expect(changed.said).toMatch(/listed +listed -> hidden/)
    expect(changed.said).toMatch(/--ai +40,000 credits \(the usual\) -> 50,000 credits/)
    expect(changed.said).toMatch(/--storage +20 GB -> 64 GB \(the usual\)/)
    expect(changed.said).toContain('everybody signs in once more')
    // the root goes on bearing the tenant's name
    const units = await rows(
      sql`select n.name from org_nodes n join tenants t on t.id = n.tenant_id where t.slug = 'graduate-law'`,
    )
    expect(units).toEqual([{ name: '法学与政治学院' }])
    expect((await qualy('set', 'graduate-law', '--hidden')).said).toContain('like that already')
    expect((await qualy('set', 'graduate-law', '--slug', 'arts')).said).toContain(
      'arts is the address of 艺术学院 already',
    )
    expect((await qualy('show', 'arts')).said).toMatch(/--ai +0 of 40,000 credits/)

    const trail = await rows<{ action_code: string; details: unknown; source: string }>(sql`
      select e.action_code, e.details, e.source from audit_events e join tenants t on t.id = e.tenant_id
       where t.slug = 'graduate-law' order by e.id`)
    expect(trail.map(({ action_code }) => action_code)).toEqual([
      'tenancy.create',
      'tenancy.enable',
      ...Array.from({ length: 3 }, () => 'tenancy.administrator.link'),
      'tenancy.change',
    ])
    expect(new Set(trail.map(({ source }) => source))).toEqual(new Set(['cli']))
    // a tenant is told that it has more or less, and not how much
    const said = JSON.stringify(trail.at(-1)!.details)
    expect(said).toContain('limit_raised')
    expect(said).toContain('limit_usual')
    expect(said).not.toMatch(/50[, ]?000|20 ?GB|40[, ]?000/)
  })

  it('counts anew what was used up, and not the room that is taken', async () => {
    await rows(sql`
      insert into llm_calls (tenant_id, purpose, data_class, profile, status,
        reserved_cost_micros, cost_micros, reserved_credit_micros, credit_micros, created_at, settled_at)
      select id, 'test', 'synthetic', 'p', 'succeeded', 1, 1, 12500000000, 12500000000, now(), now()
        from tenants`)
    const use = async (slug: string) => /--ai +(.*)/.exec((await qualy('show', slug)).said)?.[1]
    expect(await use('graduate-law')).toBe('12,500 of 50,000 credits in 30 days (25%), given to it')
    expect(await use('arts')).toBe('12,500 of 40,000 credits in 30 days (31%)')
    const listed = (await qualy('list')).said
    expect(listed).toMatch(
      /graduate-law +法学与政治学院 +open, hidden +0 +12,500 \/ 50,000 credits/,
    )
    expect(listed).toContain('2 in all, 1 open. Together: People 0; AI 25,000 of 90,000 credits')
    expect((await qualy('reset', 'graduate-law', '--ai')).code).toBe(0)
    expect(await use('graduate-law')).toBe('0 of 50,000 credits in 30 days (0%), given to it')
    expect(await use('arts')).toBe('12,500 of 40,000 credits in 30 days (31%)')
    expect((await qualy('reset', 'graduate-law', '--storage')).said).toContain('nothing to count')
    expect((await qualy('reset', 'graduate-law')).code).toBe(2)
  })

  it('closes one at once, and ends every session of it and of no other', async () => {
    await qualy('enable', 'arts')
    await rows(sql`
      insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
      select u.tenant_id, u.id, p.id, md5(u.id::text) || md5(u.id::text), now() + interval '1 day'
        from users u join auth_providers p on p.tenant_id = u.tenant_id`)
    const closed = await qualy('disable', 'graduate-law')
    expect(closed.said).toContain('1 session(s) ended')
    expect((await qualy('disable', 'graduate-law')).said).toContain('closed already')
    expect(
      await rows(sql`select t.slug from sessions s join tenants t on t.id = s.tenant_id`),
    ).toEqual([{ slug: 'arts' }])
  })

  it('hands the system account to another address, which another tenant may have too', async () => {
    const moved = await qualy('admin', 'graduate-law', '--email', 'New.Dean@law.example')
    expect(moved.said).toContain('is new.dean@law.example now')
    expect(moved.said).toContain('new.dean@law.example sets a password here')
    expect(moved.said).toContain('the link works once it is open')
    const exit = await within(
      Effect.gen(function* () {
        const [law] = (yield* runSql<{ id: string }>(
          sql`select id from tenants where slug = 'graduate-law'`,
        )).rows
        return yield* (yield* SystemAccounts).find(law!.id)
      }),
    )
    expect(Exit.isSuccess(exit) && exit.value).toMatchObject({ ready: false })
    expect((await qualy('admin', 'arts')).said).toContain('dean@law.example sets a password here')
  })

  it('deletes one that was never used, once it is closed and named again, and no other', async () => {
    await qualy('create', 'oops', '--name', '建错了', '--admin-email', 'x@x.example', '--now')
    expect((await qualy('delete', 'oops', '--confirm', 'oops')).said).toContain('close it first')
    await qualy('disable', 'oops')
    expect((await qualy('delete', 'oops', '--confirm', 'opos')).said).toContain('left as it is')
    // nobody is at a terminal here to be asked
    expect((await qualy('delete', 'oops')).said).toContain('--confirm oops')
    expect((await qualy('delete', 'oops', '--confirm', 'oops')).said).toBe('oops is deleted')
    expect(await rows(sql`select slug from tenants order by slug`)).toEqual([
      { slug: 'arts' },
      { slug: 'graduate-law' },
    ])
    // somebody signed in to this one, so what is in it stays
    await rows(sql`
      insert into sign_in_events (tenant_id, provider_id, provider_type, provider_code, outcome)
      select p.tenant_id, p.id, p.type, p.code, 'success' from auth_providers p
        join tenants t on t.id = p.tenant_id where t.slug = 'graduate-law'`)
    expect((await qualy('delete', 'graduate-law', '--confirm', 'graduate-law')).said).toContain(
      'has been used',
    )
  })

  it('keeps on record what was done to all of them, by whom, also of one that is gone', async () => {
    const all = await qualy('log')
    expect(all.said).toMatch(/oops {2}delete {2}by \S+\n {4}name: 建错了/)
    expect(all.said).toContain('--ai: 40,000 credits (the usual) -> 50,000 credits')
    // found by the slug it has now and by the one it had
    for (const slug of ['law', 'graduate-law']) {
      const { said } = await qualy('log', slug)
      expect(said).toContain('slug: law -> graduate-law')
      expect(said).not.toContain('oops')
    }
    expect((await qualy('log', '--page', '9')).said).toContain('page 1 of 1')
    expect((await qualy('log', '--page', 'x')).code).toBe(2)
    // what a link opens is nowhere in it
    const [{ kept }] = (await rows<{ kept: string }>(
      sql`select string_agg(details, ' ') as kept from tenant_operations`,
    )) as [{ kept: string }]
    expect(kept).not.toContain('token')
  })
})
