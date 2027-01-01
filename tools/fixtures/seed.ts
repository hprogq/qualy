import type { PoolClient } from 'pg'
import { Data, Effect, Option } from 'effect'
import { resolvePluginModuleUrl } from '@qualy/assembly/host'
import { LOCAL_PROVIDER_CODE } from '@qualy/plugin-auth/constants'
import { Iam } from '@qualy/plugin-auth/server'
import { transaction } from '@qualy/plugin-database/server'
import { create, enable, find, show } from '@qualy/plugin-tenancy/server'
import { manifestPath } from '../lib/manifest.ts'

// An institution to work with on a development machine or in a scratch
// database, and on demand an example of what may be in one.
//
// The institution itself is made by the product, the way `qualy tenant create`
// makes one: what an institution begins with is said there and nowhere else,
// and which one is meant is always said here. What this adds is that it may be
// run again - one that is there is left as it is - and that the system
// account's password may come from the environment instead of a link.
//
// - the system account: its password is set when it has none, or when a reset
//   is asked for by name. It is never changed in passing.
// - demo data (sample descendants, student/faculty types, demo accounts):
//   only under an explicit demo flag, pure create-if-absent.

const passwordModule = async () =>
  (await import(
    resolvePluginModuleUrl('@qualy/plugin-auth-local/password', manifestPath())
  )) as typeof import('../../packages/plugins/base/auth-local/src/password.ts')

export interface SeedOptions {
  /** the institution, by its slug: there is no other to fall back on */
  readonly slug: string
  /** what a new one is called; its slug when nobody says */
  readonly name?: string | undefined
  readonly adminEmail?: string | undefined
  readonly adminPassword?: string | undefined
  readonly resetAdminPassword?: boolean | undefined
}

export interface SeedReport {
  readonly institution: 'created' | 'unchanged'
  readonly admin: 'created' | 'unchanged' | 'reset'
  /** where the system account's password is set, when none was given */
  readonly link?: string
}

/** what it was not told, or what the product would not take */
class SeedRefused extends Data.TaggedError('SeedRefused')<{ readonly message: string }> {}

const made = Effect.fn('seed')(function* (options: SeedOptions) {
  const { slug, adminPassword } = options
  const run = { command: 'create', operator: 'seed' }
  const there = Option.isSome(yield* Effect.option(find(slug)))
  if (!there) {
    if (!options.adminEmail)
      return yield* new SeedRefused({
        message: `seed: there is no institution ${slug} yet, set QUALY_ADMIN_EMAIL to create it`,
      })
    yield* create(run, {
      slug,
      name: options.name ?? slug,
      adminEmail: options.adminEmail,
      adminName: '系统管理员',
      listed: true,
      expiresAt: null,
      limits: [],
    })
  }
  const { account } = yield* show(slug)
  let admin: SeedReport['admin'] = there ? 'unchanged' : 'created'
  if (options.resetAdminPassword && !adminPassword)
    return yield* new SeedRefused({
      message: 'seed: QUALY_RESET_ADMIN_PASSWORD requires QUALY_ADMIN_PASSWORD',
    })
  if (adminPassword && account?.email && (!account.ready || options.resetAdminPassword)) {
    const done = yield* (yield* Iam).users.setPasswordAsOperator({
      tenantSlug: slug,
      email: account.email,
      secret: adminPassword,
    })
    if ('refused' in done) return yield* new SeedRefused({ message: `seed: ${done.refused}` })
    if (there) admin = 'reset'
  }
  // after the password, so that one which has it needs no link
  const invitation = there ? undefined : (yield* enable(run, slug)).invitation
  const report: SeedReport = {
    institution: there ? 'unchanged' : 'created',
    admin,
    ...(invitation === undefined ? {} : { link: invitation.link.url }),
  }
  return report
})

/**
 * Over the product's services (`../lib/product.ts`), and whole or not at all:
 * a password the product would not take leaves no institution behind that is
 * closed and that nobody can sign in to.
 */
export const seedInstitution = (options: SeedOptions) => transaction(made(options))

// Where each kind of person may stand. This is the whole of what a user type
// decides: a student belongs to a class, a teacher to a grade, a
// teaching-research office or a class. What either of them may DO is a role
// they are granted, not something their type carries.
const DEMO_USER_TYPES = [
  { code: 'student', name: '学生', sortOrder: 10, orgTypes: ['班级'] },
  { code: 'faculty', name: '教职工', sortOrder: 20, orgTypes: ['年级', '班级'] },
]

// A worked example of a university, created only on demand: the platform
// itself presets no vocabulary, so the demo brings its own types and rules
// and hangs its college under whatever type the root stands on.
const DEMO_ORG_TYPES = [
  { name: '学院', sortOrder: 10 },
  { name: '年级', sortOrder: 20 },
  { name: '专业', sortOrder: 30 },
  { name: '班级', sortOrder: 40 },
]

const DEMO_ORG_RULES: [string, string][] = [
  ['学院', '年级'],
  ['年级', '专业'],
  ['专业', '班级'],
]

const DEMO_ORG_NODES = [
  { name: '软件学院', type: '学院', parent: 'root' },
  { name: '2023级', type: '年级', parent: '软件学院' },
  { name: '计算机科学与技术', type: '专业', parent: '2023级' },
  { name: '软件2023级1班', type: '班级', parent: '计算机科学与技术' },
]

const DEMO_ORG_MANAGER = {
  code: 'org-manager',
  name: '组织管理员',
  // who may hold the duty, and where the duty applies — both independent of
  // where the person themselves is placed. A teacher belonging to a grade
  // can be the counsellor for a whole college.
  allowedUserTypes: ['faculty'],
  allowedOrgTypes: ['学院', '专业'],
  permissions: [
    'org.tree.read',
    'org.tree.manage',
    'auth.user.read',
    'auth.user.manage',
    'iam.grant.read',
    'iam.grant.manage',
  ],
}

const DEMO_USERS = [
  {
    email: 'manager@example.edu',
    displayName: '示例辅导员',
    userType: 'faculty',
    org: '2023级',
  },
  {
    email: 'student@example.edu',
    displayName: '示例学生',
    userType: 'student',
    org: '软件2023级1班',
  },
]

const label = (id: string) => id.replaceAll('-', '')

/** how many of each were not there yet */
export interface DemoReport {
  orgTypes: number
  rules: number
  nodes: number
  userTypes: number
  users: number
  roles: number
  rolePermissions: number
  grants: number
}

interface Ctx {
  client: PoolClient
  tenantId: string
}

// The placement policy is written at insert time, never after: the column
// carries no database default, so every writer states it, and a type that
// already exists keeps whatever the tenant configured. Re-adding the demo
// org types on every run would silently undo an administrator's narrowing.
async function ensureUserType(
  ctx: Ctx,
  type: { code: string; name: string; sortOrder?: number; orgTypes?: readonly string[] },
  report: DemoReport,
): Promise<{ id: string; created: boolean }> {
  const placementMode = type.orgTypes && type.orgTypes.length > 0 ? 'allow-list' : 'unrestricted'
  const inserted = await ctx.client.query(
    `insert into user_types (tenant_id, code, name, sort_order, is_system,
       enabled, placement_mode)
     values ($1, $2, $3, $4, $5, true, $6)
     on conflict (tenant_id, code) do nothing`,
    [ctx.tenantId, type.code, type.name, type.sortOrder ?? 0, false, placementMode],
  )
  report.userTypes += inserted.rowCount ?? 0
  const row = (
    await ctx.client.query(`select id from user_types where tenant_id = $1 and code = $2`, [
      ctx.tenantId,
      type.code,
    ])
  ).rows[0]
  return { id: row.id, created: (inserted.rowCount ?? 0) > 0 }
}

/** a person, and the password they prove at the platform's door */
async function createUserWithCredential(
  ctx: Ctx,
  input: {
    providerId: string
    email: string
    displayName: string
    userTypeId: string
    orgNodeId: string
    credentialHash: string
  },
): Promise<string> {
  const user = await ctx.client.query(
    `insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email)
     values ($1, $2, $3, $4, $5) returning id`,
    [ctx.tenantId, input.displayName, input.userTypeId, input.orgNodeId, input.email],
  )
  await ctx.client.query(
    `insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject, credential_hash)
     values ($1, $2, $3, null, $4)`,
    [ctx.tenantId, user.rows[0].id, input.providerId, input.credentialHash],
  )
  return user.rows[0].id
}

/** a worked example in an institution that is there, in the caller's transaction */
export async function seedDemo(
  client: PoolClient,
  options: { readonly slug: string; readonly password?: string | undefined },
): Promise<DemoReport> {
  const report: DemoReport = {
    orgTypes: 0,
    rules: 0,
    nodes: 0,
    userTypes: 0,
    users: 0,
    roles: 0,
    rolePermissions: 0,
    grants: 0,
  }
  const tenant = (await client.query(`select id from tenants where slug = $1`, [options.slug]))
    .rows[0]
  if (!tenant) throw new Error(`seed: there is no institution ${options.slug}`)
  const ctx: Ctx = { client, tenantId: tenant.id }
  const { hashPassword: hashAny, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } = await passwordModule()
  // the rule the sign-in page holds a password to: a seeded one outside it
  // could never be typed at the door
  const hashPassword = (password: string) => {
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new Error(
        `seed: a password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters, the rule the sign-in page holds it to`,
      )
    }
    return hashAny(password)
  }

  const root = (
    await ctx.client.query(
      `select id, path, depth, org_type_id from org_nodes where tenant_id = $1 and parent_id is null`,
      [ctx.tenantId],
    )
  ).rows[0]

  // The demo's own vocabulary, found or created by name: the platform
  // presets none, so the example university brings its types with it and
  // leaves alone whatever a tenant already called the same thing.
  const typeIds = new Map<string, string>()
  for (const type of DEMO_ORG_TYPES) {
    const existing = (
      await ctx.client.query(`select id from org_types where tenant_id = $1 and name = $2`, [
        ctx.tenantId,
        type.name,
      ])
    ).rows[0]
    if (existing) {
      typeIds.set(type.name, existing.id)
      continue
    }
    const inserted = await ctx.client.query(
      `insert into org_types (tenant_id, name, sort_order) values ($1, $2, $3) returning id`,
      [ctx.tenantId, type.name, type.sortOrder],
    )
    typeIds.set(type.name, inserted.rows[0].id)
    report.orgTypes += 1
  }
  // the college hangs under whatever type the root stands on, plus the
  // example's own chain below it
  const rules: [string, string][] = [...DEMO_ORG_RULES]
  for (const [parent, child] of rules) {
    const inserted = await ctx.client.query(
      `insert into org_type_rules (tenant_id, parent_type_id, child_type_id) values ($1, $2, $3)
       on conflict (tenant_id, parent_type_id, child_type_id) do nothing`,
      [ctx.tenantId, typeIds.get(parent)!, typeIds.get(child)!],
    )
    report.rules += inserted.rowCount ?? 0
  }
  const rootRule = await ctx.client.query(
    `insert into org_type_rules (tenant_id, parent_type_id, child_type_id) values ($1, $2, $3)
     on conflict (tenant_id, parent_type_id, child_type_id) do nothing`,
    [ctx.tenantId, root.org_type_id, typeIds.get('学院')!],
  )
  report.rules += rootRule.rowCount ?? 0

  const nodes = new Map<string, { id: string; path: string; depth: number }>()
  nodes.set('root', root)

  for (const node of DEMO_ORG_NODES) {
    const parent = nodes.get(node.parent)
    if (!parent) throw new Error(`seed demo order broken: missing parent ${node.parent}`)
    // siblings are unique by name, which is what identifies a demo node on
    // the second run
    const existing = (
      await ctx.client.query(
        `select id, path, depth from org_nodes where tenant_id = $1 and parent_id = $2 and name = $3`,
        [ctx.tenantId, parent.id, node.name],
      )
    ).rows[0]
    if (existing) {
      nodes.set(node.name, existing)
      continue
    }
    const inserted = await ctx.client.query(
      `insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
       values ($1, $2, $3, $4, '', $5) returning id`,
      [ctx.tenantId, parent.id, typeIds.get(node.type), node.name, parent.depth + 1],
    )
    const id = inserted.rows[0].id
    const path = `${parent.path}.${label(id)}`
    await ctx.client.query(`update org_nodes set path = $1 where id = $2`, [path, id])
    nodes.set(node.name, { id, path, depth: parent.depth + 1 })
    report.nodes += 1
  }

  const demoTypeIds = new Map<string, string>()
  for (const type of DEMO_USER_TYPES) {
    const { id, created } = await ensureUserType(ctx, type, report)
    demoTypeIds.set(type.code, id)
    // only on creation: where a kind of person may stand is the tenant's to
    // narrow, and a seed that re-adds its own list would undo that silently
    if (created) {
      for (const orgTypeName of type.orgTypes) {
        await ctx.client.query(
          `insert into user_type_allowed_org_types (tenant_id, user_type_id, org_type_id)
           values ($1, $2, $3)`,
          [ctx.tenantId, id, typeIds.get(orgTypeName)!],
        )
      }
    }
  }

  const provider = (
    await ctx.client.query(
      `select id from auth_providers where tenant_id = $1 and code = $2 and deleted_at is null`,
      [ctx.tenantId, LOCAL_PROVIDER_CODE],
    )
  ).rows[0]
  for (const user of DEMO_USERS) {
    const existing = (
      await ctx.client.query(
        `select id from users where tenant_id = $1 and email = $2 and deleted_at is null`,
        [ctx.tenantId, user.email],
      )
    ).rows[0]
    if (existing) continue
    if (!options.password) {
      throw new Error('seed: QUALY_SEED_DEMO requires QUALY_DEMO_PASSWORD for the demo accounts')
    }
    await createUserWithCredential(ctx, {
      providerId: provider.id,
      email: user.email,
      displayName: user.displayName,
      userTypeId: demoTypeIds.get(user.userType)!,
      orgNodeId: nodes.get(user.org)!.id,
      credentialHash: await hashPassword(options.password),
    })
    report.users += 1
  }

  // sample org role: applicability-constrained, permission-mapped, and the
  // demo manager holds it over the college subtree
  const roleInsert = await ctx.client.query(
    `insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values ($1, $2, $3, 'org', 'active', 'allow-list')
     on conflict (tenant_id, code) do nothing`,
    [ctx.tenantId, DEMO_ORG_MANAGER.code, DEMO_ORG_MANAGER.name],
  )
  report.roles += roleInsert.rowCount ?? 0
  const role = (
    await ctx.client.query(`select id from roles where tenant_id = $1 and code = $2`, [
      ctx.tenantId,
      DEMO_ORG_MANAGER.code,
    ])
  ).rows[0]
  for (const typeCode of DEMO_ORG_MANAGER.allowedUserTypes) {
    await ctx.client.query(
      `insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
       select $1, $2, ut.id from user_types ut
       where ut.tenant_id = $1 and ut.code = $3
       on conflict do nothing`,
      [ctx.tenantId, role.id, typeCode],
    )
  }
  for (const orgTypeName of DEMO_ORG_MANAGER.allowedOrgTypes) {
    await ctx.client.query(
      `insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
       values ($1, $2, $3)
       on conflict do nothing`,
      [ctx.tenantId, role.id, typeIds.get(orgTypeName)!],
    )
  }
  const mapped = await ctx.client.query(
    `insert into role_permissions (tenant_id, role_id, permission_id)
     select $1, $2, p.id from permissions p where p.code = any($3)
     on conflict do nothing`,
    [ctx.tenantId, role.id, DEMO_ORG_MANAGER.permissions],
  )
  report.rolePermissions += mapped.rowCount ?? 0

  const manager = (
    await ctx.client.query(
      `select id from users where tenant_id = $1 and email = $2 and deleted_at is null`,
      [ctx.tenantId, DEMO_USERS[0]!.email],
    )
  ).rows[0]
  const college = nodes.get('软件学院')!
  const assignment = await ctx.client.query(
    `insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
     values ($1, $2, $3, $4, 'subtree')
     on conflict do nothing`,
    [ctx.tenantId, manager.id, role.id, college.id],
  )
  report.grants += assignment.rowCount ?? 0
  return report
}
