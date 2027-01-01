import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { Effect, Layer, Schema as S } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { OwnAccount } from '@qualy/auth-contract'
import type { ReadTool } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { isText, literal, render } from '@qualy/text'
import { installProductMessages } from '@qualy/text/node'
import { accountTools } from '../src/ability.ts'

// What is said of one's own account, on one's own clock.

const as: Principal = { tenantId: 't', userId: 'me', sessionId: 's' }
const me = {
  principal: as,
  conversationId: randomUUID(),
  quoted: quotedFrom(),
  locale: 'zh-CN' as const,
  zone: 'Asia/Shanghai',
}
/** half an hour before midnight in London, and the next morning in Shanghai */
const AT = Date.parse('2026-05-09T23:30:00Z')
const asked: unknown[] = []
const note =
  <A>(answer: A) =>
  (...given: readonly unknown[]) =>
    Effect.sync(() => {
      asked.push(given)
      return answer
    })

const stub = Layer.mergeAll(
  Layer.succeed(OwnAccount, {
    read: note({
      name: '林知远',
      businessNo: '1001',
      userType: '职员',
      units: ['总部', '北区'],
      email: { address: 'lin@example.test', verified: false },
      password: 'set' as const,
      waysIn: [
        { name: '密码', bound: null, bindable: false, lastUsedAt: AT },
        { name: '统一登录', bound: false, bindable: true, lastUsedAt: null },
      ],
    }),
    signIns: note({
      items: [{ at: AT, succeeded: false, way: '密码', device: 'Edge - Windows', current: false }],
      total: 21,
      page: 1,
    }),
    devices: note({
      items: [{ device: null, way: '密码', current: true, since: AT, lastUsedAt: null }],
      more: false,
    }),
    changes: note({
      items: [{ at: AT, what: literal('修改密码'), bySelf: false }],
      total: 1,
      page: 1,
    }),
  }),
  Layer.succeed(Rbac, {
    listUserRoles: note([
      { roleId: 'r1', roleName: '登记员', orgNodeName: '北区', coverage: 'subtree', scoped: false },
      { roleId: 'r2', roleName: '管理员', orgNodeName: null, coverage: null, scoped: false },
    ]),
    listPermissions: () =>
      Effect.succeed([
        { code: 'a.read', name: literal('查看名册'), group: literal('名册') },
        { code: 'a.edit', name: literal('修改名册'), group: literal('名册') },
        { code: 'b.send', name: literal('发送通知'), group: literal('通知') },
      ]),
    getRolePermissions: (_: string, roleId: string) =>
      Effect.succeed(roleId === 'r1' ? ['b.send', 'a.read'] : ['a.read', 'a.edit', 'b.send']),
  } as never),
)
const read = (name: string, given: object = {}) =>
  Effect.runPromise(
    Effect.flatMap(bench(accountTools), (tools) => tools.read(name, given as never, me)).pipe(
      Effect.provide(stub),
    ) as Effect.Effect<Record<string, unknown>>,
  )
const { tools } = abilityIn(accountTools)
/** what a card says, in the words of its reader */
const cardOf = (key: string, result: unknown) => {
  const tool = tools[key] as ReadTool
  return JSON.stringify(tool.card!(S.decodeUnknownSync(tool.result)(result)), (_, said: unknown) =>
    isText(said) ? render(said, { locale: 'zh-CN' }) : said,
  )
}

beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

describe('one’s own account', () => {
  it('is told as its pages show it', async () => {
    const said = await read('read_own_account')
    expect(said).toMatchObject({
      name: '林知远',
      units: ['总部', '北区'],
      emailStands: 'not-verified',
      password: 'set',
      waysToSignIn: [
        { way: '密码', stands: 'ready', lastUsed: '2026-05-10 07:30' },
        { way: '统一登录', stands: 'can-be-bound' },
      ],
    })
    const card = cardOf('own', said)
    expect(card).toContain('未验证')
    expect(card).toContain('统一登录')
  })

  it('says what each role allows, by what it is about, and where it holds', async () => {
    const said = await read('list_own_permissions')
    expect(said).toEqual({
      roles: [
        {
          role: '登记员',
          at: '北区',
          reaches: 'the-unit-and-below',
          permissions: [
            { about: '名册', names: ['查看名册'] },
            { about: '通知', names: ['发送通知'] },
          ],
        },
        {
          role: '管理员',
          reaches: 'everything',
          all: true,
          permissions: [
            { about: '名册', names: ['查看名册', '修改名册'] },
            { about: '通知', names: ['发送通知'] },
          ],
        },
      ],
    })
    const card = cardOf('roles', said)
    expect(card).toContain('北区及下级单位')
    expect(card).toContain('2 项权限')
    expect(card).toContain('全部权限')
    expect(card).not.toContain('密码')
  })

  it('has sign-ins by the days of whoever asks', async () => {
    const said = await read('list_own_sign_ins', {
      only: 'failed',
      from: '2026-05-10',
      to: '2026-05-10',
    })
    // a day of Shanghai begins at four in the afternoon of the day before
    expect(asked.at(-1)).toMatchObject([
      as,
      {
        succeeded: false,
        from: Date.parse('2026-05-09T16:00:00Z'),
        to: Date.parse('2026-05-10T16:00:00Z'),
      },
    ])
    expect(said).toMatchObject({
      total: 21,
      pages: 2,
      signIns: [{ at: '2026-05-10 07:30', succeeded: false, device: 'Edge - Windows' }],
    })
    expect(cardOf('signIns', said)).toContain('5月10日 07:30')
  })

  it('has the devices and the changes, and who made them', async () => {
    expect(await read('list_own_devices')).toEqual({
      devices: [{ way: '密码', since: '2026-05-10 07:30', thisOne: true }],
    })
    expect(await read('list_own_account_changes')).toMatchObject({
      changes: [{ what: '修改密码', by: 'administrator' }],
    })
  })

  it('takes nobody’s name, and says nothing of where a sign-in came from', () => {
    for (const tool of Object.values(tools)) {
      const words = JSON.stringify([
        S.toJsonSchemaDocument((tool as ReadTool).parameters),
        S.toJsonSchemaDocument((tool as ReadTool).result),
      ])
      expect(words, tool.tool.name).not.toMatch(/person|user|\bip\b|address/iu)
    }
  })
})
