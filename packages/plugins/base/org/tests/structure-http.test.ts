import { Effect, Layer } from 'effect'
import { HttpRouter, HttpServer, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/local'
import { Authenticated, CurrentUser } from '@qualy/auth-contract/session'
import {
  type NodeUsageCatalog,
  OrgUsage,
  type TypeUsageCatalog,
  type UnitMoveCatalog,
} from '@qualy/org-contract/plugin'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { ProvideExtension } from '@qualy/plugin-kit'
import { openWorkbook, readTable, sheetsOf } from '@qualy/spreadsheet'
import {
  peopleAtNode,
  peopleInMove,
  userTypesOfUnitType,
} from '../../auth/src/server/node-usage.ts'
import { grantsAtNode, grantsInMove, rolesOfUnitType } from '../../rbac/src/server/node-usage.ts'
import { orgApiGroup } from '../src/api.ts'
import { orgApiHandlers } from '../src/server/http.ts'
import { one, stack } from './support/stack.ts'

// The structure as its pages work on it: many units at a time, all of them or
// none, and what the plugins above it say of a move or of a kind.

interface Unit {
  id: string
  parentId: string | null
  orgTypeId: string
  name: string
  depth: number
  sortOrder: number
}

/** one of org's catalogs, of these reporters, as the assembly compiles it */
const compiled = <Catalog>(feature: unknown, reporters: readonly unknown[]) =>
  (feature as ProvideExtension).compile(
    reporters.map((value) => ({ pluginId: 'test', value })),
  ) as Layer.Layer<Catalog>

describe.runIf(postgresAvailable)('the structure, as served', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let web: { handler: (request: Request) => Promise<Response>; dispose: () => Promise<void> }
  let write: <Row>(statement: ReturnType<typeof sql<Row>>) => Promise<Row>
  let tenant: string
  let admin: string
  /** somebody who manages one college and what is under it, and reads as much */
  let dean: string
  const type: Record<string, string> = {}
  const unit: Record<string, string> = {}

  beforeAll(async () => {
    db = await createTestContext('org-structure-http')
    const base = stack(db.url)
    write = async <Row>(statement: ReturnType<typeof sql<Row>>) =>
      one<Row>(await Effect.runPromise(Effect.provide(runSql(statement), base)))
    const id = async (statement: ReturnType<typeof sql<{ id: string }>>) =>
      (await write<{ id: string }>(statement)).id
    tenant = await id(sql`insert into tenants (slug, name) values ('t', 'T') returning id`)
    for (const [at, name] of ['school', 'college', 'grade', 'class', 'office'].entries())
      type[name] = await id(sql`
        insert into org_types (tenant_id, name, sort_order) values (${tenant}, ${name}, ${at}) returning id`)
    for (const [parent, child] of [
      ['school', 'college'],
      ['school', 'office'],
      ['college', 'grade'],
      ['grade', 'class'],
    ] as const)
      await write(sql`
        insert into org_type_rules (tenant_id, parent_type_id, child_type_id)
        values (${tenant}, ${type[parent]}, ${type[child]}) returning tenant_id`)
    const paths: Record<string, string> = {}
    const place = async (name: string, kind: string, under: string | null) => {
      const made = await write<{ id: string; path: string; depth: number }>(sql`
        with v as (select uuidv7() as id)
        insert into org_nodes (id, tenant_id, parent_id, org_type_id, name, path, depth)
        select v.id, ${tenant}, ${under === null ? null : unit[under]}::uuid, ${type[kind]}, ${name},
               (${under === null ? '' : `${paths[under]!}.`} || replace(v.id::text, '-', ''))::ltree,
               ${under === null ? 0 : paths[under]!.split('.').length}
        from v returning id, path::text as path, depth`)
      unit[name] = made.id
      paths[name] = made.path
    }
    await place('School', 'school', null)
    await place('Letters', 'college', 'School')
    await place('Science', 'college', 'School')
    await place('2023', 'grade', 'Letters')
    for (const name of ['Class 1', 'Class 2', 'Class 3']) await place(name, 'class', '2023')
    await place('Dean office', 'office', 'School')

    const kindOf = (code: string, mode: string) => sql<{ id: string }>`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${tenant}, ${code}, ${code}, ${mode}) returning id`
    const staff = await id(kindOf('staff', 'unrestricted'))
    const student = await id(kindOf('student', 'allow-list'))
    await write(sql`
      insert into user_type_allowed_org_types (tenant_id, user_type_id, org_type_id)
      values (${tenant}, ${student}, ${type['class']}) returning tenant_id`)
    const person = (name: string, kind: string, at: string) =>
      id(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, ${name}, ${kind}, ${unit[at]}) returning id`)
    admin = await person('Ada', staff, 'School')
    dean = await person('Dee', staff, 'Letters')
    await person('Stu', student, 'Class 1')
    await person('Sam', student, 'Class 1')

    const role = (code: string, kind: string, mode: string, anchors: string | null) =>
      id(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode, system_key)
        values (${tenant}, ${code}, ${code}, ${kind}, 'active', ${mode}, ${anchors},
                ${code === 'admin' ? 'tenant-admin' : null}) returning id`)
    const adminRole = await role('admin', 'tenant', 'all-active', null)
    await write(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${admin}, ${adminRole}) returning id`)
    const deanRole = await role('dean', 'org', 'explicit', 'allow-list')
    await write(sql`
      insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
      values (${tenant}, ${deanRole}, ${type['college']}) returning tenant_id`)
    for (const code of ['org.tree.read', 'org.tree.manage'])
      await write(sql`
        insert into role_permissions (tenant_id, role_id, permission_id)
        select ${tenant}, ${deanRole}, id from permissions where code = ${code} returning tenant_id`)
    await write(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${tenant}, ${dean}, ${deanRole}, ${unit['Letters']}, 'subtree') returning id`)

    const asNamed = Layer.succeed(
      Authenticated,
      Authenticated.of((httpEffect) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          return yield* Effect.provideService(httpEffect, CurrentUser, {
            tenantId: tenant,
            userId: request.headers['x-probe-user'] ?? admin,
            sessionId: 'probe',
          })
        }),
      ),
    )
    const reporters = Layer.mergeAll(
      compiled<NodeUsageCatalog>(OrgUsage.provider, [peopleAtNode, grantsAtNode]),
      compiled<TypeUsageCatalog>(OrgUsage.typeProvider, [userTypesOfUnitType, rolesOfUnitType]),
      compiled<UnitMoveCatalog>(OrgUsage.moveProvider, [peopleInMove, grantsInMove]),
    )
    web = HttpRouter.toWebHandler(
      HttpApiBuilder.layer(Api.local(orgApiGroup)).pipe(
        Layer.provide(orgApiHandlers),
        Layer.provideMerge(Layer.mergeAll(asNamed, HttpServer.layerServices)),
        Layer.provideMerge(reporters),
        Layer.provideMerge(base),
      ),
      { disableLogger: true },
    )
  })

  afterAll(async () => {
    await web?.dispose()
    await db?.dispose()
  })

  const send = async <Body>(method: string, at: string, body?: unknown, as = admin) => {
    const response = await web.handler(
      new Request(`http://qualy.test${QUALY_API_PREFIX}${at}`, {
        method,
        headers: {
          'accept-language': 'en-US',
          'content-type': 'application/json',
          'x-probe-user': as,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    return { status: response.status, body: (await response.json()) as Body }
  }
  const tree = async () => (await send<{ nodes: Unit[] }>('GET', '/org/tree')).body.nodes
  /** the names under a unit, in the order they are kept in */
  const under = async (parentId: string) =>
    (await tree())
      .filter((node) => node.parentId === parentId)
      .toSorted((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((node) => node.name)

  it('makes several units at once, or says which names are taken and makes none', async () => {
    const parentId = unit['2023']!
    const made = await send<{ nodes: Unit[] }>('POST', '/org/nodes', {
      parentId,
      orgTypeId: type['class'],
      names: ['Class 4', 'Class 5'],
    })
    expect(made.status).toBe(200)
    expect(made.body.nodes.map(({ name, depth }) => [name, depth])).toEqual([
      ['Class 4', 3],
      ['Class 5', 3],
    ])
    const refused = await send<{ _tag: string; names: string[] }>('POST', '/org/nodes', {
      parentId,
      orgTypeId: type['class'],
      names: ['Class 6', 'Class 4', 'Class 6'],
    })
    expect(refused.status).toBe(409)
    expect(refused.body).toMatchObject({ _tag: 'ORG_NODE_CONFLICT', names: ['Class 6', 'Class 4'] })
    expect(await under(parentId)).toEqual(['Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5'])
  })

  it('copies a unit with some of what is under it, and nothing else', async () => {
    const names = { '2023': '2024', 'Class 1': 'Class 1', 'Class 3': 'Class 3' }
    const units = Object.entries(names).map(([from, name]) => ({ sourceId: unit[from]!, name }))
    const copied = await send<{ nodes: Unit[] }>('POST', '/org/node-copies', {
      parentId: unit['Letters'],
      units,
    })
    expect(copied.status).toBe(200)
    // the answer is what now stands right under the unit named
    expect(copied.body.nodes.map(({ name }) => name)).toEqual(['2024'])
    expect(await under(copied.body.nodes[0]!.id)).toEqual(['Class 1', 'Class 3'])
    const people = await write<{ n: number }>(sql`
      select count(*)::int as n from users u join org_nodes n on n.id = u.primary_org_node_id
       where n.parent_id = ${copied.body.nodes[0]!.id}`)
    expect(people.n).toBe(0)
    // the same again is refused for the name it would take, and makes nothing
    const again = await send<{ _tag: string; names: string[] }>('POST', '/org/node-copies', {
      parentId: unit['Letters'],
      units,
    })
    expect(again.body).toMatchObject({ _tag: 'ORG_NODE_CONFLICT', names: ['2024'] })
    // and a kind may not stand where the rules do not let it
    const misplaced = await send<{ _tag: string }>('POST', '/org/node-copies', {
      parentId: unit['School'],
      units,
    })
    expect(misplaced.body._tag).toBe('ORG_NODE_RULE_VIOLATION')
  })

  it('copies only what the one asking can see, into what they manage', async () => {
    const hidden = await send<{ _tag: string }>(
      'POST',
      '/org/node-copies',
      { parentId: unit['Letters'], units: [{ sourceId: unit['Science'], name: 'Theirs' }] },
      dean,
    )
    expect(hidden.body._tag).toBe('ORG_NODE_NOT_FOUND')
    const outside = await send<{ _tag: string }>(
      'POST',
      '/org/node-copies',
      { parentId: unit['Science'], units: [{ sourceId: unit['2023'], name: 'Mine' }] },
      dean,
    )
    expect(outside.body._tag).toBe('ACCESS_DENIED')
  })

  it('keeps the units under one in the order they are put in, and lets go of it', async () => {
    const at = `/org/nodes/${unit['2023']}/child-order`
    await send('PUT', at, { childIds: [unit['Class 3'], unit['Class 1']] })
    // the ones left out follow, as they stood
    expect(await under(unit['2023']!)).toEqual([
      'Class 3',
      'Class 1',
      'Class 2',
      'Class 4',
      'Class 5',
    ])
    // one made after that goes to the end, not in between
    await send('POST', '/org/nodes', {
      parentId: unit['2023'],
      orgTypeId: type['class'],
      names: ['Class 0'],
    })
    expect((await under(unit['2023']!)).at(-1)).toBe('Class 0')
    await send('PUT', at, { childIds: null })
    expect((await under(unit['2023']!))[0]).toBe('Class 0')
  })

  it('says what a move changes, and makes it for all of them or for none', async () => {
    const [grade] = (
      await send<{ nodes: Unit[] }>('POST', '/org/nodes', {
        parentId: unit['Science'],
        orgTypeId: type['grade'],
        names: ['2025'],
      })
    ).body.nodes
    const move = { nodeIds: [unit['Class 1'], unit['Class 2']], parentId: grade!.id }
    const preview = await send<{
      effects: { kind: string; lines: { said: string; names: string[] }[] }[]
    }>('POST', '/org/move-previews', move)
    expect(
      preview.body.effects.map(({ kind, lines }) => [kind, lines.map((l) => l.names)]),
    ).toEqual([
      ['people', [[]]],
      // what is held over the college they leave, and over nothing where they go
      ['grants', [['dean at Letters']]],
    ])
    // the root cannot move, so neither does the class named beside it
    const refused = await send<{ _tag: string }>('PUT', '/org/node-placements', {
      ...move,
      nodeIds: [unit['Class 1'], unit['School']],
    })
    expect(refused.body._tag).toBe('ORG_NODE_IS_ROOT')
    expect(await under(grade!.id)).toEqual([])
    expect((await send('PUT', '/org/node-placements', move)).status).toBe(200)
    expect(await under(grade!.id)).toEqual(['Class 1', 'Class 2'])
    // and to somebody who could not make it, it says nothing
    const denied = await send<{ _tag: string }>('POST', '/org/move-previews', move, dean)
    expect(denied.body._tag).toBe('ACCESS_DENIED')
    await send('PUT', '/org/node-placements', { ...move, parentId: unit['2023'] })
  })

  it('takes units away together, once nothing stands on them', async () => {
    const [grade] = (
      await send<{ nodes: Unit[] }>('POST', '/org/nodes', {
        parentId: unit['Science'],
        orgTypeId: type['grade'],
        names: ['Closing'],
      })
    ).body.nodes
    const [room] = (
      await send<{ nodes: Unit[] }>('POST', '/org/nodes', {
        parentId: grade!.id,
        orgTypeId: type['class'],
        names: ['Last'],
      })
    ).body.nodes
    const check = await send<{
      units: { name: string; children: number; usage: { kind: string; count: number }[] }[]
    }>('POST', '/org/deletion-checks', { nodeIds: [grade!.id, unit['Class 1']] })
    expect(check.body.units.map(({ name, children, usage }) => [name, children, usage[0]])).toEqual(
      [
        ['Closing', 1, undefined],
        ['Class 1', 0, expect.objectContaining({ kind: 'people', count: 2 })],
      ],
    )
    const alone = await send<{ _tag: string }>('POST', '/org/deleted-nodes', {
      nodeIds: [grade!.id],
    })
    expect(alone.body._tag).toBe('ORG_NODE_HAS_CHILDREN')
    const occupied = await send<{ _tag: string }>('POST', '/org/deleted-nodes', {
      nodeIds: [room!.id, unit['Class 1']],
    })
    expect(occupied.body._tag).toBe('ORG_NODE_IN_USE')
    expect(await under(grade!.id)).toEqual(['Last'])
    // a unit goes with everything under it when all of that is named
    expect(
      (await send('POST', '/org/deleted-nodes', { nodeIds: [grade!.id, room!.id] })).status,
    ).toBe(200)
    const bin = await send<{
      items: { id: string; name: string; above: string[]; parentDeleted: boolean }[]
      total: number
    }>('GET', '/org/deleted-nodes')
    expect(bin.body.total).toBe(2)
    expect(
      bin.body.items
        .map(({ id, above, parentDeleted }) => [id === room!.id, above, parentDeleted])
        .toSorted((a, b) => Number(a[0]) - Number(b[0])),
    ).toEqual([
      [false, ['School', 'Science'], false],
      [true, ['School', 'Science', 'Closing'], true],
    ])
  })

  it('changes what may stand under what in one saving, a pair turned round included', async () => {
    const pair = (parent: string, child: string) => ({
      parentTypeId: type[parent]!,
      childTypeId: type[child]!,
    })
    const used = await send<{ _tag: string; childTypeId: string }>('PATCH', '/org/type-rules', {
      allow: [pair('college', 'office')],
      forbid: [pair('college', 'grade')],
    })
    expect(used.body).toMatchObject({ _tag: 'ORG_RULE_IN_USE', childTypeId: type['grade'] })
    const rules = async () =>
      (
        await send<{ rules: { parentTypeId: string; childTypeId: string }[] }>(
          'GET',
          '/org/type-rules',
        )
      ).body.rules
    // refused as a whole: the one beside it was not let in either
    expect(await rules()).not.toContainEqual(pair('college', 'office'))
    await send('PATCH', '/org/type-rules', { allow: [pair('college', 'office')], forbid: [] })
    expect(
      (
        await send('PATCH', '/org/type-rules', {
          allow: [pair('office', 'college')],
          forbid: [pair('college', 'office')],
        })
      ).status,
    ).toBe(200)
    expect(await rules()).toContainEqual(pair('office', 'college'))
    expect(await rules()).not.toContainEqual(pair('college', 'office'))
    const told = await write<{ labels: string[] }>(sql`
      select array_agg(target_label order by occurred_at, id) as labels from audit_events
       where action_code = 'org.type-rule.delete'`)
    expect(told.labels).toEqual(['college / office'])
  })

  it('makes a kind usable at once, and says what names it', async () => {
    const made = await send<{ type: { id: string; createdAt: string } }>('POST', '/org/types', {
      name: 'team',
      parentTypeIds: [type['class']],
    })
    expect(made.status).toBe(200)
    const [team] = (
      await send<{ nodes: Unit[] }>('POST', '/org/nodes', {
        parentId: unit['Class 3'],
        orgTypeId: made.body.type.id,
        names: ['Team A'],
      })
    ).body.nodes
    expect(team!.name).toBe('Team A')
    const usage = async (typeId: string, as?: string) =>
      (
        await send<{
          units: { standing: number; binned: number } | null
          usage: { kind: string; held: number; items: { name: string; holds: boolean }[] | null }[]
        }>('GET', `/org/types/${typeId}/usage`, undefined, as)
      ).body
    expect(await usage(type['class']!)).toMatchObject({
      usage: [
        {
          kind: 'user-types',
          held: 1,
          // the one that may stand anywhere is allowed here without holding it
          items: [
            { name: 'staff', holds: false },
            { name: 'student', holds: true },
          ],
        },
        { kind: 'roles', held: 0, items: [] },
      ],
    })
    // a reader of one branch counts what they see, and is told no names they may not read
    expect(await usage(type['college']!, dean)).toMatchObject({
      units: null,
      usage: [
        { kind: 'user-types', items: null },
        { kind: 'roles', held: 1, items: null },
      ],
    })
    // nothing stands on it any more: its rules go with it
    await send('POST', '/org/deleted-nodes', { nodeIds: [team!.id] })
    const binned = await send<{ _tag: string }>('DELETE', `/org/types/${made.body.type.id}`)
    expect(binned.body._tag).toBe('ORG_TYPE_IN_USE')
    await write(sql`delete from org_nodes where id = ${team!.id} returning id`)
    expect((await send('DELETE', `/org/types/${made.body.type.id}`)).status).toBe(200)
  })

  it('writes the structure out with how many people are where', async () => {
    const response = await web.handler(
      new Request(`http://qualy.test${QUALY_API_PREFIX}/org/exports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nodeId: unit['Letters'] }),
      }),
    )
    expect(response.status).toBe(200)
    const book = await openWorkbook(new Uint8Array(await response.arrayBuffer()))
    const { rows } = readTable(book, sheetsOf(book)[0]!.name, { headerRow: 1 })
    // a unit, its kind, the one over it, where it stands, who is there and in all
    expect(rows[0]!.cells).toEqual({ A: 'Letters', B: 'college', D: 'Letters', E: '1', F: '3' })
    expect(rows.find(({ cells }) => cells['D'] === 'Letters / 2023 / Class 1')!.cells).toEqual({
      A: 'Class 1',
      B: 'class',
      C: '2023',
      D: 'Letters / 2023 / Class 1',
      E: '2',
      F: '2',
    })
  })
})
