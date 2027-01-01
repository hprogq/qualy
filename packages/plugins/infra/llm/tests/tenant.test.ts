import { randomUUID } from 'node:crypto'
import { Deferred, Fiber, Stream, Schema } from 'effect'
import { Prompt, Tool } from 'effect/ai'
import { alwaysAsked, compileFeatures, type AiConversation, type AiFeature } from '../src/plugin.ts'
import { deploymentFor, describeCapability } from '../src/server/terms.ts'
import { derive, LlmFeatures, covers, keyOf, Condition } from '../src/server/features.ts'
import { Llm } from '../src/server/service.ts'
import { scriptedProvider } from '../src/testkit/index.ts'
import { sql } from 'kysely'
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { literal } from '@qualy/text'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { profileByCode } from '../src/profiles.ts'
import { creditMicros, type LlmSettings } from '../src/server/config.ts'
import { bodyDigest } from '../src/server/disclosure.ts'
import {
  settings,
  ability,
  feature,
  minutes,
  run,
  ok,
  one,
  rows,
  seed,
  DETAILS,
  auditCodes,
} from './support/tenant.ts'

const cap = ability('booking', {
  purpose: { id: 'booking.write', label: literal('Write') },
  data: [{ id: 'booking.data', label: literal('Bookings'), class: 'synthetic' }],
})
const options = { features: [feature, cap] }
const base = { capabilities: [cap.code] }

const enableSettings = { ...base, kind: 'enable' as const, details: DETAILS }
describe.runIf(postgresAvailable)('settings administration', () => {
  it('checks tenant roles, stale previews, signing evidence, audit, cursor and history ownership', async () => {
    const db = await createTestContext('settings-rights')
    try {
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const t = yield* seed('owner', 'Qualy'),
              other = yield* seed('other')
            const api = (yield* LlmFeatures).admin
            expect((yield* api.settings(t.admin, 'zh-CN')).service.state).toBe('off')
            const preview = yield* api.preview(t.admin, enableSettings, 'zh-CN')
            const input = { ...enableSettings, digest: preview.digest }
            for (const user of [t.unitHead, t.reader]) {
              expect(yield* Effect.flip(api.settings(user, 'zh-CN'))).toMatchObject({
                _tag: 'ACCESS_DENIED',
              })
              expect(yield* Effect.flip(api.change(user, input, 'zh-CN'))).toMatchObject({
                _tag: 'ACCESS_DENIED',
              })
            }
            expect(
              yield* Effect.flip(
                api.change(
                  t.admin,
                  { ...input, details: { ...DETAILS, department: '其他部门' } },
                  'zh-CN',
                ),
              ),
            ).toMatchObject({ _tag: 'LLM_TENANT_NOTICE_CHANGED' })
            expect((yield* api.changes(t.admin, {})).items).toEqual([])
            expect(yield* auditCodes(t.tenant)).toEqual([])
            yield* api.change(t.admin, input, 'zh-CN')
            const events = yield* api.changes(t.admin, {})
            const signed = events.items[0]!
            expect(signed.actor).toEqual({ id: t.admin.userId, displayName: '林管理员' })
            const bodies = []
            for (const e of events.items) {
              const snapshots = yield* api.bodies(t.admin, e.id)
              const snapshot = snapshots.find((r) => r.id === e.id)
              expect(snapshot!.digest).toBe(bodyDigest(snapshot!.body))
              bodies.push(snapshot!.body)
            }
            expect(bodies.join('\n\n')).toBe(preview.body)
            expect(preview.body).toContain(DETAILS.legalName)
            expect(preview.body).toContain(DETAILS.department)
            expect(yield* auditCodes(t.tenant)).toEqual([
              'llm.settings.change',
              'llm.settings.change',
            ])
            const stop = { kind: 'disable' as const }
            yield* api.change(t.admin, stop, 'zh-CN')
            expect((yield* api.change(t.admin, stop, 'zh-CN')).changed).toBe(false)
            expect((yield* api.changes(t.admin, {})).items.map((x) => x.kind)).toEqual([
              'disable',
              'enable',
              'open',
            ])
            expect((yield* api.bodies(t.admin, signed.id))[0]!.body).toBe(bodies[0])
            expect((yield* api.changes(other.admin, {})).items).toEqual([])
            expect(yield* Effect.flip(api.bodies(other.admin, signed.id))).toMatchObject({
              _tag: 'LLM_TENANT_CONFIRMATION_NOT_FOUND',
            })
            expect(yield* Effect.flip(api.changes(t.admin, { cursor: 'nonsense' }))).toMatchObject({
              _tag: 'BAD_REQUEST',
            })
            const trail = JSON.stringify(
              rows(yield* runSql(sql`select * from audit_events where tenant_id=${t.tenant}`)),
            )
            for (const value of Object.values(DETAILS)) expect(trail).not.toContain(value)
          }),
          options,
        ),
      )
    } finally {
      await db.dispose()
    }
  })
  it('rejects incomplete institution details and unavailable deployments', async () => {
    const db = await createTestContext('settings-details')
    try {
      const { admin } = ok(await run(db.url, seed('invalid'), options))
      for (const [field, value] of [
        ['legalName', 'Qualy'],
        ['legalName', '[机构全称]'],
        ['department', ''],
        ['contact', '【联系方式】'],
      ] as const) {
        const input = { ...enableSettings, details: { ...DETAILS, [field]: value } }
        expect(
          ok(
            await run(
              db.url,
              Effect.flatMap(LlmFeatures, (f) =>
                Effect.flip(f.admin.preview(admin, input, 'zh-CN')),
              ),
              options,
            ),
          ),
        ).toMatchObject({ _tag: 'LLM_TENANT_DETAILS_INVALID', field })
      }
      for (const config of [
        settings({ providers: new Map() }),
        settings({ environment: 'production' }),
      ])
        expect(
          ok(
            await run(
              db.url,
              Effect.flatMap(LlmFeatures, (f) =>
                Effect.flip(f.admin.preview(admin, enableSettings, 'zh-CN')),
              ),
              { ...options, settings: config },
            ),
          ),
        ).toMatchObject({ _tag: 'LLM_TENANT_UNAVAILABLE' })
    } finally {
      await db.dispose()
    }
  })
})
it('compares structured conditions, rejecting duplicates and malformed terms', () => {
  const terms = Schema.decodeUnknownSync(Schema.Array(Condition))([
    { _tag: 'retention', id: 'test.history', duration: 'P3Y' },
    { _tag: 'purpose', id: 'test.chat' },
  ])
  expect(keyOf(terms[0]!)).toBe('retention:test.history:P3Y')
  expect(covers(terms, terms.slice(1))).toBe(true)
  expect(covers(terms.slice(1), terms)).toBe(false)
  expect(coveredBad()).toBe(false)
  expect(() => compileFeatures([feature, { ...feature, code: 'other.chat' }])).toThrow()
  function coveredBad() {
    return Schema.is(Condition)({ _tag: 'operator', id: 'bad:name' })
  }
})
it.runIf(postgresAvailable)(
  'requires separate feature and user consent, streams a call without execution, and bills one turn',
  async () => {
    const db = await createTestContext('llm-features')
    try {
      const provider = scriptedProvider([
        {
          content: '',
          calls: [{ name: 'test', id: 'q1', params: { name: 'x' } }],
          usage: { prompt: 50, completion: 12 },
        },
      ])
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin, reader } = yield* seed('features')
            const service = yield* LlmFeatures
            const { code } = feature
            const preview = yield* service.admin.preview(admin, enableSettings, 'zh-CN')
            const change = { ...enableSettings, digest: preview.digest }
            expect((yield* Effect.flip(service.admin.change(reader, change, 'zh-CN')))._tag).toBe(
              'ACCESS_DENIED',
            )
            expect(
              (yield* Effect.flip(
                service.admin.change(admin, { ...change, digest: 'wrong' }, 'zh-CN'),
              ))._tag,
            ).toBe('LLM_TENANT_NOTICE_CHANGED')
            yield* service.admin.change(admin, change, 'zh-CN')
            expect(yield* service.check(admin, code)).toBe(false)
            const model = yield* Llm
            const stream = model.streamTurn({
              feature: code,
              as: admin,
              prompt: Prompt.make('test'),
              tools: [Tool.make('test', { parameters: Schema.Struct({ name: Schema.String }) })],
              maxOutputTokens: 256,
              run: { ref: 'assistant:' + randomUUID(), credits: 10 },
            })
            expect((yield* Effect.flip(Stream.runDrain(stream)))._tag).toBe('LLM_REFUSED')
            const notice = yield* service.info(admin, code, 'zh-CN')
            expect(notice.seen).toBe(false)
            expect((yield* service.info(admin, code, 'zh-CN', notice.digest)).seen).toBe(true)
            const result = yield* Stream.runCollect(stream)
            expect(result.find((p) => p.type === 'tool-call')).toMatchObject({
              name: 'test',
              id: 'q1',
              params: { name: 'x' },
            })
            expect(
              one(yield* runSql(sql`select input_tokens,output_tokens,status from llm_calls`)),
            ).toMatchObject({ status: 'succeeded', input_tokens: 50, output_tokens: 12 })
            expect(yield* auditCodes(admin.tenantId)).toEqual([
              'llm.settings.change',
              'llm.settings.change',
            ])
            return admin
          }),
          { provider, ...options },
        ),
      )
      expect(provider.requests).toHaveLength(1)
      expect(provider.requests[0]?.body).toMatchObject({ stream: true, enable_thinking: false })
      for (const [extra, expected] of [
        [{ operatorId: 'other' }, false],
        [{ defaultProfile: profileByCode('bailian/qwen4-max')! }, true],
      ] as const) {
        expect(
          ok(
            await run(
              db.url,
              Effect.flatMap(LlmFeatures, (s) => s.check(as, feature.code)),
              { settings: settings(extra) },
            ),
          ),
        ).toBe(expected)
      }
    } finally {
      await db.dispose()
    }
  },
)

it.runIf(postgresAvailable)(
  'holds a turn to what it was given except for its last word, and says when an answer never ended',
  async () => {
    const db = await createTestContext('llm-turn-budget')
    try {
      const usage = { prompt: 36, completion: 8 }
      const provider = scriptedProvider([
        { content: 'half of', incomplete: 'length', usage },
        { content: 'the last word', usage },
      ])
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('spent')
            const f = yield* LlmFeatures
            const { digest } = yield* f.admin.preview(admin, enableSettings, 'zh-CN')
            yield* f.admin.change(admin, { ...enableSettings, digest }, 'zh-CN')
            const notice = yield* f.info(admin, feature.code, 'zh-CN')
            yield* f.info(admin, feature.code, 'zh-CN', notice.digest)
            const model = yield* Llm
            const ref = 'assistant:' + randomUUID()
            const turn = (budget: { readonly credits?: number }) =>
              Stream.runDrain(
                model.streamTurn({
                  feature: feature.code,
                  as: admin,
                  prompt: Prompt.make('test'),
                  tools: [],
                  maxOutputTokens: 256,
                  run: { ref, ...budget },
                }),
              )
            expect(yield* Effect.flip(turn({ credits: 10 }))).toMatchObject({
              _tag: 'LLM_PROVIDER_FAILED',
              kind: 'incomplete',
            })
            expect(yield* Effect.flip(turn({ credits: 0.0001 }))).toMatchObject({
              _tag: 'LLM_REFUSED',
              reason: 'run-budget',
            })
            yield* turn({})
            const calls = rows<Record<string, unknown>>(
              yield* runSql(sql`select run_ref, status, error_code, output_tokens
                from llm_calls order by created_at, id`),
            )
            // the first was answered and is charged for; both belong to the one turn
            expect(calls).toEqual([
              {
                run_ref: ref,
                status: 'invalid_output',
                error_code: 'incomplete',
                output_tokens: 8,
              },
              { run_ref: ref, status: 'succeeded', error_code: null, output_tokens: 8 },
            ])
          }),
          { provider, ...options },
        ),
      )
      expect(provider.used).toBe(2)
    } finally {
      await db.dispose()
    }
  },
)

it.runIf(postgresAvailable)(
  'charges discarded turns, settles cancellation and preserves awareness across an off/on cycle',
  async () => {
    const db = await createTestContext('llm-turn-switch')
    try {
      const gate = Deferred.makeUnsafe<void>()
      const provider = scriptedProvider(
        [{ content: 'late', usage: { prompt: 36, completion: 8 } }, { content: 'cancel' }],
        { hold: (i) => (i === 0 ? Deferred.await(gate) : Effect.never) },
      )
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('late')
            const f = yield* LlmFeatures,
              code = feature.code,
              locale = 'zh-CN'
            const { digest } = yield* f.admin.preview(admin, enableSettings, locale)
            yield* f.admin.change(admin, { ...enableSettings, digest }, locale)
            yield* f.info(admin, code, locale, (yield* f.info(admin, code, locale)).digest)
            const stream = (yield* Llm).streamTurn({
              feature: code,
              as: admin,
              prompt: Prompt.make('test'),
              tools: [],
              maxOutputTokens: 256,
              run: { ref: 'assistant:' + randomUUID(), credits: 10 },
            })
            const active = yield* Effect.forkChild(Effect.flip(Stream.runDrain(stream)))
            yield* provider.whenReceived(1)
            yield* f.admin.change(admin, { kind: 'disable' }, locale)
            yield* Deferred.succeed(gate, undefined)
            expect((yield* Fiber.join(active))._tag).toBe('LLM_RESULT_DISCARDED')
            yield* f.admin.change(admin, { kind: 'enable' }, locale)
            expect(yield* f.check(admin, code)).toBe(true)
            const next = yield* Effect.forkChild(Stream.runDrain(stream))
            yield* provider.whenReceived(2)
            yield* Fiber.interrupt(next)
            const results = rows(
              yield* runSql(
                sql`select status,usage_known,cost_micros=reserved_cost_micros as reserved from llm_calls order by id`,
              ),
            )
            expect(results).toMatchObject([
              { status: 'succeeded', usage_known: true },
              { status: 'unknown', reserved: true },
            ])
            expect(yield* auditCodes(admin.tenantId)).toHaveLength(4)
          }),
          { provider, ...options },
        ),
      )
    } finally {
      await db.dispose()
    }
  },
)

it.runIf(postgresAvailable)(
  'stops one person at what one may spend, and neither the others nor what nobody waits for',
  async () => {
    const db = await createTestContext('llm-person-budget')
    const budgets = {
      callMicros: creditMicros(200),
      tenantMicros: creditMicros(10_000),
      personMicros: creditMicros(100),
      tenantWindowDays: 30,
    }
    try {
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin, reader } = yield* seed('person')
            const features = yield* LlmFeatures
            const code = feature.code
            const { digest } = yield* features.admin.preview(admin, enableSettings, 'zh-CN')
            yield* features.admin.change(admin, { ...enableSettings, digest }, 'zh-CN')
            // whoever administers AI is held by no limit of their own; the reader is
            const all = yield* features.admin.preview(admin, { kind: 'everyone' }, 'zh-CN')
            yield* features.admin.change(admin, { kind: 'everyone', digest: all.digest }, 'zh-CN')
            yield* features.info(
              reader,
              code,
              'zh-CN',
              (yield* features.info(reader, code, 'zh-CN')).digest,
            )
            const spent = (userId: string | null, days: number, micros: number) =>
              runSql(sql`
                insert into llm_calls (tenant_id, user_id, purpose, data_class, profile, status,
                  reserved_cost_micros, cost_micros, reserved_credit_micros, credit_micros, created_at, settled_at)
                values (${admin.tenantId}, ${userId}, ${code}, 'synthetic', 'p', 'succeeded',
                  ${micros}, ${micros}, ${micros * 100}, ${micros * 100}, now() - make_interval(days => ${days}), now())`)
            const model = yield* Llm
            const turn = Effect.result(
              Stream.runDrain(
                model.streamTurn({
                  feature: code,
                  as: reader,
                  prompt: Prompt.make('test'),
                  tools: [],
                  maxOutputTokens: 256,
                  run: { ref: 'assistant:' + randomUUID(), credits: 100 },
                }),
              ),
            )
            const reasonOf = (came: Effect.Success<typeof turn>) =>
              came._tag === 'Failure' && 'reason' in came.failure ? came.failure.reason : null
            // what others spent, what nobody waited for and what is long ago are not theirs
            yield* spent(randomUUID(), 1, 5_000_000)
            yield* spent(null, 1, 5_000_000)
            yield* spent(reader.userId, 40, 5_000_000)
            expect(reasonOf(yield* turn)).toBeNull()
            yield* spent(reader.userId, 1, 999_999)
            expect(reasonOf(yield* turn)).toBe('person-budget')
          }),
          {
            provider: scriptedProvider([{ content: 'once', usage: { prompt: 36, completion: 8 } }]),
            ...options,
            settings: settings({ budgets }),
          },
        ),
      )
    } finally {
      await db.dispose()
    }
  },
)

it.runIf(postgresAvailable)(
  'isolates widening by feature, retains a rendered confirmation and rechecks the user only on expansion',
  async () => {
    const db = await createTestContext('llm-coverage')
    const features = options.features
    const operator = { role: 'entrusted' as const, name: 'Demo', contact: 'first@example.test' }
    const deployment = settings({ operatorId: 'operator-a', operator })
    const locale = 'zh-CN'
    try {
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('subset')
            const api = yield* LlmFeatures
            const { digest } = yield* api.admin.preview(admin, enableSettings, locale)
            yield* api.admin.change(admin, { ...enableSettings, digest }, locale)
            yield* api.info(
              admin,
              feature.code,
              locale,
              (yield* api.info(admin, feature.code, locale)).digest,
            )
            return admin
          }),
          { settings: deployment, features },
        ),
      )
      const check = Effect.gen(function* () {
        const api = yield* LlmFeatures
        const view = yield* api.admin.settings(as, locale)
        return {
          states: [view.service, ...view.capabilities].map((c) => c.state),
          allowed: yield* api.check(as, feature.code),
          events: (yield* auditCodes(as.tenantId)).length,
        }
      })
      const renamed = settings({
        operatorId: 'operator-a',
        operator: { ...operator, name: 'Renamed', contact: 'other@example.test' },
        defaultProfile: profileByCode('bailian/qwen3.7-plus')!,
      })
      expect(ok(await run(db.url, check, { settings: renamed, features }))).toEqual({
        states: ['on', 'on'],
        allowed: true,
        events: 2,
      })
      for (const patch of [
        { operatorId: 'operator-b' },
        { defaultProfile: { ...deployment.defaultProfile, regionId: 'cn-other' } },
        { defaultProfile: { ...deployment.defaultProfile, recipientId: 'other' } },
      ]) {
        expect(
          ok(await run(db.url, check, { settings: { ...deployment, ...patch }, features })),
        ).toEqual({ states: ['paused', 'paused'], allowed: false, events: 2 })
      }
      const extra = { id: 'test.extra', label: literal('Extra'), class: 'synthetic' as const }
      const wide = [{ ...feature, data: [...feature.data, extra] }, cap]
      const expanded = { settings: deployment, features: wide }
      expect(ok(await run(db.url, check, expanded))).toEqual({
        states: ['paused', 'paused'],
        allowed: false,
        events: 2,
      })
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const api = yield* LlmFeatures
            const next = { kind: 'reconfirm' as const }
            const { digest } = yield* api.admin.preview(as, next, locale)
            yield* api.admin.change(as, { ...next, digest }, locale)
            expect((yield* check).allowed).toBe(false)
            const info = yield* api.info(as, feature.code, locale)
            expect(info.seen).toBe(false)
            yield* api.info(as, feature.code, locale, info.digest)
            expect((yield* check).allowed).toBe(true)
            const confirmations = rows<{ body: string; conditions: unknown; kind: string }>(
              yield* runSql(
                sql`select snapshot->>'body' as body,snapshot->'conditions' as conditions,kind from llm_changes where tenant_id=${as.tenantId} and kind in ('enable','reconfirm') order by id`,
              ),
            )
            expect(confirmations.map((x) => x.kind)).toEqual(['enable', 'reconfirm'])
            expect(confirmations[0]?.body).toContain(
              operator.contact.replace('@', '&#64;').replace('.', '&#46;'),
            )
            expect(JSON.stringify(confirmations[0]?.conditions)).not.toContain(operator.contact)
            expect(JSON.stringify(confirmations[0]?.conditions)).not.toContain(
              operator.contact.replace('@', '&#64;').replace('.', '&#46;'),
            )
            const audit = JSON.stringify(
              rows(
                yield* runSql(
                  sql`select * from audit_events where action_code='llm.settings.change'`,
                ),
              ),
            )
            expect(audit).toContain('data:test.extra')
            expect(audit).not.toContain(operator.contact)
            expect(audit).not.toContain(
              operator.contact.replace('@', '&#64;').replace('.', '&#46;'),
            )
          }),
          expanded,
        ),
      )
      expect(ok(await run(db.url, check, { settings: deployment, features }))).toEqual({
        states: ['on', 'on'],
        allowed: true,
        events: 3,
      })
    } finally {
      await db.dispose()
    }
  },
)

it('keeps paired processing destinations, role-specific models and the material agreement distinct', () => {
  const config = settings()
  const { embedding, rerank } = config.kindProfiles
  const a = { ...embedding, recipientId: 'a', regionId: 'north' }
  const b = { ...rerank, recipientId: 'b', regionId: 'south' }
  const cap = ability('search', {
    steps: [
      { id: 'place', kind: 'embedding' },
      { id: 'order', kind: 'rerank' },
    ],
  })
  const catalog = [feature, cap]
  const under = (embedding: typeof a, rerank: typeof b) =>
    derive(settings({ kindProfiles: { embedding, rerank } }), catalog, cap)!
  expect(compileFeatures(catalog)).toHaveLength(2)
  expect(() => compileFeatures([cap])).toThrow()
  const current = under(a, b)
  expect(current.profiles.map((x) => x.kind)).toEqual(['embedding', 'rerank'])
  const swapped = under({ ...a, regionId: 'south' }, { ...b, regionId: 'north' })
  expect(covers(current.terms, swapped.terms)).toBe(false)
  // another model of the same company in the same place is nothing new to say
  expect(covers(current.terms, under({ ...a, model: 'other' }, b).terms)).toBe(true)
  const service = derive(config, catalog, feature)!
  expect(service.terms.some((t) => t._tag === 'agreement')).toBe(true)
  expect(
    covers(
      service.terms.filter((t) => t._tag !== 'agreement'),
      service.terms,
    ),
  ).toBe(false)
  expect(service.terms.some((t) => t._tag === 'destination')).toBe(true)
  expect(current.terms.some((t) => t._tag === 'agreement')).toBe(false)
})

it('says in the annex what every ability is for, reads and may do', () => {
  const config = settings()
  const moving = ability('moving', {
    purpose: { id: 'purpose.moving', label: literal('调整已有的预订。') },
    data: [{ id: 'data.moving', label: literal('预订记录'), class: 'synthetic' }],
    operations: [
      { id: 'moving.move', label: literal('改期'), undo: literal('改回原来的时间'), reach: 'own' },
      { id: 'moving.cancel', label: literal('取消'), undo: null, reach: 'own' },
    ],
  })
  const looking = ability('looking')
  const catalog = [feature, moving, looking]
  const [service, ...scope] = catalog.map((item) => derive(config, catalog, item)!)
  const { body } = deploymentFor(config, service!, scope, DETAILS)
  expect(body.split('\n').find((line) => line.startsWith('| 已开通功能范围'))).toBe(
    '| 已开通功能范围 | test；moving（调整已有的预订，预订记录，可执行的操作：改期、取消）；looking（looking，looking） |',
  )
})

it.runIf(postgresAvailable)(
  'sends what an ability read only to a model that may have it, and records how sensitive it was',
  async () => {
    const db = await createTestContext('llm-turn-class')
    try {
      const provider = scriptedProvider([{ content: 'one' }, { content: 'two' }])
      const notes = ability('notes', {
        data: [{ id: 'data.notes', label: literal('Notes'), class: 'tenant_content' }],
      })
      const people = ability('people', {
        data: [{ id: 'data.people', label: literal('People'), class: 'personal' }],
      })
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('classes')
            const f = yield* LlmFeatures
            const enable = {
              kind: 'enable' as const,
              details: DETAILS,
              capabilities: [notes.code],
            }
            const { digest } = yield* f.admin.preview(admin, enable, 'zh-CN')
            yield* f.admin.change(admin, { ...enable, digest }, 'zh-CN')
            yield* f.info(
              admin,
              feature.code,
              'zh-CN',
              (yield* f.info(admin, feature.code, 'zh-CN')).digest,
            )
            expect(yield* f.permit(admin, feature.code, notes.code)).toBe(true)
            const model = yield* Llm
            const turn = (capabilities: readonly { code: string; allowed: boolean }[]) =>
              Stream.runDrain(
                model.streamTurn({
                  feature: feature.code,
                  as: admin,
                  prompt: Prompt.make('test'),
                  tools: [],
                  capabilities,
                  maxOutputTokens: 256,
                  run: { ref: 'assistant:' + randomUUID(), credits: 10 },
                }),
              )
            // one that is only on offer has read nothing yet
            yield* turn([{ code: notes.code, allowed: false }])
            yield* turn([{ code: notes.code, allowed: true }])
            expect(yield* Effect.flip(turn([{ code: people.code, allowed: true }]))).toMatchObject({
              _tag: 'LLM_REFUSED',
              reason: 'not-permitted',
            })
            const undeclared = yield* Effect.exit(turn([{ code: 'test.nobody', allowed: true }]))
            expect(String(undeclared)).toContain('nobody declared')
            const recorded = rows<Record<string, unknown>>(
              yield* runSql(sql`select data_class from llm_calls order by created_at, id`),
            )
            expect(recorded.map((x) => x['data_class'])).toEqual(['synthetic', 'tenant_content'])
          }),
          { provider, features: [feature, notes, people] },
        ),
      )
      expect(provider.requests).toHaveLength(2)
    } finally {
      await db.dispose()
    }
  },
)

it('refuses declarations an institution could not be told plainly', () => {
  const [change, publish] = [
    { id: 'test.change', label: literal('Change'), undo: literal('Undo'), reach: 'own' },
    { id: 'test.publish', label: literal('Publish'), undo: null, reach: 'shared' },
  ] as const
  expect([change, publish].map(alwaysAsked)).toEqual([false, true])
  expect(alwaysAsked({ undo: literal('Undo'), reach: 'shared' })).toBe(true)
  expect(
    compileFeatures([feature, ability('one', { operations: [change] }), minutes]),
  ).toHaveLength(3)
  const about = { data: minutes.data.map((x) => ({ ...x, class: 'personal' as const })) }
  const basis = { id: 'meetings.consent', label: literal('Everyone present agreed') }
  expect(compileFeatures([feature, { ...minutes, ...about, basis }])).toHaveLength(2)
  const refused: [string, readonly AiFeature[]][] = [
    ['a second service', [feature, { ...feature, code: 'other.chat' }]],
    ['nothing said about its data', [feature, ability('one', { data: [] })]],
    ['no period', [feature, { ...minutes, retention: [] }]],
    ['people read with nobody there, on no basis', [feature, { ...minutes, ...about }]],
    [
      'an operation declared twice',
      [feature, ability('one', { operations: [change] }), ability('two', { operations: [change] })],
    ],
  ]
  for (const [what, items] of refused)
    expect(() => compileFeatures(items), what).toThrow('AI declarations')
})

it('asks again when an ability reads something personal or can do more, and says so', () => {
  const config = settings()
  const change = {
    id: 'test.change',
    label: literal('Change'),
    undo: literal('Undo'),
    reach: 'own' as const,
  }
  const confirmed = ability('one', { operations: [change] })
  const terms = (item: AiConversation) => derive(config, [feature, item], item)?.terms ?? []
  const before = terms(confirmed)
  expect(before.map(keyOf)).toContain('operation:test.change:own:undo')
  const moved = {
    'a new operation': { operations: [change, { ...change, id: 'test.publish' }] },
    'one that reaches others now': { operations: [{ ...change, reach: 'shared' as const }] },
    'one that cannot be undone now': { operations: [{ ...change, undo: null }] },
  }
  for (const [what, next] of Object.entries(moved))
    expect(covers(before, terms({ ...confirmed, ...next })), what).toBe(false)
  // other words for the same thing are not another thing
  const reworded = { operations: [{ ...change, label: literal('Alter') }] }
  expect(covers(before, terms({ ...confirmed, ...reworded }))).toBe(true)
  expect(covers(before, terms({ ...confirmed, operations: [] }))).toBe(true)
  // about a person: no model here may have it, and only this ability goes without
  const personal = ability('one', {
    data: confirmed.data.map((x) => ({ ...x, class: 'personal' as const })),
  })
  expect(derive(config, [feature, personal], personal)).toBeUndefined()
  expect(derive(config, [feature, personal], feature)).toBeDefined()
  expect(describeCapability(personal, 'zh-CN').data).toEqual(['one（个人信息）'])
  const cleared = {
    ...config,
    defaultProfile: {
      ...config.defaultProfile,
      dataClasses: [...config.defaultProfile.dataClasses, 'personal' as const],
    },
  }
  const allowed = derive(cleared, [feature, personal], personal)!.terms
  expect(allowed.map(keyOf)).toContain('data:data.one:personal')
  expect(covers(before, allowed)).toBe(false)
})

it.runIf(postgresAvailable)(
  'isolates new and changed capabilities and pauses all on a service change',
  async () => {
    const db = await createTestContext('llm-scopes')
    try {
      const first = ability('first'),
        second = ability('second'),
        third = ability('third')
      const features = [feature, first, second]
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('scopes')
            const service = yield* LlmFeatures
            const input = {
              kind: 'enable' as const,
              details: DETAILS,
              capabilities: [first.code, second.code],
            }
            const { digest } = yield* service.admin.preview(admin, input, 'en-US')
            yield* service.admin.change(admin, { ...input, digest }, 'en-US')
            return admin
          }),
          { features },
        ),
      )
      const states = async (features: AiFeature[], deployment?: LlmSettings) =>
        ok(
          await run(
            db.url,
            Effect.flatMap(LlmFeatures, (api) =>
              api.admin
                .settings(as, 'en-US')
                .pipe(Effect.map((v) => [v.service, ...v.capabilities])),
            ),
            { features, ...(deployment && { settings: deployment }) },
          ),
        ).map((s) => s.state)
      const extra = { id: 'test.extra', label: literal('Extra'), class: 'synthetic' as const }
      expect(await states([...features, third])).toEqual(['on', 'on', 'on', 'off'])
      expect(await states([feature, { ...first, data: [...first.data, extra] }, second])).toEqual([
        'on',
        'paused',
        'on',
      ])
      // about a person, which no model here may have: that ability alone goes
      // without, and the rest can still be confirmed
      const personal = {
        ...first,
        data: first.data.map((x) => ({ ...x, class: 'personal' as const })),
      }
      const changed = { ...second, data: [...second.data, extra] }
      expect(await states([feature, personal, second])).toEqual(['on', 'paused', 'on'])
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            const next = { kind: 'reconfirm' as const }
            const { digest, body } = yield* f.preview(as, next, 'en-US')
            expect(body).toContain('Extra')
            yield* f.change(as, { ...next, digest }, 'en-US')
            const settings = yield* f.settings(as, 'en-US')
            expect(settings.capabilities.map((c) => [c.state, c.available])).toEqual([
              ['paused', false],
              ['on', true],
            ])
            // it reaches no provider, so none is said to be used for it
            expect(settings.providers.flatMap((p) => p.capabilities)).toEqual([second.code])
          }),
          { features: [feature, personal, changed] },
        ),
      )
      expect(await states([{ ...feature, data: [...feature.data, extra] }, first, second])).toEqual(
        ['paused', 'paused', 'paused'],
      )
      // and so does one that now also asks somebody elsewhere
      const embedding = { ...settings().kindProfiles.embedding, regionId: 'elsewhere' }
      expect(
        await states(
          [feature, { ...first, steps: [{ id: 'place', kind: 'embedding' }] }, second],
          settings({ kindProfiles: { ...settings().kindProfiles, embedding } }),
        ),
      ).toEqual(['on', 'paused', 'on'])
    } finally {
      await db.dispose()
    }
  },
)

describe.runIf(postgresAvailable)('assistant settings', () => {
  it('serializes enabling, reuses source snapshots, and requires a new digest after expansion', async () => {
    const db = await createTestContext('assistant-admin')
    try {
      const { admin, reader } = ok(await run(db.url, seed('institution'), options))
      const enable = {
        ...base,
        kind: 'enable' as const,
        details: { ...DETAILS, department: '会务 | <https://invalid>\n# 标题' },
      }
      const initial = Effect.gen(function* () {
        const f = (yield* LlmFeatures).admin
        const { digest } = yield* f.preview(admin, enable, 'zh-CN')
        return yield* f.change(admin, { ...enable, digest }, 'zh-CN')
      })
      const results = await Promise.all([
        run(db.url, initial, options),
        run(db.url, initial, options),
      ])
      expect(results.map(ok).filter((v) => v.changed)).toHaveLength(1)
      const history = () =>
        db
          .query<{
            id: string
            operation_id: string
            occurred_at: Date
            kind: string
            snapshot: unknown
            references: Record<string, string>
          }>('select * from llm_changes order by occurred_at, sequence')
          .then((r) => r.rows)
      const first = await history()
      expect(first.map((r) => r.kind)).toEqual(['enable', 'open'])
      expect(first[0]!.operation_id).toBe(first[1]!.operation_id)
      expect(first[0]!.occurred_at).toEqual(first[1]!.occurred_at)
      expect(first.every((r) => r.snapshot)).toBe(true)
      expect(first[0]!.snapshot).toMatchObject({ locale: 'zh-CN', version: '2026-12-23' })
      const body = Schema.decodeUnknownSync(Schema.Struct({ body: Schema.String }))(
        first[0]!.snapshot,
      ).body
      expect(body).toContain('附表：当前部署与第三方模型服务说明')
      // the day it was confirmed, in the text that was read and kept
      const day = (at: Date) =>
        new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' }).format(
          at,
        )
      expect(body).toContain('生效日期：' + day(new Date(first[0]!.occurred_at)))
      // stated as facts: nothing marked as an example or as unchecked
      expect(body).not.toMatch(/（示例）|示例运营方|尚未核实|example\.invalid/)
      expect(body).not.toContain('<https://invalid>')
      expect(body).toContain('&#124;')
      expect(
        body
          .split('## 附表')
          .at(-1)!
          .split('\n')
          .filter((line) => line.startsWith('|')),
      ).toHaveLength(8)

      const changes = Effect.gen(function* () {
        const f = (yield* LlmFeatures).admin
        const state = yield* f.settings(admin, 'en-US')
        expect(state.service.state).toBe('on')
        expect(state.providers[0]?.capabilities).toContain(cap.code)
        expect((yield* f.attention(admin)).needsAttention).toBe(false)
        expect(yield* Effect.flip(f.attention(reader))).toMatchObject({ _tag: 'ACCESS_DENIED' })
        const firstPage = yield* f.changes(admin, { limit: '1' })
        expect(firstPage.items.map((i) => i.kind)).toEqual(['enable'])
        expect(JSON.stringify(firstPage)).not.toContain(DETAILS.contact)
        const secondPage = yield* f.changes(admin, { limit: '1', cursor: firstPage.nextCursor! })
        expect(secondPage.items.map((i) => i.kind)).toEqual(['open'])
        expect(secondPage.nextCursor).toBeNull()
        // what stands now is what was confirmed, dated as it was
        expect((yield* f.agreement(admin)).body).toBe(body)
        expect((yield* f.bodies(admin, first[0]!.id))[0]?.body).toBe(body)
        // an ability's terms come under the agreement they were opened under
        const opened = yield* f.bodies(admin, first[1]!.id)
        expect(opened.map((x) => x.id)).toEqual([first[0]!.id, first[1]!.id])
        expect(opened[0]!.body).toBe(body)
        expect(yield* Effect.flip(f.bodies(reader, first[0]!.id))).toMatchObject({
          _tag: 'ACCESS_DENIED',
        })
        expect(
          yield* Effect.flip(f.change(reader, { ...base, kind: 'close' }, 'zh-CN')),
        ).toMatchObject({ _tag: 'ACCESS_DENIED' })
        for (const kind of ['disable', 'enable', 'close', 'open', 'close'] as const)
          yield* f.change(admin, { ...base, kind }, 'zh-CN')
        const edit = {
          kind: 'details' as const,
          details: { ...DETAILS, department: '新的部门' },
        }
        yield* f.change(admin, edit, 'zh-CN')
        expect((yield* f.change(admin, edit, 'zh-CN')).changed).toBe(false)
      })
      ok(await run(db.url, changes, options))
      const records = await history()
      expect(records).toHaveLength(8)
      expect(records[0]).toEqual(first[0])
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            expect((yield* f.bodies(admin, records[3]!.id)).map((x) => x.body)).toEqual([body])
            expect((yield* f.bodies(admin, records[5]!.id)).map((x) => x.id)).toEqual([
              first[0]!.id,
              first[1]!.id,
            ])
            const list = yield* f.changes(admin, {})
            expect(list.items[0]?.changes).toEqual([
              { field: 'department', before: expect.stringContaining('会务'), after: '新的部门' },
            ])
            expect(list.items.filter((r) => r.kind === 'disable')).toMatchObject([
              { hasTerms: false, capabilities: [], changes: [] },
            ])
            expect(list.items.filter((r) => r.kind === 'close')).toMatchObject(
              [1, 2].map(() => ({ hasTerms: false, capabilities: [{ code: cap.code }] })),
            )
            // put right since, and not confirmed again
            const now = (yield* f.agreement(admin)).body
            expect(now).toContain('新的部门')
            expect(now).not.toContain('会务')
            expect((yield* f.settings(admin, 'en-US')).capabilities[0]).toMatchObject({
              state: 'off',
              unchanged: true,
              // opened again on the same terms, it still answers to the first record
              confirmed: { change: first[1]!.id, by: { displayName: '林管理员' } },
            })
          }),
          options,
        ),
      )
      expect(records[3]).toMatchObject({
        snapshot: null,
        references: { [feature.code]: first[0]!.id },
      })
      expect(records[5]).toMatchObject({ snapshot: null, references: { [cap.code]: first[1]!.id } })
      const extra = { id: 'test.new', label: literal('Another'), class: 'synthetic' as const }
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            const next = { ...base, kind: 'open' as const }
            expect(yield* Effect.flip(f.change(admin, next, 'zh-CN'))).toMatchObject({
              _tag: 'LLM_TENANT_NOTICE_CHANGED',
            })
            const preview = yield* f.preview(admin, next, 'zh-CN')
            yield* f.change(admin, { ...next, digest: preview.digest }, 'zh-CN')
          }),
          { features: [feature, { ...cap, data: [...cap.data, extra] }] },
        ),
      )
      expect((await history()).at(-1)?.snapshot).toBeTruthy()
    } finally {
      await db.dispose()
    }
  })
  it('refuses a text read before midnight, and takes the one dated today', async () => {
    const db = await createTestContext('assistant-midnight')
    try {
      const { admin } = ok(await run(db.url, seed('midnight'), options))
      const enable = { ...base, kind: 'enable' as const, details: DETAILS }
      vi.useFakeTimers({ toFake: ['Date'] })
      const act = <A, E>(
        use: (f: Effect.Success<typeof LlmFeatures>['admin']) => Effect.Effect<A, E>,
      ) =>
        run(
          db.url,
          Effect.flatMap(LlmFeatures, (f) => use(f.admin)),
          options,
        ).then(ok)
      // a minute to midnight in Beijing, which is still the afternoon in UTC
      vi.setSystemTime('2026-12-22T15:59:00Z')
      const late = await act((f) => f.preview(admin, enable, 'zh-CN'))
      expect(late.body).toContain('生效日期：2026年12月22日')
      vi.setSystemTime('2026-12-22T16:00:00Z')
      expect(
        await act((f) => Effect.flip(f.change(admin, { ...enable, digest: late.digest }, 'zh-CN'))),
      ).toMatchObject({ _tag: 'LLM_TENANT_NOTICE_CHANGED' })
      const today = await act((f) => f.preview(admin, enable, 'zh-CN'))
      expect(today.body).toContain('生效日期：2026年12月23日')
      await act((f) => f.change(admin, { ...enable, digest: today.digest }, 'zh-CN'))
      // the day moving on is not a change in what was agreed to
      vi.setSystemTime('2026-12-25T00:00:00Z')
      expect((await act((f) => f.settings(admin, 'zh-CN'))).service).toMatchObject({
        state: 'on',
        unchanged: true,
      })
    } finally {
      vi.useRealTimers()
      await db.dispose()
    }
  })
  it('corrects who the institution is while the assistant is off, and leaves it off', async () => {
    const db = await createTestContext('assistant-off-details')
    try {
      const { admin } = ok(await run(db.url, seed('off'), options))
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            const edit = {
              kind: 'details' as const,
              details: { ...DETAILS, department: '新的部门' },
            }
            // there is nobody to correct before the first confirmation
            expect(yield* Effect.flip(f.change(admin, edit, 'zh-CN'))).toMatchObject({
              _tag: 'LLM_TENANT_UNAVAILABLE',
            })
            const features = yield* LlmFeatures
            const describe = features.deployment(admin, feature.code)
            expect((yield* Effect.flip(describe))._tag).toBe('LLM_TENANT_UNAVAILABLE')
            const enable = { ...base, kind: 'enable' as const, details: DETAILS }
            const { digest } = yield* f.preview(admin, enable, 'zh-CN')
            yield* f.change(admin, { ...enable, digest }, 'zh-CN')
            // whoever uses it reads what it reaches, by the words that name it
            const [first] = (yield* features.info(admin, feature.code, 'zh-CN')).tips
            const { title, body } = yield* describe
            expect(first!.link).toBe(`《${title}》`)
            expect(first!.body).toContain(first!.link)
            expect(body).toContain('通义云启')
            expect(body).toContain('Write')
            yield* f.change(admin, { ...base, kind: 'close' }, 'zh-CN')
            expect((yield* describe).body).not.toContain('Write')
            yield* f.change(admin, { kind: 'disable' }, 'zh-CN')
            expect((yield* Effect.flip(describe))._tag).toBe('LLM_TENANT_UNAVAILABLE')
            yield* f.change(admin, edit, 'zh-CN')
            const settings = yield* f.settings(admin, 'zh-CN')
            expect(settings.details?.department).toBe('新的部门')
            expect(settings.service).toMatchObject({ enabled: false, state: 'off' })
            expect((yield* f.changes(admin, {})).items[0]).toMatchObject({
              kind: 'details',
              changes: [{ field: 'department', before: DETAILS.department, after: '新的部门' }],
            })
          }),
          options,
        ),
      )
    } finally {
      await db.dispose()
    }
  })
  it('says why an ability cannot be used, and nothing of it to somebody who may not', async () => {
    const db = await createTestContext('ability-standing')
    try {
      const all = [feature, cap, ability('unopened')]
      const people = ok(await run(db.url, seed('standing'), { features: all }))
      const states = (as: typeof people.admin, features: readonly AiFeature[]) =>
        run(
          db.url,
          Effect.gen(function* () {
            const seen = yield* (yield* LlmFeatures).access(as, feature.code, 'zh-CN')
            return seen.map(({ state, usable }) => [state, usable])
          }),
          { features },
        ).then(ok)
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* LlmFeatures
            const { digest } = yield* f.admin.preview(people.admin, enableSettings, 'zh-CN')
            yield* f.admin.change(people.admin, { ...enableSettings, digest }, 'zh-CN')
            const { digest: seen } = yield* f.info(people.admin, feature.code, 'zh-CN')
            yield* f.info(people.admin, feature.code, 'zh-CN', seen)
          }),
          { features: all },
        ),
      )
      expect(await states(people.admin, all)).toEqual([
        ['open', true],
        ['closed', false],
      ])
      expect(await states(people.reader, all)).toEqual([
        ['forbidden', false],
        ['forbidden', false],
      ])
      const more = { id: 'booking.guests', label: literal('Guests'), class: 'synthetic' } as const
      expect(await states(people.admin, [feature, { ...cap, data: [...cap.data, more] }])).toEqual([
        ['paused', false],
      ])
      // nothing this deployment has may be sent what is about people
      const sensitive = cap.data.map((data) => ({ ...data, class: 'personal' as const }))
      expect(await states(people.admin, [feature, { ...cap, data: sensitive }])).toEqual([
        ['unsupported', false],
      ])
    } finally {
      await db.dispose()
    }
  })
})
