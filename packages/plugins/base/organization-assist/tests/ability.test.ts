import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { Effect, Layer, Schema as S } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { PeopleReading, type ReadPerson, type ReadUnit } from '@qualy/auth-contract/people'
import type { ReadTool } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import { UiManifest } from '@qualy/plugin-ui-registry/service'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { AccessReading } from '@qualy/rbac-contract/reading'
import { isText, literal, render } from '@qualy/text'
import { installProductMessages } from '@qualy/text/node'
import { directoryTools } from '../src/ability.ts'

// What an administrator is told of units, people and roles, and that whoever
// may not read them on their pages is told nothing here either.

const [HEAD, NORTH, TEAM, LIN, LUO, CLERK, KEEPER] = Array.from({ length: 7 }, () => randomUUID())
const as = (userId: string): Principal => ({ tenantId: 't', userId, sessionId: 's' })
const by = (userId: string) => ({
  principal: as(userId),
  conversationId: randomUUID(),
  quoted: quotedFrom(),
  locale: 'zh-CN' as const,
  zone: 'Asia/Shanghai',
})
const UNITS: readonly ReadUnit[] = [
  { id: HEAD!, name: '总部', parentId: null, kind: '机构', people: 2 },
  { id: NORTH!, name: '北区', parentId: HEAD!, kind: '大区', people: 3 },
  { id: TEAM!, name: '一组', parentId: NORTH!, kind: '小组', people: 4 },
]
const PERSON: ReadPerson = {
  id: LIN!,
  name: '林知远',
  number: '1001',
  type: '职员',
  units: ['总部', '北区'],
  unitId: NORTH!,
  disabled: false,
  lastSignInAt: null,
  waysIn: [
    { name: '密码', open: true, admits: true, ready: false },
    { name: '统一登录', open: true, admits: false, ready: null },
  ],
}
const READ_LIST = { name: literal('查看名册'), group: literal('名册') }
const SEND = { name: literal('发送通知'), group: null }
const administers = ({ userId }: Principal) => userId === 'admin'
const pages = { 'rooms/list': '名册', 'rooms/mail': '通知', 'rooms/secret': '机密' }

const stub = Layer.mergeAll(
  Layer.succeed(PeopleReading, {
    units: (who) => Effect.succeed(who.userId === 'nobody' ? null : UNITS),
    find: (who, { search, page }) =>
      Effect.succeed(
        who.userId === 'nobody'
          ? null
          : {
              total: search === '林' ? 1 : 0,
              page,
              items:
                search === '林'
                  ? [
                      {
                        id: LIN!,
                        name: '林知远',
                        number: '1001',
                        type: '职员',
                        unit: { id: NORTH!, name: '北区' },
                        roles: ['登记员'],
                        state: 'shut' as const,
                      },
                    ]
                  : [],
            },
      ),
    read: (_, userId) => Effect.succeed(userId === LIN ? PERSON : null),
  }),
  Layer.succeed(AccessReading, {
    roles: (who) =>
      administers(who)
        ? Effect.succeed([
            { id: CLERK!, name: '登记员', disabled: false, people: 2, permissions: [READ_LIST] },
            {
              id: KEEPER!,
              name: '管理员',
              disabled: false,
              people: 1,
              permissions: [READ_LIST, SEND],
            },
          ])
        : Effect.fail(new AccessDenied({ reason: 'no' })),
    holders: (_, { userId }, { page }) =>
      Effect.succeed({
        total: 1,
        page,
        items: [
          {
            person: { id: userId ?? LUO!, name: userId === undefined ? '罗禾' : '林知远' },
            role: { id: CLERK!, name: '登记员' },
            unit: { id: NORTH!, name: '北区' },
            below: true,
            scoped: false,
            until: Date.parse('2026-06-30T20:00:00Z'),
          },
        ],
      }),
    duties: (who) =>
      administers(who)
        ? Effect.succeed([
            { role: { id: CLERK!, name: '登记员' }, unit: '北区', holders: ['罗禾'], total: 1 },
            {
              role: { id: KEEPER!, name: '管理员' },
              unit: '总部',
              holders: ['文清', '沈言'],
              total: 5,
            },
          ])
        : Effect.fail(new AccessDenied({ reason: 'no' })),
    dutiesBelow: (who) =>
      administers(who)
        ? Effect.succeed([{ role: { id: CLERK!, name: '登记员' }, people: 8, units: 4 }])
        : Effect.fail(new AccessDenied({ reason: 'no' })),
    explain: (who) =>
      administers(who)
        ? Effect.succeed([
            {
              code: 'list.read',
              ...READ_LIST,
              from: [{ role: '登记员', unit: { id: NORTH!, name: '北区' }, below: true }],
            },
          ])
        : Effect.fail(new AccessDenied({ reason: 'no' })),
  }),
  Layer.succeed(Rbac, {
    getPermission: (code: string) => Effect.succeed(code === 'mail.send' ? SEND : READ_LIST),
  } as never),
  Layer.succeed(UiAuthorizer, { permissionsFor: () => Effect.succeed(new Set<string>()) } as never),
  Layer.succeed(UiManifest, {
    build: ({ userId }: Principal) =>
      Effect.succeed({
        pages: Object.entries(pages)
          .filter(([id]) => id !== 'rooms/secret' && (userId === 'admin' || id === 'rooms/list'))
          .map(([id, title]) => ({ id, title, path: '/', layout: '' })),
      }),
    gateOf: (id: string) =>
      Effect.succeed({
        kind: 'permission',
        code: id === 'rooms/mail' ? 'mail.send' : 'list.read',
      }),
  } as never),
)
const using = <A, E>(
  effect: (tools: Effect.Success<ReturnType<typeof bench>>) => Effect.Effect<A, E, any>,
) =>
  Effect.runPromise(
    Effect.flatMap(bench(directoryTools), effect).pipe(Effect.provide(stub)) as Effect.Effect<A, E>,
  )
const read = (name: string, given: object, who = 'admin') =>
  using((tools) => tools.read(name, given as never, by(who)))
const refusal = (name: string, given: object, who = 'admin') =>
  using((tools) =>
    Effect.map(
      Effect.flip(tools.read(name, given as never, by(who))),
      (failure) => (failure as { code: string }).code,
    ),
  )
const { tools } = abilityIn(directoryTools)
const cardOf = (key: string, result: unknown) => {
  const tool = tools[key] as ReadTool
  return JSON.stringify(tool.card!(S.decodeUnknownSync(tool.result)(result)), (_, said: unknown) =>
    isText(said) ? render(said, { locale: 'zh-CN' }) : said,
  )
}

beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

describe('the organization, to whoever administers it', () => {
  it('has units by name, and each with what is below it and who has duties there', async () => {
    expect(await read('find_units', { query: '区' })).toMatchObject({
      total: 1,
      units: [{ unitId: NORTH, unit: '北区', kind: '大区', under: '总部', people: 3 }],
    })
    const said = await read('read_unit', { unitId: NORTH })
    expect(said).toMatchObject({
      within: ['总部'],
      below: [{ unit: '一组', people: 4 }],
      peopleHere: 3,
      peopleInAll: 7,
      duties: [
        { role: '登记员', heldAt: '北区', holders: ['罗禾'] },
        { heldAt: '总部', total: 5 },
      ],
    })
    const card = cardOf('unit', said)
    expect(card).toContain('北区的任职情况')
    expect(card).toContain('任职于总部')
    expect(card).toContain('5 人')
    expect(card).toContain('任职于 4 个下级单位')
    // who holds roles is a right of its own
    expect(await read('read_unit', { unitId: NORTH }, 'reader')).not.toHaveProperty('duties')
  })

  it('has people by name or number, and how each can come in', async () => {
    expect(await read('find_people', { query: '林' })).toMatchObject({
      people: [{ personId: LIN, number: '1001', roles: ['登记员'], account: 'no-way-in' }],
    })
    const said = await read('read_person', { personId: LIN })
    expect(said).toMatchObject({
      units: ['总部', '北区'],
      switchedOff: false,
      // on the clock of whoever asks
      roles: [{ role: '登记员', at: '北区', andBelow: true, until: '2026-07-01' }],
      waysIn: [
        { way: '密码', admitsTheirType: true, needs: 'still-to-be-set' },
        { way: '统一登录', admitsTheirType: false, needs: 'nothing' },
      ],
    })
    expect(said).not.toHaveProperty('lastSignIn')
    expect(cardOf('person', said)).toContain('北区及下级单位')
  })

  it('has roles by what they allow, and who holds them', async () => {
    expect(await read('list_roles', { permission: '通知' })).toEqual({
      roles: [{ roleId: KEEPER, role: '管理员', people: 1, permissions: 2, has: ['发送通知'] }],
    })
    expect(await read('list_roles', { permission: '邮件' })).toEqual({
      roles: [],
      permissionsThereAre: ['查看名册', '发送通知'],
    })
    expect(await read('list_roles', { roleId: KEEPER })).toMatchObject({
      roles: [
        {
          allows: [
            { about: '名册', names: ['查看名册'] },
            { about: '', names: ['发送通知'] },
          ],
        },
      ],
    })
    const held = await read('list_role_holders', { roleId: CLERK })
    expect(held).toMatchObject({ role: '登记员', holders: [{ name: '罗禾', at: '北区' }] })
    expect(cardOf('holders', held)).toContain('罗禾')
  })

  it('says why somebody is not shown a page, and what would have it shown', async () => {
    expect(await read('explain_access', { personId: LIN, pageId: 'rooms/mail' })).toEqual({
      personId: LIN,
      name: '林知远',
      page: { page: '通知', canOpen: false, takes: '发送通知', rolesThatHaveIt: ['管理员'] },
    })
    // one they have comes with the role it rests on
    expect(await read('explain_access', { personId: LIN, pageId: 'rooms/list' })).toMatchObject({
      page: { canOpen: true, takes: '查看名册' },
      may: [{ what: '查看名册', from: [{ role: '登记员', at: '北区', andBelow: true }] }],
    })
    expect(await read('explain_access', { personId: LIN })).toMatchObject({
      may: [{ what: '查看名册', about: '名册' }],
    })
    // a page whoever asks does not have either is not spoken of
    expect(await refusal('explain_access', { personId: LIN, pageId: 'rooms/secret' })).toBe(
      'unknown-page',
    )
  })

  it('tells nobody what their pages would not', async () => {
    expect(await refusal('find_units', {}, 'nobody')).toBe('forbidden')
    expect(await refusal('find_people', { query: '林' }, 'nobody')).toBe('forbidden')
    expect(await refusal('read_person', { personId: LUO })).toBe('not-found')
    expect(await refusal('list_roles', {}, 'reader')).toBe('forbidden')
    expect(await refusal('explain_access', { personId: LIN }, 'reader')).toBe('forbidden')
  })
})
