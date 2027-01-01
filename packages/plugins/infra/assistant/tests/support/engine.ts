import { randomUUID } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { expect } from 'vitest'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { entities as auditTables } from '@qualy/plugin-audit/db'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as authTables } from '@qualy/plugin-auth/db'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { createTestContext, databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { llmActions } from '@qualy/plugin-llm/actions'
import { entities as llmTables } from '@qualy/plugin-llm/db'
import { permissions as llmPermissions } from '@qualy/plugin-llm/permissions'
import { FeatureCatalog } from '@qualy/plugin-llm/plugin'
import { LlmConfig, LlmFeatures } from '@qualy/plugin-llm/server'
import {
  featureLayer,
  scriptedProvider,
  serviceLayer,
  type ProviderReply,
  type RecordedRequest,
  type ScriptOptions,
  testSettings,
} from '@qualy/plugin-llm/testkit'
import { entities as orgTables } from '@qualy/plugin-org/db'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { entities as accessTables } from '@qualy/plugin-rbac/db'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { entities as storageTables } from '@qualy/plugin-storage/db'
import { memoryBackend, storageOver } from '@qualy/plugin-storage/testkit'
import { documents } from './documents.ts'
import { help } from '@qualy/plugin-ui-registry/help'
import { layer as manifestLayer } from '@qualy/plugin-ui-registry/server'
import { Ui, uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import type { Principal } from '@qualy/rbac-contract'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { booted } from '@qualy/rbac-contract/testkit'
import { literal } from '@qualy/text'
import {
  APP_SHELL,
  definePage,
  permissionOf,
  reactComponent,
  type PageDeclaration,
} from '@qualy/ui-contract'
import { Decided } from '../../src/actions.ts'
import type { AbilityTools } from '../../src/capability.ts'
import { entities } from '../../src/db/entities.ts'
import { assistantFeature } from '../../src/index.ts'
import type { Send } from '../../src/input.ts'
import { permissions } from '../../src/permissions.ts'
import type { Decision } from '../../src/server/approvals.ts'
import { Conversations } from '../../src/server/conversations.ts'
import type { Entry } from '../../src/view.ts'
import { openedPage } from '../../src/server/where.ts'
import { helpLayer } from './help.ts'
import { kindsLayer, materialsLayer, placesLayer, waits } from './kinds.ts'
import { people, peopleTools } from './people.ts'
import { behaviour, createBookings, roomTools, rooms } from './rooms.ts'
import { abilityIn, conversationsLayer } from '../../src/testkit.ts'

// The whole engine over a real database, with real permissions, terms and
// audit records; only the provider and the business are made up.

export const LOCALE = 'zh-CN'
export const ROOMS = rooms.ability.code
export const PEOPLE = people.ability.code

const rowsOf = <T>(result: unknown) => (result as { rows: T[] }).rows
const one = <T>(result: unknown) => rowsOf<T>(result)[0]!

const component = reactComponent('./none')
const pageOf = (
  id: `${string}/${string}`,
  path: string,
  title: string,
  more: Partial<PageDeclaration> = {},
): PageDeclaration => ({
  page: definePage({ id, path }),
  title: literal(title),
  component,
  layout: APP_SHELL,
  visibility: permissionOf('assistant.use'),
  ...more,
})
/**
 * A list, the page of one booking, one that needs what only the browser
 * knows, one of an office that can open one of its rooms, and a hidden one.
 */
const PAGES = [
  pageOf('rooms/list', '/bookings', 'My bookings', { slots: ['rooms/beside-list'] }),
  pageOf('rooms/booking', '/bookings/:bookingId', 'Booking', {
    object: { type: 'booking', param: 'bookingId' },
  }),
  pageOf('rooms/floor', '/floors/:floor/:side', 'Floor plan', {
    object: { type: 'booking', param: 'booking', in: 'query' },
  }),
  pageOf('rooms/office', '/offices/:officeId/rooms', 'Office rooms', {
    object: { type: 'room', param: 'room', in: 'query' },
    within: { type: 'office', param: 'officeId' },
  }),
  pageOf('people/card', '/people/:personId', 'Colleague', {
    object: { type: 'person', param: 'personId' },
  }),
  pageOf('people/booking', '/people/:personId/bookings/:bookingId', 'Booking of a colleague', {
    object: { type: 'booking', param: 'bookingId' },
    within: { type: 'person', param: 'personId' },
  }),
  pageOf('rooms/admin', '/rooms/admin', 'Room administration', {
    visibility: permissionOf('rooms.administer'),
  }),
]

const backend = memoryBackend()
export const layerOf = (
  url: string,
  provider: ReturnType<typeof scriptedProvider>,
  abilities: readonly AbilityTools[] = [abilityIn(roomTools), abilityIn(peopleTools)],
  /** what the deployment says of the assistant */
  manifest: unknown = {},
) => {
  const storage = storageOver(backend)
  const audit = auditLayer.pipe(
    Layer.provide(
      Layer.succeed(
        AuditActionCatalog,
        compileActionCatalog([
          { owner: 'llm', actions: llmActions },
          { owner: 'rbac', actions: accessActions },
          { owner: 'assistant', actions: [Decided] },
        ]),
      ),
    ),
  )
  const pages = Layer.effectDiscard(
    Effect.gen(function* () {
      const ui = yield* Ui
      yield* ui.registerLayout({ contract: APP_SHELL, component }, 'rooms')
      for (const page of PAGES) yield* ui.addPage(page, 'rooms')
      // what other plugins put on a page says itself what it is for
      for (const [id, visibility, text] of [
        ['people/beside', permissionOf('assistant.use'), help`${literal('同事')} shows who is in.`],
        ['people/hidden', permissionOf('rooms.administer'), help`Nobody here sees this part.`],
      ] as const)
        yield* ui.fillSlot(
          { key: 'rooms/beside-list', id, component, visibility, help: text },
          'people',
        )
    }),
  )
  const base = booted(
    rbacLayer.pipe(
      Layer.provideMerge(audit),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, {
            entities: [
              ...orgTables,
              ...authTables,
              ...accessTables,
              ...auditTables,
              ...storageTables,
              ...llmTables,
              ...entities,
            ],
          }),
          Layer.mergeAll(manifestLayer, pages).pipe(Layer.provideMerge(uiLayer)),
        ),
      ),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'llm', permissions: llmPermissions },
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
          ...abilities.map(({ ability }) => ability.declaration),
        ]),
        Layer.succeed(LlmConfig, testSettings({ concurrency: 3 })),
      ),
    ),
  )
  return conversationsLayer(abilities, manifest).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        gateway,
        storage,
        documents,
        kindsLayer,
        placesLayer,
        materialsLayer,
        helpLayer,
      ),
    ),
    Layer.provideMerge(base),
  )
}
export type Services = Layer.Success<ReturnType<typeof layerOf>>

const initially = { ...behaviour }
/** one engine, or several after one another, on a database of their own */
export const onDatabase = async (work: (url: string) => Promise<void>) => {
  const context = await createTestContext('assistant')
  Object.assign(behaviour, initially)
  waits.late = false
  try {
    await work(context.url)
  } finally {
    await context.dispose()
  }
}
export const run = async <E>(
  provider: ReturnType<typeof scriptedProvider>,
  work: Effect.Effect<void, E, Services>,
  manifest?: unknown,
) => {
  await onDatabase((url) =>
    Effect.runPromise(work.pipe(Effect.provide(layerOf(url, provider, undefined, manifest)))),
  )
  expect(provider.requests.flatMap(unanswered)).toEqual([])
}

/** two people with the same rights, and one who may only talk to the assistant */
const seed = Effect.gen(function* () {
  const make = <T extends object = { id: string }>(query: ReturnType<typeof sql>) =>
    runSql(query).pipe(Effect.map((result) => one<T>(result)))
  const { id: tenant } = yield* make(
    sql`insert into tenants (slug, name) values ('rooms', '示例机构') returning id`,
  )
  const { id: kind } = yield* make(
    sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
  )
  const { id: root } = yield* make(sql`
    insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
    values (${tenant}, null, ${kind}, 'Root', 'r'::ltree, 0) returning id`)
  const { id: staff } = yield* make(sql`
    insert into user_types (tenant_id, code, name, placement_mode)
    values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`)
  const permission = (code: string, plugin: string) =>
    make(sql`insert into permissions (code, plugin, name, target_kind)
      values (${code}, ${plugin}, ${code}, 'tenant')
      on conflict (code) do update set code = excluded.code returning id`)
  const manage = yield* permission('llm.tenant.manage', 'llm')
  const use = yield* permission('assistant.use', 'assistant')
  const role = Effect.fn(function* (code: string, held: readonly { id: string }[]) {
    const { id } = yield* make(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode)
      values (${tenant}, ${code}, ${code}, 'tenant', 'active', 'explicit') returning id`)
    for (const one of held)
      yield* runSql(sql`insert into role_permissions (tenant_id, role_id, permission_id)
        values (${tenant}, ${id}, ${one.id})`)
    return id
  })
  const all = yield* role('all', [manage, use])
  const talks = yield* role('talks', [use])
  const person = Effect.fn(function* (name: string, held: string) {
    const { id } = yield* make(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
      values (${tenant}, ${name}, ${staff}, ${root}) returning id`)
    yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${id}, ${held})`)
    return { tenantId: tenant, userId: id, sessionId: id } satisfies Principal
  })
  return {
    admin: yield* person('林管理员', all),
    colleague: yield* person('Other staff', all),
    reader: yield* person('Reader', talks),
  }
})

export interface Booking {
  readonly id: string
  readonly time: string
  readonly revision: number
  readonly guests: readonly string[]
}

const details = { legalName: '示例机构', department: '信息部', contact: 'contact@example.test' }

/** an institution that has turned the assistant on, and a conversation of its administrator */
export const begin = Effect.fn('test.begin')(function* (
  options: {
    /** abilities the administrator has allowed already */
    readonly allowed?: readonly string[]
    /** has a title, so that no model is asked for one */
    readonly named?: boolean
  } = {},
) {
  const { allowed = [ROOMS], named = true } = options
  const people = yield* seed
  yield* createBookings
  const joined = yield* join(people)
  const { admin, change, service, features } = joined
  yield* change({ kind: 'enable', details, capabilities: [ROOMS, PEOPLE] })
  for (const as of [people.admin, people.colleague, people.reader]) {
    const { digest } = yield* features.info(as, assistantFeature.code, LOCALE)
    yield* features.info(as, assistantFeature.code, LOCALE, digest)
  }
  for (const code of allowed) yield* joined.allow(code)
  const { id } = yield* service.create(admin)
  if (named) yield* service.rename(admin, id, { revision: 0, title: '会议安排' })
  return { ...joined, ...joined.within(id), id }
})

/** a file somebody has uploaded and that was opened, by the id it is sent with */
export const attach = Effect.fn('test.attach')(function* (
  as: Principal,
  filename: string,
  body: string | Uint8Array,
) {
  const service = yield* Conversations
  const bytes = Buffer.from(body as string)
  const ticket = yield* service.prepareFile(as, { filename, size: bytes.length, mime: '' })
  backend.put('attachments/' + as.tenantId + '/' + ticket.attachmentId, bytes)
  return (yield* service.completeFile(as, ticket.reservationId)).id
})

/** what a model calls to move a booking it knows at this revision */
export const move = (id: string, time: string, revision = 1, more: object = {}) =>
  call('move_booking', { id, revision, time, note, ...more })

/** a conversation in which a model has just been told about one booking */
export const waiting = Effect.fn('test.waiting')(function* (ready: (id: string) => void) {
  const room = yield* begin()
  const id = yield* room.book('二楼小会议室', '周四')
  ready(id)
  const view = yield* room.say('改到周五', { ability: ROOMS })
  return { ...room, booking: id, view, card: cardsIn(view)[0]!, stored: room.booking(id) }
})

/** what a test does with an engine, for the people that are there already */
export const join = Effect.fn('test.join')(function* (people: Effect.Success<typeof seed>) {
  const { admin } = people
  const features = yield* LlmFeatures
  const service = yield* Conversations
  const withDb = yield* withDatabase
  type Change = Parameters<typeof features.admin.change>[1]
  const change = Effect.fn('test.administrate')(function* (input: Change) {
    const { digest, requiresConfirmation } = yield* features.admin.preview(admin, input, LOCALE)
    yield* features.admin.change(admin, requiresConfirmation ? { ...input, digest } : input, LOCALE)
  })
  const within = (id: string, as = admin) => {
    const read = service.get(as, id, LOCALE)
    const settled = Effect.gen(function* () {
      for (let i = 0; i < 400; i++) {
        const view = yield* read
        if (view.turn?.status !== 'running') return view
        yield* Effect.sleep(5)
      }
      return yield* Effect.die(new Error('the turn did not end'))
    })
    // as the handler takes it in: what the page is about is looked up first
    const post = Effect.fn('test.post')(function* (
      text: string,
      { page, ...more }: Partial<Send> = {},
    ) {
      const { revision } = (yield* read).conversation
      const opened = page && (yield* openedPage({ principal: as, locale: LOCALE }, page))
      const said = { key: randomUUID(), revision, text, ...more, page: opened }
      return yield* service.send(as, id, said, LOCALE)
    })
    return {
      read,
      settled,
      post,
      /** says something and waits for all that comes of it */
      say: (text: string, more: Partial<Send> = {}) =>
        post(text, more).pipe(Effect.andThen(settled)),
      press: (change: number, choice: Decision['choice'], leaveOut?: readonly number[]) =>
        service.decide(as, id, change, { choice, leaveOut }, LOCALE),
      /** the same for one of several things, while the others wait */
      pressOne: (change: number, only: number, choice: 'once' | 'decline' = 'once') =>
        service.decide(as, id, change, { choice, only }, LOCALE),
      check: (change: number) => service.check(as, id, change, LOCALE),
      made: (change: number, line: number, thing: string) =>
        service.made(as, id, change, { line, id: thing }, LOCALE),
      closer: (change: number, line?: number) => service.detail(as, id, change, line),
      permit: (messageId: string, decision: 'allow' | 'decline') =>
        service.permit(as, id, { messageId, decision }, LOCALE),
      /** what was written down about somebody deciding in this conversation */
      audited: runSql(sql`select details from audit_events
        where action_code = ${Decided.code} and target_id = ${id} order by occurred_at, id`).pipe(
        Effect.map((result) =>
          rowsOf<{ details: Record<string, unknown> }>(result).map(({ details }) => details),
        ),
      ),
    }
  }
  return {
    ...people,
    features,
    service,
    change,
    within,
    allow: (code: string, as = admin) =>
      withDb(transaction(features.permit(as, assistantFeature.code, code))),
    /** a booking somebody has */
    book: (room: string, time: string, as = admin) =>
      runSql(sql`insert into test_bookings (tenant_id, owner_id, room, time)
        values (${as.tenantId}, ${as.userId}, ${room}, ${time}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      ),
    booking: (id: string) =>
      runSql(sql`select id, time, revision, guests from test_bookings where id = ${id}`).pipe(
        Effect.map((result) => rowsOf<Booking>(result)[0]),
      ),
    bookings: runSql(
      sql`select id, time, revision, guests from test_bookings order by room, time`,
    ).pipe(Effect.map((result) => rowsOf<Booking>(result))),
    /** saves a booking the way a page does */
    save: (id: string, time: string) =>
      runSql(
        sql`update test_bookings set time = ${time}, revision = revision + 1 where id = ${id}`,
      ),
  }
})

// what a model answers

const usage = { prompt: 300, completion: 60 }
export const writes = (content: string): ProviderReply => ({ content, usage })
let count = 0
export const call = (name: string, params: unknown, id = `call-${++count}`) => ({
  name,
  id,
  params,
})
export const calls = (...all: readonly ReturnType<typeof call>[]): ProviderReply => ({
  content: '',
  calls: all,
  usage,
})
export const note = '按您的要求调整'
type Reply = ProviderReply | ((request: RecordedRequest) => ProviderReply)
/** an answer that is only known when it is asked for */
const later = (make: () => ProviderReply): ProviderReply => {
  let made: ProviderReply | undefined
  const reply = () => (made ??= make())
  return new Proxy({} as ProviderReply, {
    get: (_, key) => Reflect.get(reply(), key),
    has: (_, key) => Reflect.has(reply(), key),
  })
}
export const scripted = (options: ScriptOptions, ...replies: readonly Reply[]) => {
  const provider: ReturnType<typeof scriptedProvider> = scriptedProvider(
    replies.map((reply, index) =>
      typeof reply === 'function' ? later(() => reply(provider.requests[index]!)) : reply,
    ),
    options,
  )
  return provider
}
export const script = (...replies: readonly Reply[]) => scripted({}, ...replies)

/** whether it was asked for the name of a conversation, and not to take part in it */
export const isNaming = (request: RecordedRequest) =>
  sent(request).system.startsWith('You name conversations for a list.')
/**
 * A model that is asked for names as well. A name and an answer are asked for
 * at the same time, so each has a script of its own.
 */
export const naming = (
  names: readonly ProviderReply[],
  replies: readonly ProviderReply[],
  options: ScriptOptions = {},
) => {
  const left = { names: [...names], replies: [...replies] }
  return scripted(
    options,
    ...[...names, ...replies].map(() => (request: RecordedRequest) => {
      const next = (isNaming(request) ? left.names : left.replies).shift()
      if (!next) throw new Error('that script ran out')
      return next
    }),
  )
}
/** the numbers of all changes a request speaks of, as they come up in it */
export const changesIn = (request: RecordedRequest): readonly number[] =>
  [...sent(request).whole.matchAll(/\\"change\\":(\d+)/gu)].map(([, number]) => Number(number))

// what was sent to it

interface ChatMessage {
  readonly role: string
  readonly content?: unknown
  readonly tool_calls?: readonly { id: string; function: { name: string; arguments: string } }[]
}
/** a request in the words of the wire, short enough to compare */
export const sent = ({ body }: RecordedRequest) => {
  const messages = body['messages'] as readonly ChatMessage[]
  const textOf = ({ content }: ChatMessage) =>
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part: { text?: string }) => part.text ?? '').join('\n')
        : ''
  return {
    system: textOf(messages[0]!),
    facts: textOf(messages[1]!),
    /** everything after the facts, one line for one message */
    said: messages.slice(2).map((message) => {
      const asked = message.tool_calls?.map((one) => one.function.name) ?? []
      return [message.role, asked.join(','), textOf(message)].filter(Boolean).join(' ')
    }),
    tools: ((body['tools'] ?? []) as readonly { function: { name: string } }[]).map(
      (tool) => tool.function.name,
    ),
    whole: JSON.stringify(body),
  }
}

/**
 * The calls of a request without their answer right behind them, and answers
 * to nothing. A provider turns down a request that has any.
 */
const unanswered = ({ body }: RecordedRequest): readonly string[] => {
  const wrong: string[] = []
  let open = new Set<string>()
  for (const message of body['messages'] as readonly (ChatMessage & {
    readonly tool_call_id?: string
  })[]) {
    if (message.role === 'tool') {
      if (!open.delete(message.tool_call_id!))
        wrong.push('answers nothing: ' + message.tool_call_id)
      continue
    }
    wrong.push(...[...open].map((id) => 'never answered: ' + id))
    open = new Set(message.tool_calls?.map(({ id }) => id))
  }
  return [...wrong, ...[...open].map((id) => 'never answered: ' + id)]
}

// what is on the screen

/** the cards of a conversation; one about a single thing with what it says of that thing */
export const cardsIn = (view: { readonly entries: readonly Entry[] | null }) =>
  (view.entries ?? []).flatMap((entry) =>
    entry.kind === 'change' ? [{ ...entry.lines[0], ...entry }] : [],
  )
export const kindsIn = (view: { readonly entries: readonly Entry[] | null }) =>
  (view.entries ?? []).map((entry) =>
    entry.kind === 'change'
      ? `change ${entry.status}`
      : entry.kind === 'step'
        ? `step ${entry.state}`
        : entry.kind === 'permission'
          ? `permission ${entry.decision ?? 'asked'}`
          : entry.kind,
  )
