import { randomUUID } from 'node:crypto'
import { Schema, Effect, Layer, Redacted, Deferred } from 'effect'
import { Chat, Prompt, Tool } from 'effect/ai'
import { sql } from 'kysely'
import { describe, it, expect } from 'vitest'
import {
  createTestContext,
  databaseFor,
  runSql,
  postgresAvailable,
} from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as org } from '@qualy/plugin-org/db'
import { entities as auth } from '@qualy/plugin-auth/db'
import { entities as access } from '@qualy/plugin-rbac/db'
import { entities as audit } from '@qualy/plugin-audit/db'
import { entities as files } from '@qualy/plugin-storage/db'
import { Storage, DEFAULT_LIMITS, StorageConfig } from '@qualy/plugin-storage/server'
import { registryLayer } from '@qualy/plugin-storage/server/registry'
import { serviceLayer as storageOnlyLayer } from '@qualy/plugin-storage/server/service'
import { backendLayer, memoryBackend } from '@qualy/plugin-storage/testkit'
import { entities as llm } from '@qualy/plugin-llm/db'
import { permissions as management } from '@qualy/plugin-llm/permissions'
import { llmActions } from '@qualy/plugin-llm/actions'
import { profileByCode } from '@qualy/plugin-llm/profiles'
import { LlmConfig, LlmFeatures } from '@qualy/plugin-llm/server'
import { LlmPurposeCatalog, FeatureCatalog, type AiConversation } from '@qualy/plugin-llm/plugin'
import {
  featureLayer,
  serviceLayer,
  scriptedProvider,
  type ProviderReply,
} from '@qualy/plugin-llm/testkit'
import { Send } from '../src/api.ts'
import { assistantFeature } from '../src/index.ts'
import { permissions } from '../src/permissions.ts'
import { Operation } from '../src/actions.ts'
import { entities } from '../src/db/entities.ts'
import { Assistant, makeAssistant } from '../src/server/index.ts'
import { decode } from '../src/server/dialogue.ts'
import { purge, interrupt } from '../src/server/db.ts'
import { AssistantTools } from '../src/plugin.ts'
const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows

/** two staff with identical rights and a user without them */
const seed = (slug: string, name = slug) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${name}) returning id`),
    ).id
    const orgType = one<{ id: string }>(
      yield* runSql(
        sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
      ),
    ).id
    const root = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
        values (${tenant}, null, ${orgType}, 'Root', 'r'::ltree, 0) returning id`),
    ).id
    const staff = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`),
    ).id
    const user = (displayName: string) =>
      runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, ${displayName}, ${staff}, ${root}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const admin = yield* user('林管理员')
    const reader = yield* user('Reader')
    const colleague = yield* user('Other staff')
    const permission = one<{ id: string }>(
      yield* runSql(sql`
        insert into permissions (code, plugin, name, target_kind)
        values ('llm.tenant.manage', 'llm', 'manage ai', 'tenant')
        on conflict (code) do update set code = excluded.code returning id`),
    ).id
    const role = (kind: 'tenant' | 'org', code: string) =>
      runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${tenant}, ${code}, ${code}, ${kind}, 'active', 'explicit',
          ${kind === 'org' ? 'unrestricted' : null}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const delegated = yield* role('tenant', 'ai')
    const use = one<{ id: string }>(
      yield* runSql(
        sql`insert into permissions (code,plugin,name,target_kind) values ('assistant.use','assistant','assistant','tenant') on conflict (code) do update set code=excluded.code returning id`,
      ),
    ).id
    yield* runSql(
      sql`insert into role_permissions(tenant_id,role_id,permission_id)values(${tenant},${delegated},${use})`,
    )
    for (const id of [delegated]) {
      yield* runSql(sql`
        insert into role_permissions (tenant_id, role_id, permission_id)
        values (${tenant}, ${id}, ${permission})`)
    }
    yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${admin}, ${delegated})`)
    yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${colleague}, ${delegated})`)
    const principal = (userId: string): Principal => ({
      tenantId: tenant,
      userId,
      sessionId: userId,
    })
    return {
      tenant,
      admin: principal(admin),
      reader: principal(reader),
      colleague: principal(colleague),
    }
  })

const testCapability: AiConversation = {
  kind: 'conversation',
  name: assistantFeature.name,
  code: 'test.suggest',
  permission: 'llm.tenant.manage',
  purpose: { ...assistantFeature.purpose, id: 'test.purpose' },
  data: [{ id: 'test.data', label: assistantFeature.name, class: 'synthetic' }],
  operations: [],
}
const feature = assistantFeature.code
const details = { legalName: '示例机构', department: '信息部', contact: 'contact@example.test' }
const start = Effect.gen(function* () {
  const { admin, reader, colleague } = yield* seed('assistant')
  const f = yield* LlmFeatures
  const service = yield* Assistant
  const locale = 'zh-CN'
  const input = {
    kind: 'enable' as const,
    details,
    capabilities: [testCapability.code],
  }
  const enable = Effect.gen(function* () {
    const { digest } = yield* f.admin.preview(admin, input, locale)
    yield* f.admin.change(admin, { ...input, digest }, locale)
  })
  yield* enable
  expect(yield* Effect.flip(service.list(admin, {}))).toMatchObject({ reason: 'unavailable' })
  for (const as of [admin, colleague]) {
    const info = yield* f.info(as, feature, locale)
    yield* f.info(as, feature, locale, info.digest)
  }
  const { id } = yield* service.create(admin)
  const read = service.get(admin, id)
  const finished = Effect.gen(function* () {
    for (let i = 0; i < 300; i++) {
      const snapshot = yield* read
      if (snapshot.turn?.status !== 'running') return snapshot
      yield* Effect.sleep(10)
    }
    return yield* Effect.die(new Error('Assistant did not finish'))
  })
  return {
    id,
    admin,
    reader,
    colleague,
    enable,
    disable: f.admin.change(admin, { kind: 'disable' }, locale),
    service,
    read,
    finished,
  }
})
const backend = memoryBackend()
const upload = Effect.fn('test.upload')(function* (as: Principal, filename: string, text: string) {
  const service = yield* Assistant
  const bytes = Buffer.from(text)
  const ticket = yield* service.prepareText(as, { filename, size: bytes.length })
  backend.put('attachments/' + as.tenantId + '/' + ticket.attachmentId, bytes)
  return (yield* service.completeText(as, ticket.reservationId)).id
})
const executed: string[] = []
const setup = (url: string, provider: ReturnType<typeof scriptedProvider>) => {
  const storage = storageOnlyLayer.pipe(
    Layer.provideMerge(backendLayer(backend)),
    Layer.provideMerge(registryLayer),
    Layer.provideMerge(
      Layer.succeed(StorageConfig, { defaultBackend: 'memory', limits: DEFAULT_LIMITS }),
    ),
  )
  const base = booted(
    rbacLayer.pipe(
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'llm', actions: llmActions },
                { owner: 'rbac', actions: accessActions },
                { owner: 'assistant', actions: [Operation] },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, {
            entities: [...org, ...auth, ...access, ...audit, ...files, ...llm, ...entities],
          }),
          uiLayer,
        ),
      ),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'llm', permissions: management },
        { owner: 'assistant', permissions },
      ]),
    },
  )
  const gateway = Layer.mergeAll(featureLayer, serviceLayer).pipe(
    Layer.provide(
      Layer.mergeAll(
        provider.layer,
        Layer.succeed(FeatureCatalog, [
          assistantFeature,
          testCapability,
          {
            ...testCapability,
            code: 'test.second',
            purpose: { id: 'second.purpose', label: assistantFeature.name },
            data: [{ id: 'second.data', label: assistantFeature.name, class: 'synthetic' }],
          },
        ]),
        Layer.succeed(LlmPurposeCatalog, []),
        Layer.succeed(LlmConfig, {
          environment: 'development',
          operator: undefined,
          defaultProfile: profileByCode('bailian/qwen4-max')!,
          purposeProfiles: new Map(),
          providers: new Map<'bailian', { apiUrl: string; apiKey: Redacted.Redacted<string> }>([
            ['bailian', { apiUrl: 'https://provider.test/v1', apiKey: Redacted.make('test') }],
          ]),
          budgets: { callMicros: 2000000n, tenantMicros: 100000000n, tenantWindowDays: 30 },
          concurrency: 3,
          timeoutMs: 30000,
          queueTimeoutMs: 30000,
        }),
      ),
    ),
  )
  const lookup = AssistantTools.define(
    Tool.make('lookup', { parameters: Schema.Struct({}) }),
    'read',
    (_, ctx) =>
      Effect.sync(() => {
        executed.push(ctx.callId)
        return { value: { private: 'hidden-lookup-value' } }
      }),
    { instructions: 'Lookup-specific instructions' },
  )
  const proposal = AssistantTools.define(
    Tool.make('suggest', { parameters: Schema.Struct({}) }),
    'proposal',
    () =>
      Effect.succeed({
        value: 'suggested',
        artifact: { base: 1 },
        summary: 'summary',
        object: { id: 'a', version: '1', type: 'test', name: 'Example' },
      }),
    { terms: { assistant: assistantFeature.name }, stale: () => Effect.succeed(false) },
  )
  return Layer.effect(
    Assistant,
    makeAssistant([
      { ...proposal, capability: testCapability.code },
      { ...lookup, capability: testCapability.code },
    ]),
  ).pipe(Layer.provideMerge(Layer.merge(gateway, storage)), Layer.provideMerge(base))
}
const run = async <E>(
  provider: ReturnType<typeof scriptedProvider>,
  work: Effect.Effect<void, E, Layer.Success<ReturnType<typeof setup>>>,
) => {
  const db = await createTestContext('assistant')
  try {
    await Effect.runPromise(work.pipe(Effect.provide(setup(db.url, provider))))
  } finally {
    await db.dispose()
  }
}
const usage = { prompt: 300, completion: 60 }
const title = { content: '“会议安排检查！”', usage }
const message = { content: 'done', usage }
const ask = (id: string) => ({
  name: 'ask_user',
  id,
  params: { question: 'How many?', options: ['One', 'Two'], allowText: true },
})
const calls = (
  ...calls: NonNullable<Extract<ProviderReply, { content: string }>['calls']>
): ProviderReply => ({ content: '', calls, usage })
const first = () => ({ key: randomUUID(), revision: 0, text: 'Count example' })
describe.runIf(postgresAvailable)('assistant conversations', () => {
  it('names the first message once, excludes attachment data, and keeps manual titles on subsequent writes', async () => {
    const provider = scriptedProvider([title, message, message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, colleague, service, id, finished } = yield* start
        const storage = yield* Storage
        const bytes = Buffer.from('attachment body')
        const owner = { tenantId: admin.tenantId, ownerUserId: admin.userId }
        const ticket = yield* storage.prepareUpload({
          ...owner,
          filename: 'private.txt',
          declaredMime: 'text/plain',
          size: BigInt(bytes.length),
        })
        backend.put('attachments/' + admin.tenantId + '/' + ticket.attachmentId, bytes)
        yield* storage.completeUpload({ ...owner, reservationId: ticket.reservationId })
        const receipt = yield* service.send(admin, id, {
          ...first(),
          attachmentId: ticket.attachmentId,
        })
        const view = yield* finished
        expect(view.conversation).toMatchObject({ title: '会议安排检查', titleSource: 'model' })
        const naming = provider.requests[0]!.body
        expect(naming['messages']).toEqual([
          expect.objectContaining({ role: 'system' }),
          expect.objectContaining({
            role: 'user',
            content: JSON.stringify({ message: first().text }),
          }),
        ])
        expect(JSON.stringify(naming)).not.toContain('private.txt')
        expect(JSON.stringify(naming)).not.toContain('attachment body')
        expect(JSON.stringify(provider.requests[1]?.body)).toContain('attachment body')
        expect(
          rows(
            yield* runSql(
              sql`select id from llm_calls where tenant_id=${admin.tenantId} and run_ref=${'assistant:' + id + ':' + receipt.id}`,
            ),
          ),
        ).toHaveLength(2)
        const input = { revision: view.conversation.revision, title: '   My rule  ' }
        expect(yield* Effect.flip(service.rename(colleague, id, input))).toMatchObject({
          reason: 'missing',
        })
        for (const invalid of [' ', 'x'.repeat(101)])
          expect(
            yield* Effect.flip(service.rename(admin, id, { ...input, title: invalid })),
          ).toMatchObject({ reason: 'invalid' })
        const changed = yield* service.rename(admin, id, input)
        expect(changed).toMatchObject({
          title: 'My rule',
          titleSource: 'user',
          revision: input.revision + 1,
        })
        expect(yield* Effect.flip(service.rename(admin, id, input))).toMatchObject({
          reason: 'conflict',
        })
        yield* service.send(admin, id, { ...first(), revision: changed.revision })
        expect((yield* finished).conversation).toMatchObject({
          title: 'My rule',
          titleSource: 'user',
        })
        expect(provider.requests).toHaveLength(3)
        const next = yield* service.create(admin)
        const page = yield* service.list(admin, { limit: '1' })
        expect(page.items[0]?.id).toBe(next.id)
        const rest = yield* service.list(admin, { limit: '1', cursor: page.nextCursor! })
        expect(rest.items[0]).toMatchObject({ id, title: 'My rule', titleSource: 'user' })
        expect(Date.parse(rest.items[0]!.lastActiveAt)).toBeLessThanOrEqual(
          Date.parse(page.items[0]!.lastActiveAt),
        )
        expect(rest.nextCursor).toBeNull()
      }),
    )
  })
  it('keeps a rename made while either model call is in flight', async () => {
    const gates = [Deferred.makeUnsafe<void>(), Deferred.makeUnsafe<void>()]
    const provider = scriptedProvider([title, message], { hold: (i) => Deferred.await(gates[i]!) })
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, read, finished } = yield* start
        yield* service.send(admin, id, first())
        for (const n of [1, 2]) {
          yield* provider.whenReceived(n)
          const { conversation } = yield* read
          if (n === 2) expect(conversation.title).toBe('Own 1')
          yield* service.rename(admin, id, { revision: conversation.revision, title: 'Own ' + n })
          yield* Deferred.succeed(gates[n - 1]!, undefined)
        }
        const result = yield* finished
        expect(result.turn?.status).toBe('completed')
        expect(result.conversation).toMatchObject({ titleSource: 'user', title: 'Own 2' })
      }),
    )
  })
  it('falls back to a short title without aborting the first turn when naming fails', async () => {
    const provider = scriptedProvider([{ status: 429 }, message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, finished } = yield* start
        yield* service.send(admin, id, { ...first(), text: '校'.repeat(20) })
        const result = yield* finished
        expect(result.turn?.status).toBe('completed')
        expect(result.conversation).toMatchObject({
          titleSource: 'fallback',
          title: '校'.repeat(16),
        })
      }),
    )
  })
  it('names on the second message what the first could not be named by, and not again', async () => {
    const provider = scriptedProvider([{ status: 429 }, message, { status: 429 }, message, message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, finished } = yield* start
        for (const text of ['Count example', 'List my rules', 'Thanks']) {
          const { conversation } = yield* service.get(admin, id)
          yield* service.send(admin, id, { ...first(), revision: conversation.revision, text })
          yield* finished
        }
        const asked = provider.requests.map(({ body }) => body['messages'] as { content: string }[])
        expect(asked).toHaveLength(5)
        expect(asked[2]!.at(-1)!.content).toBe(
          JSON.stringify({ message: 'Count example\nList my rules' }),
        )
      }),
    )
  })
  it('takes no title from an answer to the message, and keeps what every naming call said', async () => {
    const answer = '会议？什么会议？我没有看到任何会议，请把它发给我'
    const provider = scriptedProvider([{ content: answer, usage }, message, title, message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, finished } = yield* start
        yield* service.send(admin, id, first())
        const unnamed = yield* finished
        expect(unnamed.conversation).toMatchObject({ titleSource: 'fallback', title: first().text })
        yield* service.send(admin, id, { ...first(), revision: unnamed.conversation.revision })
        const named = yield* finished
        expect(named.conversation).toMatchObject({ titleSource: 'model', title: '会议安排检查' })
        const renamed = yield* service.rename(admin, id, {
          revision: named.conversation.revision,
          title: 'My rule',
        })
        expect(renamed.titleSource).toBe('user')
        const kept = rows(
          yield* runSql(
            sql`select n->>'outcome' outcome, n->>'output' output, n->>'model' = c.profile model
                from assistant_conversations a
                cross join jsonb_array_elements(a.work_record->'naming') with ordinality as x(n, i)
                join llm_calls c on c.id = (n->>'callId')::uuid and c.run_ref = ${'assistant:' + id + ':'} || (n->>'turnId')
                where a.id = ${id} order by i`,
          ),
        )
        expect(kept).toEqual([
          { outcome: 'rejected', output: answer, model: true },
          { outcome: 'used', output: title.content, model: true },
        ])
        // kept for whoever asks where a title came from, not for the page
        expect(JSON.stringify(named)).not.toContain(answer)
      }),
    )
  })
  it('settles a timed out naming call and still answers the first message', async () => {
    const provider = scriptedProvider([title, message], {
      hold: (i) => (i === 0 ? Effect.never : undefined),
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, finished } = yield* start
        yield* service.send(admin, id, first())
        yield* provider.whenReceived(2).pipe(Effect.timeout('10 seconds'))
        const view = yield* finished
        expect(view.turn?.status).toBe('completed')
        expect(view.conversation).toMatchObject({ titleSource: 'fallback', title: first().text })
        expect(
          rows(
            yield* runSql(
              sql`select id from llm_calls where tenant_id=${admin.tenantId} and error_code='interrupted'`,
            ),
          ),
        ).toHaveLength(1)
      }),
    )
  })
  it('renders only the current request locale into the shared English instructions', async () => {
    const provider = scriptedProvider([title, message, message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, id, service, finished } = yield* start
        yield* service.send(admin, id, first(), 'zh-CN')
        const previous = yield* finished
        yield* service.send(
          admin,
          id,
          { ...first(), revision: previous.conversation.revision },
          'en-US',
        )
        yield* finished
        for (const [index, name] of ['AI 助手', 'AI assistant'].entries()) {
          const prompt = JSON.stringify(provider.requests[index + 1]?.body['messages'])
          expect(prompt).toContain('You are the Qualy assistant')
          expect(prompt).toContain('assistant = ' + name)
        }
      }),
    )
  })
  it.each([false, true])('summarizes at the limit and resumes, failure %s', async (failed) => {
    const provider = scriptedProvider([
      title,
      ...Array.from({ length: 16 }, (_, i) =>
        calls({ name: 'set_goal', id: String(i), params: { goal: 'verify' } }),
      ),
      failed ? { status: 429 } : message,
      message,
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { service, admin, id, finished } = yield* start
        yield* service.send(admin, id, first())
        const paused = yield* finished
        expect(paused.turn).toMatchObject({ status: 'completed', errorCode: null, stepLimit: true })
        expect(provider.requests[17]?.body['tools'] ?? []).toHaveLength(0)
        expect(JSON.stringify(paused.messages.at(-1)?.parts)).toContain(failed ? '继续' : 'done')
        yield* service.send(admin, id, {
          ...first(),
          text: '继续',
          revision: paused.conversation.revision,
        })
        expect((yield* finished).turn?.status).toBe('completed')
      }),
    )
  })
  it('binds each file to its own source once in first appearance order', async () => {
    const provider = scriptedProvider([title, message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, id, service, finished } = yield* start
        const a = yield* upload(admin, 'one.txt', 'first rule')
        const b = yield* upload(admin, 'two.txt', 'other rule')
        const input = { ...first(), attachmentIds: [b, a, b.toUpperCase(), a, b] }
        expect(Schema.is(Send)(input)).toBe(true)
        yield* service.send(admin, id, input)
        const view = yield* finished
        expect(view.turn?.status).toBe('completed')
        expect(view.work.sources.map((s) => [s.id, s.name])).toEqual([
          [b, 'two.txt'],
          [a, 'one.txt'],
        ])
        expect(view.messages[0]?.artifact).toEqual({
          text: input.text,
          attachments: ['two.txt', 'one.txt'],
        })
        expect(JSON.stringify(provider.requests[0]?.body)).not.toContain('rule')
        const parts = decode(view.messages[0]!.parts).content[0]!
        if (parts.role !== 'user' || parts.content[0]?.type !== 'text')
          throw new Error('missing user text')
        const lines = parts.content[0].text.split('\n')
        expect(JSON.parse(lines[1]!)).toEqual({ sources: view.work.sources })
        expect(lines.slice(2).map((s) => JSON.parse(s))).toEqual([
          { attachmentId: b, text: 'other rule' },
          { attachmentId: a, text: 'first rule' },
        ])
        const sent = JSON.stringify(provider.requests[1]?.body['messages'])
        expect(sent.match(/first rule/g)).toHaveLength(1)
        expect(sent.match(/other rule/g)).toHaveLength(1)
      }),
    )
  })
  it('rejects empty, over-limit, ambiguous and partly invalid uploads before admission', async () => {
    const provider = scriptedProvider([message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, colleague, id, service, read, finished } = yield* start
        const own = yield* upload(admin, 'own.txt', 'owned')
        const other = yield* upload(colleague, 'other.txt', 'private')
        const uncompleted = yield* service.prepareText(admin, { filename: 'waiting.txt', size: 12 })
        const input = { ...first(), text: '' }
        const tooMany = Array.from({ length: 6 }, () => randomUUID())
        for (const attachmentIds of [[], tooMany])
          expect(Schema.is(Send)({ ...input, attachmentIds })).toBe(false)
        for (const fields of [
          { attachmentIds: [] },
          { attachmentIds: tooMany },
          { attachmentId: other, attachmentIds: [own] },
          { attachmentIds: [own, other] },
          { attachmentIds: [own, uncompleted.attachmentId] },
        ]) {
          expect(
            yield* Effect.flip(service.send(admin, id, { ...input, ...fields })),
          ).toMatchObject({ reason: 'attachment' })
        }
        expect(yield* read).toMatchObject({
          conversation: { revision: 0 },
          turn: null,
          messages: [],
          work: { sources: [] },
        })
        expect(provider.requests).toHaveLength(0)
        const ids = [own]
        for (let i = 1; i < 5; i++) ids.push(yield* upload(admin, 'file' + i + '.txt', 'rule ' + i))
        yield* service.send(admin, id, { ...input, attachmentIds: ids })
        expect((yield* finished).work.sources.map((s) => s.id)).toEqual(ids)
      }),
    )
  })
  it('stops an identity number or a key in what is typed, attached or answered, and keeps nothing', async () => {
    const provider = scriptedProvider([title, calls(ask('q')), message])
    // the example printed in GB 11643, and a key that opens nothing
    const number = '11010519491231002X'
    const key = 'sk-' + 'Ab3dEf6h'.repeat(4)
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, read, finished } = yield* start
        const list = yield* upload(admin, 'list.txt', `one\n${number}\n${key}`)
        const named = yield* upload(admin, `${number}.txt`, 'nothing in it')
        const stopped = (input: Parameters<typeof service.send>[2]) =>
          Effect.flip(service.send(admin, id, input))
        expect(yield* stopped({ ...first(), text: `I am ${number}` })).toMatchObject({
          _tag: 'ASSISTANT_SENSITIVE_INPUT',
          found: [{ kind: 'identity', file: null, excerpt: '1101…002X' }],
        })
        expect(yield* stopped({ ...first(), attachmentIds: [list, named] })).toMatchObject({
          found: [
            { kind: 'identity', file: 'list.txt', excerpt: '1101…002X' },
            { kind: 'secret', file: 'list.txt', excerpt: 'sk-Ab3d…' },
            { kind: 'identity', file: `${number}.txt` },
          ],
        })
        expect(yield* read).toMatchObject({ messages: [], turn: null })
        expect(provider.requests).toHaveLength(0)

        yield* service.send(admin, id, first())
        const { conversation, work } = yield* finished
        const answers = (text: string) => ({
          key: randomUUID(),
          revision: conversation.revision,
          answers: [{ callId: work.pending[0]!.callId, text }],
        })
        expect(yield* stopped(answers(`use ${key}`))).toMatchObject({
          found: [{ kind: 'secret', file: null }],
        })
        // the question is still there to be answered
        yield* service.send(admin, id, answers('Two'))
        expect((yield* finished).turn?.status).toBe('completed')
        expect(JSON.stringify(provider.requests)).not.toContain(key)
      }),
    )
  })
  it('accepts a legacy upload and projects legacy message names without rewriting history', async () => {
    const provider = scriptedProvider([message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, id, service, read, finished } = yield* start
        const attachmentId = yield* upload(admin, 'old.txt', 'history')
        const input = { ...first(), text: '', attachmentId }
        expect(Schema.is(Send)(input)).toBe(true)
        yield* service.send(admin, id, input)
        const user = (yield* finished).messages[0]!
        expect(user.artifact).toEqual({ text: '', attachments: ['old.txt'] })
        for (const attachment of ['old.txt', null]) {
          const old = { text: 'original', attachment }
          yield* runSql(
            sql`update assistant_messages set artifact=${JSON.stringify(old)}::jsonb where id=${user.id}`,
          )
          expect((yield* read).messages[0]?.artifact).toEqual({
            text: 'original',
            attachments: attachment ? [attachment] : [],
          })
          expect(
            one<{ artifact: unknown }>(
              yield* runSql(sql`select artifact from assistant_messages where id=${user.id}`),
            ).artifact,
          ).toEqual(old)
        }
      }),
    )
  })
  it('imports only owned text, repairs invalid parameters and retains the actual user decision', async () => {
    const provider = scriptedProvider([
      calls({ name: 'set_goal', id: 'bad', params: { goal: 3 } }),
      calls(
        { name: 'set_goal', id: 'goal', params: { goal: 'verify' } },
        {
          name: 'record_decision',
          id: 'decision',
          params: { statement: 'Award one', evidence: 'Award one' },
        },
      ),
      message,
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, colleague, service, id, finished } = yield* start
        const storage = yield* Storage,
          tenantId = admin.tenantId,
          ownerUserId = admin.userId
        const bytes = Buffer.from('Award one')
        const ticket = yield* storage.prepareUpload({
          tenantId,
          ownerUserId,
          filename: 'rule.txt',
          declaredMime: 'text/plain',
          size: BigInt(bytes.length),
        })
        backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, bytes)
        yield* storage.completeUpload({
          tenantId,
          ownerUserId,
          reservationId: ticket.reservationId,
        })
        const input = { ...first(), text: '', attachmentId: ticket.attachmentId }
        expect(
          yield* Effect.flip(service.send(colleague, (yield* service.create(colleague)).id, input)),
        ).toMatchObject({ reason: 'attachment' })
        yield* service.send(admin, id, input)
        const result = yield* finished
        expect(result.turn?.status).toBe('completed')
        expect(result.work.sources[0]?.name).toBe('rule.txt')
        expect(result.work.goal).toBe('verify')
        expect(result.work.decisions[0]?.evidence).toBe('Award one')
        expect(JSON.stringify(provider.requests[1]?.body)).toContain('invalid-parameters')
        expect(JSON.stringify(provider.requests[1]?.body)).toContain('Expected string')
      }),
    )
  })

  it('resumes the same turn after skipping all questions, without inventing decisions', async () => {
    const provider = scriptedProvider([title, calls(ask('one'), ask('two')), message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, finished, read } = yield* start
        const initial = first()
        const receipt = yield* service.send(admin, id, initial)
        const waiting = yield* finished
        expect(waiting.work.pending.map((q) => q.callId)).toEqual(['one', 'two'])
        const request = {
          revision: waiting.conversation.revision,
          key: randomUUID(),
          text: 'Use the new rules instead',
        }
        const audits = Effect.gen(function* () {
          return rows(
            yield* runSql(
              sql`select details from audit_events where tenant_id=${admin.tenantId} and actor_user_id=${admin.userId} and target_id=${id} and action_code='assistant.operation' and details->>'tool'='ask_user'`,
            ),
          )
        })
        expect(
          yield* Effect.flip(service.send(admin, id, { ...request, text: ' ' })),
        ).toMatchObject({ reason: 'invalid' })
        expect(
          yield* Effect.flip(service.send(admin, id, { ...request, text: '测'.repeat(60000) })),
        ).toMatchObject({ _tag: 'ASSISTANT_CONVERSATION_FULL' })
        expect(yield* read).toEqual(waiting)
        expect(yield* audits).toEqual([])
        expect(provider.requests).toHaveLength(2)
        expect(yield* service.send(admin, id, request)).toEqual(receipt)
        const done = yield* finished
        expect(done.turn).toMatchObject({ id: receipt.id, status: 'completed' })
        expect(done.work.pending).toEqual([])
        expect(done.work.decisions).toEqual([])
        expect(done.messages.map((m) => m.role)).toEqual([
          'user',
          'assistant',
          'tool',
          'user',
          'assistant',
        ])
        expect(done.messages[2]?.artifact).toBeNull()
        const sent = provider.requests[2]!.body['messages'] as Array<{
          role: string
          content: string
          tool_call_id?: string
        }>
        expect(
          sent.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, JSON.parse(m.content)]),
        ).toEqual([
          ['one', { skipped: true }],
          ['two', { skipped: true }],
        ])
        expect(sent.slice(-3).map((m) => m.role)).toEqual(['tool', 'tool', 'user'])
        expect(sent.at(-1)).toMatchObject({ role: 'user', content: request.text })
        expect(yield* service.send(admin, id, request)).toEqual(receipt)
        expect(yield* service.send(admin, id, initial)).toEqual(receipt)
        expect(yield* read).toEqual(done)
        expect(provider.requests).toHaveLength(3)
        expect(yield* audits).toEqual([
          { details: { tool: 'ask_user', result: 'skipped', objectId: null, version: null } },
        ])
      }),
    )
  })
  it('admits only one concurrent skip for a waiting revision, including file-only messages', async () => {
    const provider = scriptedProvider([title, calls(ask('question')), message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, service, id, finished } = yield* start
        const receipt = yield* service.send(admin, id, first())
        const { conversation } = yield* finished
        const attachmentIds = [yield* upload(admin, 'replacement.txt', 'Replacement material')]
        const attempts = yield* Effect.all(
          [0, 1].map(() =>
            Effect.result(
              service.send(admin, id, {
                revision: conversation.revision,
                key: randomUUID(),
                text: '',
                attachmentIds,
              }),
            ),
          ),
          { concurrency: 2 },
        )
        expect(attempts.flatMap((r) => (r._tag === 'Failure' ? [r.failure] : []))).toMatchObject([
          { reason: 'conflict' },
        ])
        expect(attempts.flatMap((r) => (r._tag === 'Success' ? [r.success] : []))).toEqual([
          receipt,
        ])
        const result = yield* finished
        expect(result.turn).toMatchObject({ status: 'completed', id: receipt.id })
        expect(result.work.pending).toEqual([])
        expect(result.work.decisions).toEqual([])
        expect(result.work.sources.map((s) => s.id)).toEqual(attachmentIds)
        expect(result.messages.filter((m) => m.role === 'tool')).toHaveLength(1)
        expect(result.messages.at(-2)?.artifact).toEqual({
          text: '',
          attachments: ['replacement.txt'],
        })
        expect(provider.requests).toHaveLength(3)
      }),
    )
  })
  it('resumes two identically titled questions after a switch cycle, preserves call IDs and answers once', async () => {
    const provider = scriptedProvider([title, calls(ask('one'), ask('two')), message])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, reader, colleague, service, id, read, finished, disable, enable } =
          yield* start
        expect(yield* Effect.flip(service.get(reader, id))).toMatchObject({ _tag: 'ACCESS_DENIED' })
        expect(yield* Effect.flip(service.get(colleague, id))).toMatchObject({ reason: 'missing' })
        const input = first()
        const turn = yield* service.send(admin, id, input)
        expect(yield* service.send(admin, id, input)).toEqual(turn)
        const pending = yield* finished
        expect(pending.turn).toMatchObject({ status: 'waiting' })
        expect(pending.work.pending).toHaveLength(2)
        yield* disable
        expect(yield* Effect.flip(read)).toMatchObject({ reason: 'unavailable' })
        yield* enable
        expect((yield* read).work.pending).toEqual(pending.work.pending)
        const request = {
          revision: pending.conversation.revision,
          key: randomUUID(),
          answers: [
            { callId: 'two', option: 1, text: 'confirm' },
            { callId: 'one', option: 0 },
          ],
        }
        expect(
          yield* Effect.flip(service.send(admin, id, { ...request, answers: [] })),
        ).toMatchObject({ reason: 'invalid' })
        yield* service.send(admin, id, request)
        const result = yield* finished
        expect(result.turn).toMatchObject({ status: 'completed' })
        expect(result.work.decisions).toHaveLength(2)
        expect(result.work.pending).toEqual([])
        expect(provider.requests[2]?.body['messages']).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              role: 'tool',
              tool_call_id: 'two',
              content: expect.stringContaining('Two'),
            }),
            expect.objectContaining({
              role: 'tool',
              tool_call_id: 'one',
              content: expect.stringContaining('One'),
            }),
          ]),
        )
        const chat = yield* Chat.fromPrompt(
          Prompt.fromMessages(result.messages.flatMap((m) => decode(m.parts).content)),
        )
        const exported = yield* chat.exportJson
        expect(yield* (yield* Chat.fromJson(exported)).exportJson).toBe(exported)
      }),
    )
  })
  it('rejects excess context before admission, replays decisions, and isolates soft deletion from retention', async () => {
    const provider = scriptedProvider([
      title,
      calls({ name: 'suggest', id: 'q1', params: {} }),
      message,
      message,
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { service, admin, id, read, finished } = yield* start
        expect(
          yield* Effect.flip(service.send(admin, id, { ...first(), text: '测'.repeat(60000) })),
        ).toMatchObject({ _tag: 'ASSISTANT_CONVERSATION_FULL' })
        expect(provider.requests).toHaveLength(0)
        yield* service.send(admin, id, first())
        const gate = (yield* finished).work.pendingCapability!
        yield* service.resolveCapability(admin, id, {
          messageId: gate.messageId,
          decision: 'allow',
        })
        const r = yield* finished
        expect(r.turn?.status).toBe('review')
        expect(r.work.progress[0]?.status).toBe('pending')
        const report = { messageId: r.work.progress[0]!.messageId, status: 'declined' as const }
        yield* service.report(admin, id, report)
        yield* service.report(admin, id, report)
        expect((yield* read).turn?.status).toBe('completed')
        expect(provider.requests).toHaveLength(2)
        expect(
          yield* Effect.flip(service.report(admin, id, { ...report, status: 'applied' })),
        ).toMatchObject({ reason: 'conflict' })
        yield* service.send(admin, id, {
          ...first(),
          revision: (yield* read).conversation.revision,
        })
        yield* finished
        expect(provider.requests).toHaveLength(3)
        expect(JSON.stringify(provider.requests[2]?.body)).toContain('declined')
        const carried = yield* service.create(admin, id)
        expect((yield* service.get(admin, carried.id)).work.objects).toHaveLength(1)
        yield* service.cancel(admin, id)
        expect(yield* Effect.flip(read)).toMatchObject({ reason: 'missing' })
        yield* purge
        expect(rows(yield* runSql(sql`select id from assistant_messages`)).length).toBeGreaterThan(
          0,
        )
        yield* runSql(
          sql`update assistant_conversations set last_active_at=now()-interval '4 years' where id=${id}`,
        )
        yield* purge
        expect(rows(yield* runSql(sql`select id from assistant_messages`))).toHaveLength(0)
        expect((yield* service.list(admin, {})).items).toHaveLength(1)
      }),
    )
  })
  it('drops in-flight work across disable and re-enable and interrupts orphan turns', async () => {
    const gate = Deferred.makeUnsafe<void>()
    const provider = scriptedProvider([title, message], {
      hold: (index) => (index === 1 ? Deferred.await(gate) : undefined),
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { service, admin, id, read, disable, enable } = yield* start
        yield* service.send(admin, id, first())
        yield* provider.whenReceived(2)
        yield* disable
        yield* enable
        yield* Deferred.succeed(gate, undefined)
        yield* Effect.sleep(80)
        const result = yield* read
        expect(result.turn?.status).toBe('interrupted')
        expect(result.messages).toHaveLength(1)
        yield* runSql(sql`update assistant_turns set status='running'`)
        yield* interrupt()
        expect((yield* read).turn?.status).toBe('interrupted')
      }),
    )
  })
})

describe.runIf(postgresAvailable)('capability decisions', () => {
  const lookup = (id: string) => ({ name: 'lookup', id, params: {} })
  const pending = Effect.gen(function* () {
    executed.length = 0
    const session = yield* start
    yield* session.service.send(session.admin, session.id, first())
    const view = yield* session.finished
    expect(view.turn?.status).toBe('permission')
    const { messageId } = view.work.pendingCapability!
    expect((yield* session.read).work.pendingCapability?.messageId).toBe(messageId)
    expect(executed).toEqual([])
    const decide = (decision: 'allow' | 'decline') =>
      session.service.resolveCapability(session.admin, session.id, { messageId, decision })
    return { ...session, decide }
  })
  it('persists a whole batch, grants once under racing clicks and masks history until re-allowed', async () => {
    const provider = scriptedProvider([
      title,
      calls(lookup('one'), lookup('two')),
      message,
      calls(lookup('three')),
      message,
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, id, service, decide, finished } = yield* pending
        yield* Effect.all([decide('allow'), decide('allow')], { concurrency: 2 })
        const firstDone = yield* finished
        expect(firstDone.turn?.status).toBe('completed')
        yield* decide('allow')
        expect(executed).toEqual(['one', 'two'])
        expect(JSON.stringify(provider.requests.at(-1)?.body)).toContain('hidden-lookup-value')
        expect(firstDone.messages.some((m) => JSON.stringify(m.artifact).includes('allow'))).toBe(
          true,
        )
        yield* service.revokeCapability(admin, testCapability.code)
        yield* service.send(admin, id, { ...first(), revision: firstDone.conversation.revision })
        const gate = (yield* finished).work.pendingCapability!
        expect(JSON.stringify(provider.requests.at(-1)?.body)).not.toContain('hidden-lookup-value')
        expect(JSON.stringify(provider.requests.at(-1)?.body)).toContain('capability-unavailable')
        yield* service.resolveCapability(admin, id, {
          messageId: gate.messageId,
          decision: 'allow',
        })
        expect((yield* finished).turn?.status).toBe('completed')
        expect(executed).toEqual(['one', 'two', 'three'])
        expect(
          JSON.stringify(provider.requests.at(-1)?.body).match(/hidden-lookup-value/g),
        ).toHaveLength(3)
      }),
    )
  })
  it('does not use the overall notice to disclose pre-upgrade tool results', async () => {
    const provider = scriptedProvider([
      title,
      calls(lookup('old')),
      message,
      calls(lookup('new')),
      message,
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, id, service, decide, finished } = yield* pending
        yield* decide('allow')
        const done = yield* finished
        yield* runSql(sql`delete from llm_user_notices where feature=${testCapability.code}`)
        yield* runSql(sql`delete from assistant_messages where artifact ? 'gate'`)
        yield* service.send(admin, id, { ...first(), revision: done.conversation.revision })
        const gate = (yield* finished).work.pendingCapability!
        expect(JSON.stringify(provider.requests.at(-1)?.body)).not.toContain('hidden-lookup-value')
        yield* service.resolveCapability(admin, id, {
          messageId: gate.messageId,
          decision: 'allow',
        })
        yield* finished
        expect(
          JSON.stringify(provider.requests.at(-1)?.body).match(/hidden-lookup-value/g),
        ).toHaveLength(2)
      }),
    )
  })
  it('declines once per turn, returns a stable result and asks again after a new message', async () => {
    const provider = scriptedProvider([
      title,
      calls(lookup('one')),
      calls(lookup('retry')),
      message,
      calls(lookup('later')),
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { admin, id, service, decide, finished } = yield* pending
        yield* decide('decline')
        const done = yield* finished
        expect(done.turn?.status).toBe('completed')
        expect(executed).toEqual([])
        const body = JSON.stringify(provider.requests.at(-1)?.body)
        expect(body.match(/user-declined-capability/g)?.length).toBeGreaterThanOrEqual(2)
        expect(body).not.toContain('Lookup-specific instructions')
        expect((yield* service.listCapabilities(admin, 'en-US')).allowed).toHaveLength(0)
        yield* service.send(admin, id, { ...first(), revision: done.conversation.revision })
        expect((yield* finished).work.pendingCapability?.code).toBe(testCapability.code)
      }),
    )
  })
  it.each(['close', 'permissions', 'conditions'])(
    'invalidates a pending gate on %s',
    async (reason) => {
      const provider = scriptedProvider([title, calls(lookup('one'))])
      await run(
        provider,
        Effect.gen(function* () {
          const { admin, service, decide, read } = yield* pending
          const f = yield* LlmFeatures
          const input = { capabilities: [testCapability.code] }
          if (reason === 'close') {
            yield* f.admin.change(admin, { ...input, kind: 'close' }, 'zh-CN')
            expect((yield* service.listCapabilities(admin, 'zh-CN')).visible).toBe(false)
            yield* f.admin.change(admin, { ...input, kind: 'open' }, 'zh-CN')
          } else if (reason === 'permissions') {
            yield* runSql(
              sql`delete from role_permissions where permission_id in (select id from permissions where code='llm.tenant.manage')`,
            )
          } else
            yield* runSql(
              sql`update llm_features set conditions='[]' where feature=${testCapability.code}`,
            )
          expect(yield* Effect.flip(decide('allow'))).toMatchObject({
            reason: reason === 'close' ? 'conflict' : 'unavailable',
          })
          expect((yield* read).work.pendingCapability).toBeNull()
          expect(executed).toEqual([])
        }),
      )
    },
  )
})

it.runIf(postgresAvailable)(
  'never replays closed tool data or revives reviews after granting again',
  async () => {
    const provider = scriptedProvider([
      title,
      calls({ name: 'lookup', id: 'old', params: {} }),
      calls({ name: 'suggest', id: 'review', params: {} }),
      message,
    ])
    await run(
      provider,
      Effect.gen(function* () {
        const { service, admin, id, read, finished } = yield* start
        const f = yield* LlmFeatures
        yield* f.permit(admin, feature, testCapability.code)
        yield* service.send(admin, id, first())
        const pending = yield* finished
        expect(pending.turn?.status).toBe('review')
        const messageId = pending.work.progress.at(-1)!.messageId
        const input = { capabilities: [testCapability.code] }
        yield* f.admin.change(admin, { ...input, kind: 'close' }, 'zh-CN')
        expect((yield* read).turn?.status).toBe('interrupted')
        expect(
          yield* Effect.flip(
            service.send(admin, id, { ...first(), revision: pending.conversation.revision }),
          ),
        ).toMatchObject({ reason: 'unavailable' })
        const other = { kind: 'open' as const, capabilities: ['test.second'] }
        const { digest } = yield* f.admin.preview(admin, other, 'en-US')
        yield* f.admin.change(admin, { ...other, digest }, 'en-US')
        yield* service.send(admin, id, { ...first(), revision: pending.conversation.revision })
        expect((yield* finished).turn?.status).toBe('completed')
        const sent = JSON.stringify(provider.requests.at(-1)?.body)
        expect(sent).toContain('capability-unavailable')
        expect(sent).not.toContain('hidden-lookup-value')
        expect(sent).not.toContain('Lookup-specific instructions')
        expect(sent).not.toContain('Example')
        yield* f.admin.change(admin, { ...input, kind: 'open' }, 'zh-CN')
        expect(
          yield* Effect.flip(service.report(admin, id, { messageId, status: 'declined' })),
        ).toMatchObject({ reason: 'conflict' })
        // nobody said the draft had moved: it lapsed with the ability
        expect((yield* read).work.progress.at(-1)?.status).toBe('expired')
      }),
    )
  },
)
