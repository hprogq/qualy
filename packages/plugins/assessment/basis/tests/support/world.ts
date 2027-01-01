// An institution with a round in it, and the people who run it, judge it and
// are in it: everything as the product puts it together.

import { inspect } from 'node:util'
import { Cause, Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { assessmentActions } from '@qualy/plugin-assessment/actions'
import { entities as assessmentEntities } from '@qualy/plugin-assessment/db'
import { permissions as assessmentPermissions } from '@qualy/plugin-assessment/permissions'
import {
  type BasisChange,
  fixedScoring,
  QuestionPartWriters,
} from '@qualy/plugin-assessment/plugin'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import { itemCandidatesLayer } from '@qualy/plugin-assessment/server/item-candidates'
import { readersLayer } from '@qualy/plugin-assessment/server/readers'
import { Assessment, assessmentTestLayer, schedulePhase } from '@qualy/plugin-assessment/testkit'
import { evidenceDriver } from '@qualy/plugin-assessment-evidence/driver'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { documentsInProcess } from '@qualy/plugin-documents/testkit'
import { llmActions } from '@qualy/plugin-llm/actions'
import { entities as llmEntities } from '@qualy/plugin-llm/db'
import { permissions as llmPermissions } from '@qualy/plugin-llm/permissions'
import { type AiFeature, FeatureCatalog } from '@qualy/plugin-llm/plugin'
import { profileByCode } from '@qualy/plugin-llm/profiles'
import { LlmConfig, LlmFeatures } from '@qualy/plugin-llm/server'
import {
  featureLayer,
  type ProviderReply,
  type RecordedRequest,
  scriptedProvider,
  serviceLayer as gatewayLayer,
  testAccess,
  testSettings,
} from '@qualy/plugin-llm/testkit'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { entities as secretEntities, secretsLayer } from '@qualy/plugin-secrets/testkit'
import { Storage } from '@qualy/plugin-storage/server'
import { entities as storageEntities } from '@qualy/plugin-storage/db'
import { memoryBackend } from '@qualy/plugin-storage/testkit'
import { entities as taskEntities } from '@qualy/plugin-tasks/db'
import { type TaskHandler, Tasks } from '@qualy/plugin-tasks/server'
import { tasksLayer } from '@qualy/plugin-tasks/testkit'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import type { Principal } from '@qualy/rbac-contract'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { booted } from '@qualy/rbac-contract/testkit'
import { literal } from '@qualy/text'
import { keepingBooks, LIBRARY } from '../../src/ability.ts'
import { basisActions } from '../../src/actions.ts'
import { DRAW } from '../../src/charters/drawing.ts'
import { READ, readHandler } from '../../src/charters/reading.ts'
import type { Written } from '../../src/charters/proposing.ts'
import { Charters, chartersLayer } from '../../src/charters/service.ts'
import { Dictionaries, dictionariesLayer } from '../../src/dictionaries/service.ts'
import { Regulations } from '../../src/plugin.ts'
import { regulationsLayer } from '../../src/reading/regulations.ts'
import { BasisReading, basisReadingLayer } from '../../src/reading/service.ts'
import { entities } from '../../src/db/entities.ts'
import { tidyHandler } from '../../src/charters/tidying.ts'
import { keeper } from '../../src/keeper.ts'
import { MANAGE, permissions } from '../../src/permissions.ts'
import { reviewPointsLayer } from '../../src/points/service.ts'
import { keptBasis } from '../../src/question/held.ts'
import { takeBasis } from '../../src/question/taking.ts'
import { type KeptBasis, PART, type SentBasis } from '../../src/question/words.ts'
import { PLACE, placeHandler } from '../../src/search/indexing.ts'

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...storageEntities,
  ...assessmentEntities,
  ...llmEntities,
  ...taskEntities,
  ...secretEntities,
  ...entities,
] as const

/** the service an ability belongs to: nothing here ever asks it anything */
const service: AiFeature = {
  kind: 'service',
  code: 'test.chat',
  permission: 'llm.tenant.manage',
  name: literal('test'),
  purpose: { id: 'test.assist', label: literal('Help') },
  data: [{ id: 'test.sources', label: literal('Sources'), class: 'synthetic' }],
  retention: [{ id: 'test.history', duration: 'P3Y', label: literal('three years') }],
}
const declared = (keepingBooks as unknown as { readonly value: AiFeature }).value

/** what was said to have changed, by tenant */
export const changes: BasisChange[] = []

const servicesFor = (url: string) =>
  booted(
    rbacLayer.pipe(
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'rbac', actions: accessActions },
                { owner: 'assessment', actions: assessmentActions },
                { owner: 'assessment-basis', actions: basisActions },
                { owner: 'llm', actions: llmActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'assessment', permissions: assessmentPermissions },
        { owner: 'assessment-basis', permissions },
        { owner: 'llm', permissions: llmPermissions },
      ]),
    },
  )

/** what a made-up model answers: by which question it is, and which model is asked */
export interface Script {
  readonly read?: (request: RecordedRequest) => string | null
  readonly locate?: (request: RecordedRequest) => string | null
  readonly name?: (request: RecordedRequest) => unknown
  readonly topics?: (request: RecordedRequest) => unknown
  readonly tidy?: (request: RecordedRequest) => unknown
  readonly join?: (request: RecordedRequest) => unknown
  readonly related?: (request: RecordedRequest) => unknown
  readonly draft?: (request: RecordedRequest) => unknown
  /** where a text stands among others: three numbers are enough to tell them apart */
  readonly place?: (text: string) => readonly number[]
  readonly order?: (query: string, documents: readonly string[]) => readonly number[]
}

export const wordsOf = ({ body }: RecordedRequest): string => {
  const [message] = (body['messages'] ?? [{ content: '' }]) as readonly { content: unknown }[]
  const { content } = message!
  return typeof content === 'string'
    ? content
    : (content as readonly { readonly text?: string }[])
        .flatMap(({ text }) => text ?? [])
        .join('\n')
}

export const kindOf = (request: RecordedRequest): keyof Script => {
  if (request.url.endsWith('/embeddings')) return 'place'
  if (request.url.endsWith('/reranks')) return 'order'
  const words = wordsOf(request)
  if (words.startsWith('抄录这张图片')) {
    return String(request.body['model']).includes('ocr') ? 'locate' : 'read'
  }
  if (words.startsWith('下面是一份文件开头')) return 'name'
  if (words.startsWith('下面是一份文件中的若干条')) return 'topics'
  if (words.startsWith('下面是一份文件中没有分点的内容')) return 'tidy'
  if (words.startsWith('下面是从一份较长的内容中分段整理出的要点')) return 'join'
  if (words.includes('请选出判断这个')) return 'related'
  if (words.includes('起草审核要点')) return 'draft'
  throw new Error(`nobody asks: ${words.slice(0, 60)}`)
}

/** what one says who has nothing to say of the matter */
const SILENT: { readonly [kind in keyof Script]?: unknown } = {
  name: { title: '', titled: false },
  topics: { topics: [] },
}

const usage = { prompt: 1000, completion: 100 }
const refused: ProviderReply = { status: 400, error: { code: 'x', message: 'x' } }

export const model = (script: Script = {}) => {
  const provider = scriptedProvider((request) => {
    const kind = kindOf(request)
    if (kind === 'place') {
      const texts = request.body['input'] as readonly string[]
      if (script.place === undefined) return refused
      const data = texts.map((text, index) => ({
        index,
        embedding: [...script.place!(text), ...Array<number>(1021).fill(0)],
      }))
      return {
        body: { object: 'list', model: 'x', data, usage: { prompt_tokens: 7, total_tokens: 7 } },
      }
    }
    if (kind === 'order') {
      if (script.order === undefined) return refused
      const { query, documents } = request.body as { query: string; documents: string[] }
      const results = script
        .order(query, documents)
        .map((index, n) => ({ index, relevance_score: 1 - n / 100 }))
      return { body: { results, usage: { total_tokens: 30 } } }
    }
    const answered = script[kind] === undefined ? SILENT[kind] : script[kind](request)
    if (answered === undefined || answered === null) return refused
    return { content: typeof answered === 'string' ? answered : JSON.stringify(answered), usage }
  })
  return { ...provider, asked: () => provider.requests.map(kindOf) }
}

const files = memoryBackend()

export const stackFor = (url: string, provider = model()) => {
  const gateway = Layer.merge(gatewayLayer, featureLayer).pipe(
    Layer.provide(provider.layer),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(FeatureCatalog, [service, declared]),
        Layer.succeed(
          LlmConfig,
          testSettings({
            madeUp: true,
            concurrency: 8,
            backgroundConcurrency: 8,
            providers: new Map([
              ['bailian', testAccess],
              ['tokenhub', testAccess],
            ]),
            featureProfiles: new Map([
              [LIBRARY, profileByCode('tokenhub/hy4-flash')!],
              [`${LIBRARY}:read`, profileByCode('bailian/qwen3.8-flash')!],
              [`${LIBRARY}:locate`, profileByCode('bailian/qwen3.5-ocr')!],
            ]),
            spareProfiles: new Map([[`${LIBRARY}:read`, profileByCode('tokenhub/hy4-flash')!]]),
          }),
        ),
      ),
    ),
  )
  // what is sent with a question is taken by the services of this plugin, which
  // stand on that of the questions
  const taking = Layer.effect(
    QuestionPartWriters,
    Effect.map(takeBasis, (writer) => QuestionPartWriters.of_(new Map([[PART, writer]]))),
  )
  return taking.pipe(
    Layer.provideMerge(Layer.mergeAll(reviewPointsLayer, basisReadingLayer, regulationsLayer)),
    Layer.provideMerge(chartersLayer),
    Layer.provideMerge(dictionariesLayer),
    Layer.provideMerge(Layer.mergeAll(configurationAccessLayer, itemCandidatesLayer, readersLayer)),
    Layer.provideMerge(
      assessmentTestLayer({
        itemTypes: [evidenceDriver],
        basis: [keeper],
        parts: [keptBasis],
        basisFollowers: [(change) => Effect.sync(() => void changes.push(change))],
        files,
      }),
    ),
    Layer.provideMerge(Layer.mergeAll(gateway, tasksLayer, documentsInProcess, secretsLayer)),
    Layer.provideMerge(servicesFor(url)),
  )
}

export const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, any>,
  provider = model(),
): Promise<Exit.Exit<A, unknown>> =>
  Effect.runPromiseExit(
    Effect.scoped(effect).pipe(Effect.provide(stackFor(url, provider))) as Effect.Effect<
      A,
      unknown
    >,
  )

export const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 12 })}`)
}

/** what an effect failed with, by its tag; null where it did not */
/** which state of an edition somebody has seen, handed back with what they do to it */
export const standOf = ({ id, revision }: { readonly id: string; readonly revision: number }) => ({
  editionId: id,
  revision,
})

export const refusalOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(effect), (exit): string | null => {
    if (Exit.isSuccess(exit)) return null
    const error = Cause.squash(exit.cause) as { readonly _tag?: string } | null
    return error?._tag ?? inspect(error)
  })

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
const FILING = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
  'assessment.review.process',
]

export const world = (slug: string) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const added = (statement: ReturnType<typeof sql>) =>
      Effect.map(runSql(statement), (result) => one<{ id: string }>(result).id)
    const t = yield* added(
      sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
    )
    const kind = (name: string) =>
      added(sql`insert into org_types (tenant_id, name) values (${t}, ${name}) returning id`)
    const [company, crew] = [yield* kind('公司'), yield* kind('班组')]
    const base = slug.replaceAll('-', '_')
    const unit = (name: string, path: string, type: string, parent: string | null, depth: number) =>
      added(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${type}, ${parent}, ${name}, ${sql.raw(`'${base}${path}'`)}, ${depth})
        returning id`)
    const root = yield* unit('示例公司', '', company, null, 0)
    const north = yield* unit('北区', '.north', company, root, 1)
    const south = yield* unit('南区', '.south', company, root, 1)
    const team = yield* unit('装配二班', '.north.b2', crew, north, 2)
    const staff = yield* added(sql`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${t}, 'staff', '员工', 'unrestricted') returning id`)
    const person = (name: string, at: string = team) =>
      added(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${t}, ${name}, ${staff}, ${at}) returning id`)
    const users = {
      admin: yield* person('管理员'),
      reviewer: yield* person('秦川'),
      luo: yield* person('罗禾'),
      stranger: yield* person('温渐', south),
    }
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    const admin = principal(users.admin)
    const adminRole = yield* added(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin') returning id`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${users.admin}, ${adminRole})`)
    /** a role with these permissions, held at a unit */
    const holds = (userId: string, code: string, at: string, coverage = 'subtree') =>
      Effect.gen(function* () {
        const role = yield* added(sql`
          insert into roles (tenant_id, code, name, kind, status, anchor_mode)
          values (${t}, ${`r${crypto.randomUUID().slice(0, 8)}`}, ${code}, 'org', 'active', 'allow-list')
          returning id`)
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${t}, ${role}, p.id from permissions p where p.code = ${code}`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${t}, ${userId}, ${role}, ${at}, ${coverage})`)
        return role
      })
    const review = yield* holds(users.reviewer, 'assessment.review.process', team, 'self')

    const batch = yield* assessment.createBatch(
      t,
      {
        name: '年度评定',
        materialRange: { start: '2025-01-01', end: '2026-01-01' },
        import: { orgNodeIds: [north], userTypeIds: [staff] },
      },
      admin,
    )
    yield* assessment.replacePlan(
      t,
      batch.id,
      {
        specs: [
          { phaseKey: 'before', displayName: '准备', permissionProfile: [] },
          { phaseKey: 'filing', displayName: '申报', permissionProfile: FILING },
        ],
      },
      admin,
    )
    const { groups } = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [{ name: '培训', parentGroupId: null, cap: '100.00', floor: null }],
        expectedVersion: 1,
      },
      admin,
    )
    const step = (id: string) => ({
      stages: [
        {
          id,
          selector: { kind: 'roleAt', nodeTypeId: crew, roleIds: [review] },
          quorum: { type: 'any' },
        },
      ],
    })
    const question = (title: string) =>
      Effect.gen(function* () {
        const { id } = yield* assessment.createItem(
          t,
          batch.id,
          {
            itemType: 'evidence',
            title,
            scoreGroupId: groups[0]!.id,
            maxEntries: null,
            config: {
              entryChannels: ['participant'],
              displayConfig: { basis: '按培训证明上的学时认定。' },
              formConfig: {
                fields: [{ key: 'name', type: 'text', label: '培训名称', required: true }],
              },
              scoringConfig: fixedScoring('1.00'),
              reviewPolicy: { normal: step('first'), escalation: step('second') },
            },
          },
          admin,
        )
        yield* assessment.setItemStatus(t, id, { status: 'active' }, admin)
        return id
      })
    const items = { training: yield* question('参加培训'), contest: yield* question('技能比武') }

    /** the round taking claims, and one of them handed in */
    const filed = Effect.gen(function* () {
      const plan = yield* assessment.getPlan(t, batch.id, admin)
      for (const { id } of plan) {
        yield* schedulePhase(t, batch.id, id, Date.now() + 3_600_000, admin)
        yield* assessment.advancePhase(
          t,
          batch.id,
          { to: id, force: true, reason: 'the suite goes on' },
          admin,
        )
      }
      const { rows } = yield* runSql<{ id: string }>(sql`
        select id from batch_participants where batch_id = ${batch.id} and user_id = ${users.luo}`)
      const as = principal(users.luo)
      const entry = yield* assessment.createEntry(
        t,
        { itemId: items.training, participantId: rows[0]!.id, payload: { name: '叉车操作' } },
        as,
      )
      const sent = yield* assessment.setEntryStatus(t, entry.id, 'in_review', as)
      return sent.currentReviewInstanceId!
    })

    const charters = yield* Charters
    const dictionaries = yield* Dictionaries
    const features = yield* LlmFeatures
    const tasks = yield* Tasks
    /** the ability opened for the institution, as its administrator does it */
    const open = Effect.gen(function* () {
      const input = {
        kind: 'enable',
        capabilities: [LIBRARY],
        details: { legalName: '示例公司', department: '信息部', contact: 'a@example.test' },
      }
      const { digest } = yield* features.admin.preview(admin, input as never, 'zh-CN')
      yield* features.admin.change(admin, { ...input, digest } as never, 'zh-CN')
    })
    /** one try at what waits, as the runner makes it */
    const work = <R>(handler: TaskHandler<R>, subject: string, attempt = 1) =>
      Effect.gen(function* () {
        yield* tasks.withdraw(handler.kind, [subject])
        yield* handler.run({
          id: '00000000-0000-7000-8000-000000000000',
          tenantId: t,
          kind: handler.kind,
          subject,
          attempt,
          last: attempt >= 4,
          held: Effect.succeed(true),
        })
      })
    const put = (as: Principal, orgNodeId: string, bytes: Uint8Array, fileName: string) =>
      Effect.gen(function* () {
        const ticket = yield* charters.prepareUpload(as, {
          orgNodeId,
          fileName,
          declaredMime: 'application/octet-stream',
          size: BigInt(bytes.byteLength),
        })
        files.put(`attachments/${t}/${ticket.attachmentId}`, bytes)
        return ticket.reservationId
      })
    /** a file brought in for a unit and read */
    const bring = (
      orgNodeId: string,
      bytes: Uint8Array,
      fileName = '办法.pdf',
      as: Principal = admin,
    ) =>
      Effect.gen(function* () {
        const reservationId = yield* put(as, orgNodeId, bytes, fileName)
        const arrived = yield* charters.arrive(as, { reservationId, orgNodeId })
        yield* work(readHandler, arrived.editionId)
        return arrived
      })
    /** a file with a list in it, opened: which tables it has */
    const listed = (bytes: Uint8Array, fileName: string, as = admin) =>
      Effect.gen(function* () {
        const ticket = yield* dictionaries.prepareUpload(as, {
          fileName,
          declaredMime: 'application/octet-stream',
          size: BigInt(bytes.byteLength),
        })
        files.put(`attachments/${t}/${ticket.attachmentId}`, bytes)
        return yield* dictionaries.open(as, ticket.reservationId)
      })
    /** the same as a dictionary of a unit, with every table somebody would choose of it */
    const listedAs = (orgNodeId: string, bytes: Uint8Array, fileName: string, as = admin) =>
      Effect.gen(function* () {
        const { importId, tables, together } = yield* listed(bytes, fileName, as)
        const chosen = tables.flatMap((table, at) => (table.chosen ? [at] : []))
        const { dictionaryIds } = yield* dictionaries.make(as, {
          orgNodeId,
          together: together || chosen.length === 1,
          files: [{ importId, tables: chosen }],
        })
        return dictionaryIds[0]!
      })
    /** a dictionary as whoever writes in it has it on their page: all of it */
    const sheetOf = (dictionaryId: string, as = admin, edition?: string) =>
      Effect.gen(function* () {
        const first = yield* dictionaries.sheet(as, dictionaryId, { edition, from: 0 })
        const rows = [...first.rows]
        while (rows.length < first.total) {
          rows.push(
            ...(yield* dictionaries.sheet(as, dictionaryId, { edition, from: rows.length })).rows,
          )
        }
        return { ...first, rows }
      })
    /** published as it was saved last */
    const issue = (dictionaryId: string, label = '首次发布', as = admin) =>
      Effect.gen(function* () {
        const { draft, current } = yield* dictionaries.detail(as, dictionaryId)
        const { id, revision } = (draft ?? current)!
        return yield* dictionaries.publish(as, dictionaryId, { label, editionId: id, revision })
      })
    /** the bytes kept for a file, whoever wrote them */
    const bytesOf = (attachmentId: string) =>
      files.revisionsOf(`attachments/${t}/${attachmentId}`).at(-1)?.bytes ?? null
    const draftOf = (charterId: string, as: Principal = admin) =>
      Effect.gen(function* () {
        const { draft } = yield* charters.detail(as, charterId)
        return yield* charters.content(as, charterId, draft!.id)
      })
    /** the edition in force saved as it is, which begins the next one */
    const begin = (charterId: string, as: Principal = admin) =>
      Effect.gen(function* () {
        const { current } = yield* charters.detail(admin, charterId)
        const { edition, clauses } = yield* charters.content(admin, charterId, current!.id)
        return yield* charters.save(as, charterId, standOf(edition), {
          clauses: clauses.map(({ id }) => ({ id })),
          dropped: edition.dropped,
        })
      })
    /** published as it is, with nothing left to look at */
    const publish = (charterId: string, label = '首次发布') =>
      Effect.gen(function* () {
        const { edition } = yield* draftOf(charterId)
        yield* charters.publish(admin, charterId, standOf(edition), label)
        return edition.id
      })

    /** a question saved as going by all this, the rest of it as it was */
    const goesBy = (itemId: string, sent: Partial<SentBasis>) =>
      Effect.gen(function* () {
        const { currentRevision } = yield* assessment.getItem(t, itemId, admin)
        const { entryChannels, formConfig, scoringConfig, reviewPolicy, displayConfig } =
          currentRevision!
        const parts = {
          [PART]: { clauses: [], open: [], dictionaries: [], points: [], ...sent },
        }
        return yield* assessment.updateItem(
          t,
          itemId,
          {
            config: {
              entryChannels,
              formConfig,
              scoringConfig,
              reviewPolicy,
              displayConfig,
              parts,
            },
          },
          admin,
        )
      })
    /** a dictionary in the edition in force, as a question is saved as being looked up in it */
    const inForce = (id: string) =>
      Effect.map(dictionaries.detail(admin, id), ({ current }) => ({ id, editionId: current!.id }))
    /** another question made from one of them */
    const copied = (itemId: string, title: string) =>
      Effect.gen(function* () {
        const { batchId, itemType, scoreGroupId, maxEntries, currentRevision } =
          yield* assessment.getItem(t, itemId, admin)
        const { entryChannels, formConfig, scoringConfig, reviewPolicy } = currentRevision!
        const config = { entryChannels, formConfig, scoringConfig, reviewPolicy }
        return yield* assessment.createItem(
          t,
          batchId,
          { itemType, title, scoreGroupId, maxEntries, like: itemId, config },
          admin,
        )
      })
    /** a question as it stands on the page it is set up on, with what is changed there and not saved */
    const written = (itemId: string, otherwise: Partial<Written> = {}) =>
      Effect.map(assessment.getItem(t, itemId, admin), (item): Written => {
        const { formConfig, scoringConfig, reviewPolicy, displayConfig, entryChannels } =
          item.currentRevision!
        return {
          itemId,
          itemType: item.itemType,
          title: item.title,
          scoreGroupId: item.scoreGroupId,
          config: { entryChannels, formConfig, scoringConfig, reviewPolicy, displayConfig },
          ...otherwise,
        }
      })
    /** what each version of a question says it went by, the newest first, and who saved it */
    const versionsOf = (itemId: string) =>
      Effect.map(assessment.listItemRevisions(t, itemId, { limit: 50 }, admin), (all) =>
        all.map(({ revisionNo, authorName, parts }) => ({
          revisionNo,
          authorName,
          basis: (parts[PART] ?? null) as KeptBasis | null,
        })),
      )

    return {
      t,
      users,
      principal,
      admin,
      written,
      goesBy,
      inForce,
      copied,
      versionsOf,
      bytesOf,
      begin,
      charters,
      dictionaries,
      /** as those read it who do not run the round */
      reading: yield* BasisReading,
      /** and as somebody asks their way through them */
      regulations: yield* Regulations,
      open,
      work,
      /** the store, and the objects in it */
      storage: yield* Storage,
      files,
      read: (editionId: string) => work(readHandler, editionId),
      put,
      bring,
      listed,
      listedAs,
      sheetOf,
      issue,
      draftOf,
      publish,
      place: (editionId: string) => work(placeHandler, editionId),
      tidy: (editionId: string, attempt?: number) => work(tidyHandler, editionId, attempt),
      /** everything a question is judged by, as whoever judges reads it */
      texts: (itemId: string) => keeper.of(t, batch.id, itemId),
      waiting: (kind: typeof READ | typeof PLACE | typeof DRAW, subject: string) =>
        Effect.map(tasks.standing(kind, [subject]), (standing) => standing.has(subject)),
      manages: (userId: string, unit: string, coverage?: string) =>
        holds(userId, MANAGE, unit, coverage),
      assessment,
      batchId: batch.id,
      items,
      units: { root, north, south, team },
      holds,
      filed,
      changed: () => changes.filter(({ tenantId }) => tenantId === t),
    }
  })
