import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { literal } from '@qualy/text'
import type { AiService, AiUse } from '../src/plugin.ts'
import { creditMicros } from '../src/server/config.ts'
import { LlmFeatures } from '../src/server/features.ts'
import { ability, feature, minutes, ok, run, seed, settings } from './support/tenant.ts'

// What an administrator is told of how AI is used: numbers over the last
// thirty days on their own calendar, a share of what may be spent, and how
// many people each ability is open to.

const NOW = new Date('2026-12-27T04:00:00.000Z')
const ZONE = 'Asia/Shanghai'
const booking = ability('booking', {
  icon: 'calendar-clock',
  data: [
    { id: 'booking.data', label: literal('Bookings'), class: 'synthetic' },
    { id: 'booking.guests', label: literal('Guests'), class: 'tenant_content' },
  ],
  operations: [
    { id: 'test.booking.make', label: literal('Make one'), reach: 'own', undo: literal('Undo') },
    { id: 'test.booking.drop', label: literal('Drop one'), reach: 'shared', undo: null },
  ],
})

const told: AiUse = {
  days: [
    { day: '2026-11-28', count: 2 },
    { day: '2026-12-27', count: 5 },
    // before the first of them: whoever counts may say more than was asked
    { day: '2026-11-27', count: 9 },
  ],
  people: 3,
  abilities: [
    {
      code: booking.code,
      days: [{ day: '2026-12-27', count: 4 }],
      people: 2,
      operations: [{ id: 'test.booking.make', count: 7 }],
    },
  ],
}
const asked = vi.fn((_: Parameters<NonNullable<AiService['used']>>[0]) => Effect.succeed(told))
const features = [{ ...feature, used: asked }, booking, minutes]

afterEach(() => {
  vi.useRealTimers()
  asked.mockClear()
})

const at = (now: Date) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
}

describe.runIf(postgresAvailable)('what AI is used for', () => {
  it('is told by the day for thirty days, and only to whoever administers it', async () => {
    const db = await createTestContext('llm-use')
    try {
      at(NOW)
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin, reader, tenant } = yield* seed('used')
            const { admin: api } = yield* LlmFeatures
            // one evening call belongs to the next day in Shanghai
            for (const [purpose, time] of [
              [minutes.code, '2026-12-26T17:00:00Z'],
              [minutes.code, '2026-12-27T01:00:00Z'],
              [minutes.code, '2026-11-20T01:00:00Z'],
              [feature.code, '2026-12-27T01:00:00Z'],
            ])
              yield* runSql(sql`
                insert into llm_calls (tenant_id, purpose, data_class, profile, reserved_cost_micros, created_at)
                values (${tenant}, ${purpose}, 'synthetic', 'p', 1, ${time})`)
            const use = yield* api.use(admin, ZONE)
            expect(use.starts).toHaveLength(30)
            expect(new Date(use.starts[0]!).toISOString()).toBe('2026-11-27T16:00:00.000Z')
            expect(asked.mock.calls[0]![0]).toMatchObject({ zone: ZONE, tenantId: tenant })
            expect([use.days[0], use.days.at(-1), use.people]).toEqual([2, 5, 3])
            expect(use.days.reduce((all, one) => all + one)).toBe(7)
            const [made, written] = use.capabilities
            expect(made).toMatchObject({ people: 2, operations: [{ count: 7 }] })
            expect(made!.days.at(-1)).toBe(4)
            // nobody asks for it, so nobody is counted
            expect(written).toMatchObject({ code: minutes.code, people: null, operations: [] })
            expect(written!.days.slice(-2)).toEqual([0, 2])
            expect(yield* Effect.flip(api.use(reader, ZONE))).toMatchObject({
              _tag: 'ACCESS_DENIED',
            })
            expect(yield* Effect.flip(api.use(admin, 'Nowhere/City'))).toMatchObject({
              _tag: 'BAD_REQUEST',
            })
          }),
          { features },
        ),
      )
    } finally {
      await db.dispose()
    }
  })

  it('says how much of what may be spent is gone, and when there is some again', async () => {
    const db = await createTestContext('llm-use-budget')
    const budgets = {
      callMicros: 5_000n,
      tenantMicros: 100_000n,
      personMicros: creditMicros(10_000),
      tenantWindowDays: 10,
    }
    try {
      at(NOW)
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin, tenant } = yield* seed('spends')
            const { admin: api } = yield* LlmFeatures
            const spend = (micros: number, day: string, reserved = micros) =>
              runSql(sql`
                insert into llm_calls (tenant_id, purpose, data_class, profile, status,
                  reserved_cost_micros, cost_micros, reserved_credit_micros, credit_micros,
                  created_at, settled_at)
                values (${tenant}, ${feature.code}, 'synthetic', 'p', 'succeeded',
                  ${reserved}, ${micros}, ${reserved * 100}, ${micros * 100}, ${day}, ${day})`)
            const budget = Effect.map(api.use(admin, ZONE), (use) => use.budget)
            expect(yield* budget).toEqual({ days: 10, used: 0, spent: false, backOn: null })
            yield* spend(900, '2026-12-10T00:00:00Z')
            yield* spend(300, '2026-12-19T06:00:00Z')
            yield* spend(65, '2026-12-20T00:00:00Z', 50)
            expect(yield* budget).toEqual({ days: 10, used: 36, spent: false, backOn: null })
            yield* spend(590, '2026-12-22T00:00:00Z', 50)
            // 955 of 1000, and the next one would ask for 50: it is turned away
            expect(yield* budget).toEqual({
              days: 10,
              used: 100,
              spent: true,
              // once the first of them is ten days old
              backOn: '2026-12-29T06:00:00.000Z',
            })
          }),
          { features, settings: settings({ budgets }) },
        ),
      )
    } finally {
      await db.dispose()
    }
  })

  it('counts who each ability is open to, by role, and names nobody', async () => {
    const db = await createTestContext('llm-use-reach')
    try {
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin, reader } = yield* seed('reach')
            const { admin: api } = yield* LlmFeatures
            // one nobody uses in person is open to nobody in particular
            const open = {
              everyone: false,
              people: 1,
              roles: [{ id: expect.any(String), name: 'ai', people: 1 }],
            }
            expect(yield* api.reach(admin)).toEqual([
              { code: feature.code, ...open },
              { code: booking.code, ...open },
            ])
            expect(yield* Effect.flip(api.reach(reader))).toMatchObject({ _tag: 'ACCESS_DENIED' })
          }),
          { features },
        ),
      )
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('what is told of an ability and of the agreement', () => {
  it('says what it may do to whom and how it is taken back, under the keys of its terms', async () => {
    const db = await createTestContext('llm-use-terms')
    const operator = {
      name: '示例运营公司',
      contact: 'help@operator.test',
      role: 'entrusted' as const,
    }
    try {
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('told')
            const { admin: api } = yield* LlmFeatures
            const before = yield* api.settings(admin, 'zh-CN')
            expect(before.operator).toEqual({ name: operator.name, contact: operator.contact })
            const [own, , apart] = before.capabilities
            // it is about people, and no model here may be sent that
            expect(apart).toMatchObject({
              available: false,
              icon: null,
              data: [{ key: 'data:people.names:personal', label: 'Names', personal: true }],
            })
            expect(own).toMatchObject({
              icon: 'calendar-clock',
              data: [{ key: 'data:booking.data', personal: false }, { label: 'Guests' }],
              operations: [
                { always: false, reach: 'own', undo: 'Undo' },
                { always: true, reach: 'shared', undo: null },
              ],
              confirmed: null,
            })
            // everything it is told by is one of the conditions it is opened under
            const keys = own!.conditions.map(({ key }) => key)
            for (const { key } of [...own!.data, ...own!.operations]) expect(keys).toContain(key)

            // before anybody has confirmed it: in full, with what there is to fill in
            const offered = (yield* api.agreement(admin)).body
            expect(offered).toMatch(/^# /)
            expect(offered).toContain('生效日期：使用机构确认本协议之日')
            expect(offered).toContain('| 使用机构与责任部门 | 启用时填写 |')
            expect(offered).toContain('可开通功能范围')
          }),
          {
            features: [
              ...features,
              ability('people', {
                data: [{ id: 'people.names', label: literal('Names'), class: 'personal' }],
              }),
            ],
            settings: settings({ operator, operatorId: 'operator' }),
          },
        ),
      )
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('alone')
            const { admin: api } = yield* LlmFeatures
            // no model answers here: there is the agreement, and nothing to say of a provider
            const { body } = yield* api.agreement(admin)
            expect(body).toContain('争议解决')
            expect(body).not.toContain('## 附表')
          }),
          { features, settings: settings({ providers: new Map() }) },
        ),
      )
    } finally {
      await db.dispose()
    }
  })
})
