// A round some people file into with files that say things, a model that is
// made up, and everything between the two as the product has it.

import { inspect } from 'node:util'
import { Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import * as mupdf from 'mupdf'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { entities as agreementEntities } from '@qualy/plugin-agreements/db'
import type { Agreement } from '@qualy/plugin-agreements/plugin'
import { OwnAgreements } from '@qualy/plugin-agreements/server'
import { ownAgreements } from '@qualy/plugin-agreements/testkit'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { assessmentActions } from '@qualy/plugin-assessment/actions'
import { entities as assessmentEntities } from '@qualy/plugin-assessment/db'
import { permissions as assessmentPermissions } from '@qualy/plugin-assessment/permissions'
import { AssessmentClaims, type BasisText, fixedScoring } from '@qualy/plugin-assessment/plugin'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import {
  Assessment,
  assessmentTestLayer,
  roundHistoryLayer,
  schedulePhase,
} from '@qualy/plugin-assessment/testkit'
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
import { LlmConfig, LlmFeatures, type LlmSettings } from '@qualy/plugin-llm/server'
import { profileByCode } from '@qualy/plugin-llm/profiles'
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
import { entities as storageEntities } from '@qualy/plugin-storage/db'
import { Storage } from '@qualy/plugin-storage/server'
import { memoryBackend } from '@qualy/plugin-storage/testkit'
import { entities as taskEntities } from '@qualy/plugin-tasks/db'
import { type Task, Tasks } from '@qualy/plugin-tasks/server'
import { tasksLayer } from '@qualy/plugin-tasks/testkit'
import { entrancesLayer } from '@qualy/plugin-ui-registry/entrance'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import type { Principal } from '@qualy/rbac-contract'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { booted } from '@qualy/rbac-contract/testkit'
import { literal } from '@qualy/text'
import { CHECK, checking } from '../../src/ability.ts'
import { checkActions } from '../../src/actions.ts'
import { agreement } from '../../src/agreement.ts'
import { entities } from '../../src/db/entities.ts'
import { adviser } from '../../src/server/adviser.ts'
import { CheckDecisions, decisionsLayer } from '../../src/server/deciding.ts'
import { followed } from '../../src/server/following.ts'
import { LOOK, lookHandler } from '../../src/server/looking.ts'
import { REFRESH, refreshHandler } from '../../src/server/refreshing.ts'

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...storageEntities,
  ...assessmentEntities,
  ...llmEntities,
  ...taskEntities,
  ...agreementEntities,
  ...entities,
] as const

/** the service an ability belongs to: nothing here ever asks it anything */
export const service: AiFeature = {
  kind: 'service',
  code: 'test.chat',
  permission: 'llm.tenant.manage',
  name: literal('test'),
  purpose: { id: 'test.assist', label: literal('Help') },
  data: [{ id: 'test.sources', label: literal('Sources'), class: 'synthetic' }],
  retention: [{ id: 'test.history', duration: 'P3Y', label: literal('three years') }],
}
const declared = (checking as unknown as { readonly value: AiFeature }).value
const asked = (agreement as unknown as { readonly value: Agreement<any> }).value

/** what a question is judged by besides its own rule, as a suite wants it: by tenant */
export const judgedBy = new Map<string, readonly BasisText[]>()
/** and what its lists have for some words */
export const listed = new Map<string, (words: readonly string[]) => readonly BasisText[]>()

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
                { owner: 'assessment-check', actions: checkActions },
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
        { owner: 'llm', permissions: llmPermissions },
      ]),
    },
  )

/** a model that answers each question by which one it is */
export interface Script {
  readonly read?: (request: RecordedRequest) => unknown
  readonly copy?: (request: RecordedRequest) => string
  readonly again?: (request: RecordedRequest) => string
  readonly values?: (request: RecordedRequest) => unknown
  readonly conditions?: (request: RecordedRequest) => unknown
  readonly answers?: (request: RecordedRequest) => unknown
  readonly repeats?: (request: RecordedRequest) => unknown
}

export type Kind = keyof Script
/** the words of a question, without the pictures that went with it */
export const wordsOf = ({ body }: RecordedRequest): string => {
  const [message] = body['messages'] as readonly { readonly content: unknown }[]
  const { content } = message!
  return typeof content === 'string'
    ? content
    : (content as readonly { readonly type: string; readonly text?: string }[])
        .flatMap(({ text }) => (text === undefined ? [] : [text]))
        .join('\n')
}
export const picturesIn = ({ body }: RecordedRequest): number =>
  (JSON.stringify(body['messages']).match(/"image_url":\{/g) ?? []).length

export const kindOf = (request: RecordedRequest): Kind => {
  const words = wordsOf(request)
  if (words.startsWith('请把这份材料')) return 'read'
  if (words.startsWith('抄录这张图片')) return 'copy'
  if (words.startsWith('抄录这张局部')) return 'again'
  if (words.includes('请找出材料支持的取值')) return 'values'
  if (words.includes('请核对材料是否符合')) return 'conditions'
  if (words.includes('请逐条说明材料能不能回答')) return 'answers'
  if (words.includes('说的是不是同一件事')) return 'repeats'
  throw new Error(`nobody asks: ${words.slice(0, 60)}`)
}

const usage = { prompt: 1000, completion: 100 }
/** an answer as it stands: a reply of its own where a suite wants a failure */
export const failing = (reply: ProviderReply) => ({ [REPLY]: reply })
const REPLY = Symbol('reply')

/** nobody here can say where texts stand by what they mean: whoever wants to know goes on without */
const refused: ProviderReply = { status: 400, error: { code: 'x', message: 'x' } }
const isPlacing = ({ url }: RecordedRequest) => url.endsWith('/embeddings')

export const model = (script: Script) => {
  const provider = scriptedProvider((request) => {
    if (isPlacing(request)) return refused
    const kind = kindOf(request)
    const said = script[kind]?.(request)
    if (said === undefined) throw new Error(`the script has no answer to ${kind}`)
    if (typeof said === 'object' && said !== null && REPLY in said) {
      return (said as { [REPLY]: ProviderReply })[REPLY]
    }
    return { content: typeof said === 'string' ? said : JSON.stringify(said), usage }
  })
  return {
    ...provider,
    asked: () => provider.requests.filter((request) => !isPlacing(request)).map(kindOf),
    questions: (kind: Kind) =>
      provider.requests.filter((request) => !isPlacing(request) && kindOf(request) === kind),
    placed: () => provider.requests.filter(isPlacing).length,
  }
}

const files = memoryBackend()

const HY4 = profileByCode('tokenhub/hy4-flash')!
const OCR = profileByCode('bailian/qwen3.5-ocr')!

export const stackFor = (
  url: string,
  provider: ReturnType<typeof model>,
  models: Partial<LlmSettings> = {},
) => {
  const gateway = Layer.merge(gatewayLayer, featureLayer).pipe(
    Layer.provide(provider.layer),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(FeatureCatalog, [service, declared]),
        Layer.succeed(
          LlmConfig,
          testSettings({
            // people here are made up
            madeUp: true,
            concurrency: 8,
            backgroundConcurrency: 8,
            providers: new Map([
              ['bailian', testAccess],
              ['tokenhub', testAccess],
            ]),
            featureProfiles: new Map([
              [CHECK, HY4],
              [`${CHECK}:locate`, OCR],
            ]),
            spareProfiles: new Map([[CHECK, profileByCode('bailian/qwen3.8-flash')!]]),
            ...models,
          }),
        ),
      ),
    ),
  )
  return Layer.merge(
    decisionsLayer,
    ownAgreements([{ pluginId: '@qualy/plugin-assessment-check', value: asked }]),
  ).pipe(
    Layer.provideMerge(Layer.mergeAll(configurationAccessLayer, roundHistoryLayer, entrancesLayer)),
    Layer.provideMerge(
      assessmentTestLayer({
        itemTypes: [evidenceDriver],
        followers: [followed],
        basis: [{ of: (tenantId) => Effect.succeed(judgedBy.get(tenantId) ?? []) }],
        basisFinders: [
          {
            near: (tenantId, _batchId, _itemId, words) =>
              Effect.succeed(listed.get(tenantId)?.(words) ?? []),
          },
        ],
        advisers: [adviser],
        files,
      }),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        gateway,
        tasksLayer,
        documentsInProcess,
        // the institution calls it by a word of its own
        Layer.succeed(
          TenantSettings,
          TenantSettings.of({
            resolveTerm: (_tenantId, _term, locale) =>
              Effect.succeed(locale === 'zh-CN' ? '工号' : 'staff number'),
          }),
        ),
      ),
    ),
    Layer.provideMerge(servicesFor(url)),
  )
}

/** offers to look, as the plugin does once it runs */
export const offered = Effect.flatMap(Tasks, (tasks) => tasks.handle(lookHandler))

export const run = <A, E>(
  url: string,
  provider: ReturnType<typeof model>,
  effect: Effect.Effect<A, E, any>,
  models?: Partial<LlmSettings>,
): Promise<Exit.Exit<A, unknown>> =>
  Effect.runPromiseExit(
    Effect.scoped(effect).pipe(Effect.provide(stackFor(url, provider, models))) as Effect.Effect<
      A,
      unknown
    >,
  )

export const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 12 })}`)
}

// ---------------------------------------------------------------------------
// files
// ---------------------------------------------------------------------------

/** a picture of nothing: what is on it only the made-up model can say */
export const photo = (width = 800, height = 600, shade = 230): Uint8Array => {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false)
  pixmap.clear(shade)
  return new Uint8Array(pixmap.asPNG())
}

/** a pdf that brings its words, in letters every reader has */
export const paper = (...pages: readonly (readonly string[])[]): Uint8Array => {
  const document = new mupdf.PDFDocument()
  const font = document.addSimpleFont(new mupdf.Font('Helvetica'))
  for (const lines of pages) {
    const drawn = lines
      .map((line, n) => `BT /F 14 Tf 60 ${740 - 30 * n} Td (${line}) Tj ET`)
      .join('\n')
    document.insertPage(-1, document.addPage([0, 0, 600, 800], 0, { Font: { F: font } }, drawn))
  }
  return document.saveToBuffer('compress').asUint8Array().slice()
}

// ---------------------------------------------------------------------------
// the round
// ---------------------------------------------------------------------------

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
const FILING = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
  'assessment.entry.withdraw',
  'assessment.review.process',
  'assessment.entry.appeal',
]

export const LOCALE = 'zh-CN'

/** a round nobody files into yet: `begin` opens it */
export const world = (
  slug: string,
  options: { readonly opened?: boolean; readonly repeats?: boolean } = {},
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const decisions = yield* CheckDecisions
    const agreements = yield* OwnAgreements
    const features = yield* LlmFeatures
    const storage = yield* Storage
    const added = (statement: ReturnType<typeof sql>) =>
      Effect.map(runSql(statement), (result) => one<{ id: string }>(result).id)
    const t = yield* added(
      sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
    )
    const kind = (name: string) =>
      added(sql`insert into org_types (tenant_id, name) values (${t}, ${name}) returning id`)
    const company = yield* kind('公司')
    const crew = yield* kind('班组')
    const base = slug.replaceAll('-', '_')
    const root = yield* added(sql`
      insert into org_nodes (tenant_id, org_type_id, name, path, depth)
      values (${t}, ${company}, '示例公司', ${sql.raw(`'${base}'`)}, 0) returning id`)
    const team = yield* added(sql`
      insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
      values (${t}, ${crew}, ${root}, '装配二班', ${sql.raw(`'${base}.b2'`)}, 1) returning id`)
    const staff = yield* added(sql`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${t}, 'staff', '员工', 'unrestricted') returning id`)
    const person = (name: string, number: string | null) =>
      added(sql`
        insert into users (tenant_id, display_name, business_no, user_type_id, primary_org_node_id)
        values (${t}, ${name}, ${number}, ${staff}, ${team}) returning id`)
    const users = {
      admin: yield* person('管理员', null),
      reviewer: yield* person('秦川', 'H00001'),
      luo: yield* person('罗禾', 'H02317'),
      wen: yield* person('温渐', 'H02318'),
    }
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    const admin = principal(users.admin)
    const adminRole = yield* added(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin') returning id`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${users.admin}, ${adminRole})`)
    const review = yield* added(sql`
      insert into roles (tenant_id, code, name, kind, status, anchor_mode)
      values (${t}, 'reviewer', '审核', 'org', 'active', 'allow-list') returning id`)
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${t}, ${review}, p.id from permissions p where p.code = 'assessment.review.process'`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${t}, ${users.reviewer}, ${review}, ${team}, 'self')`)

    // opened for the institution, as its administrator does it
    const enable = (what: 'enable' | 'open' | 'reconfirm' | 'close' | 'disable') =>
      Effect.gen(function* () {
        const input = {
          kind: what,
          capabilities: what === 'disable' ? undefined : [CHECK],
          ...(what === 'enable'
            ? {
                details: { legalName: '示例公司', department: '信息部', contact: 'a@example.test' },
              }
            : {}),
        }
        const { digest } = yield* features.admin.preview(admin, input, LOCALE)
        yield* features.admin.change(admin, { ...input, digest }, LOCALE)
      })
    yield* enable('enable')

    /** a round everybody is in, with the one question they file into; `begin` opens it */
    const roundOf = Effect.fnUntraced(function* (name: string) {
      const batch = yield* assessment.createBatch(
        t,
        {
          name,
          materialRange: { start: '2025-01-01', end: '2026-01-01' },
          import: { orgNodeIds: [root], userTypeIds: [staff] },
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
      const steps = (id: string) => ({
        stages: [
          {
            id,
            selector: { kind: 'roleAt', nodeTypeId: crew, roleIds: [review] },
            quorum: { type: 'any' },
          },
        ],
      })
      const item = yield* assessment.createItem(
        t,
        batch.id,
        {
          itemType: 'evidence',
          title: '参加培训',
          scoreGroupId: groups[0]!.id,
          maxEntries: null,
          config: {
            entryChannels: ['participant'],
            displayConfig: { basis: '按培训证明上的学时认定。' },
            formConfig: {
              fields: [
                { key: 'name', type: 'text', label: '培训名称', required: true },
                { key: 'date', type: 'date', label: '完成日期', inMaterialRange: true },
                { key: 'hours', type: 'decimal', label: '学时', maxScale: 1 },
                { key: 'files', type: 'attachment', label: '证明', maxCount: 5 },
              ],
            },
            scoringConfig: fixedScoring('1.00'),
            reviewPolicy: { normal: steps('first'), escalation: steps('second') },
          },
        },
        admin,
      )
      yield* assessment.setItemStatus(t, item.id, { status: 'active' }, admin)
      const [before, filing] = (yield* assessment.getPlan(t, batch.id, admin)).map(
        ({ id }) => id,
      ) as [string, string]
      const HOUR = 3_600_000
      yield* schedulePhase(t, batch.id, before, Date.now() + HOUR, admin)
      yield* assessment.advancePhase(
        t,
        batch.id,
        { to: before, force: true, reason: 'the suite begins' },
        admin,
      )
      const begin = Effect.gen(function* () {
        yield* schedulePhase(t, batch.id, filing, Date.now() + HOUR, admin)
        yield* assessment.advancePhase(
          t,
          batch.id,
          { to: filing, force: true, reason: 'claims are taken' },
          admin,
        )
      })

      const { rows } = yield* runSql<{ id: string; user_id: string }>(
        sql`select id, user_id from batch_participants where batch_id = ${batch.id}`,
      )
      const participant = (userId: string) => rows.find((row) => row.user_id === userId)!.id
      return { batchId: batch.id, itemId: item.id, begin, participant }
    })
    const { batchId, itemId, begin, participant } = yield* roundOf('年度评定')

    /** what somebody is asked of it, as they have it before them; null for nothing */
    const asks = (userId: string, locale: 'zh-CN' | 'en-US' = LOCALE) =>
      Effect.map(agreements.of(principal(userId), locale), ([one]) => one ?? null)
    const agree = (userId: string) =>
      Effect.gen(function* () {
        const digest = (yield* asks(userId))?.told?.digest
        return yield* agreements.answer(
          principal(userId),
          CHECK,
          { answer: 'agreed', digest },
          LOCALE,
        )
      })
    /** saying no to what has come to it since they agreed, and to nothing else */
    const keep = (userId: string) =>
      Effect.gen(function* () {
        const digest = (yield* asks(userId))?.told?.digest
        return yield* agreements.answer(
          principal(userId),
          CHECK,
          { answer: 'kept', digest },
          LOCALE,
        )
      })
    /** saying no to it, or taking a yes back */
    const decline = (userId: string) =>
      agreements.answer(principal(userId), CHECK, { answer: 'declined' }, LOCALE)
    const upload = (userId: string, bytes: Uint8Array, mime = 'image/png') =>
      Effect.gen(function* () {
        const ticket = yield* storage.prepareUpload({
          tenantId: t,
          ownerUserId: userId,
          filename: 'proof',
          declaredMime: mime,
          size: BigInt(bytes.byteLength),
        })
        files.put(`attachments/${t}/${ticket.attachmentId}`, bytes)
        const { id } = yield* storage.completeUpload({
          tenantId: t,
          ownerUserId: userId,
          reservationId: ticket.reservationId,
        })
        return id
      })
    /** a claim handed in: which entry it is, and which round looks at it */
    const file = (
      userId: string,
      proofs: readonly string[],
      filed: Readonly<Record<string, unknown>> = {},
      into: Pick<Effect.Success<ReturnType<typeof roundOf>>, 'itemId' | 'participant'> = {
        itemId,
        participant,
      },
    ) =>
      Effect.gen(function* () {
        const as = principal(userId)
        const entry = yield* assessment.createEntry(
          t,
          {
            itemId: into.itemId,
            participantId: into.participant(userId),
            payload: {
              name: '叉车操作培训',
              date: '2025-03-08',
              hours: '9.5',
              files: [...proofs],
              ...filed,
            },
          },
          as,
        )
        const sent = yield* assessment.setEntryStatus(t, entry.id, 'in_review', as)
        return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
      })

    const waiting = (instanceId: string) =>
      Effect.gen(function* () {
        const tasks = yield* Tasks
        return (yield* tasks.standing(LOOK, [instanceId])).get(instanceId) ?? null
      })
    /** one try at a look, as the runner makes it; what it leaves waiting is taken away */
    const look = (instanceId: string, task: Partial<Task> = {}) =>
      Effect.gen(function* () {
        const tasks = yield* Tasks
        yield* tasks.withdraw(LOOK, [instanceId])
        yield* lookHandler.run({
          id: '00000000-0000-7000-8000-000000000000',
          tenantId: t,
          kind: LOOK,
          subject: instanceId,
          attempt: 1,
          last: false,
          held: Effect.succeed(true),
          ...task,
        })
      })
    /** what a round being turned on, or judged by something else, leaves to be done for it */
    const takenUp = Effect.gen(function* () {
      const tasks = yield* Tasks
      yield* tasks.withdraw(REFRESH, [batchId])
      yield* refreshHandler.run({
        id: '00000000-0000-7000-8000-000000000001',
        tenantId: t,
        kind: REFRESH,
        subject: batchId,
        attempt: 1,
        last: false,
        held: Effect.succeed(true),
      })
    })
    const advice = (
      instanceId: string,
      userId = users.reviewer,
      locale: 'zh-CN' | 'en-US' = LOCALE,
    ) =>
      Effect.map(
        assessment.reviewAdvice(t, instanceId, locale, principal(userId)),
        ([said]) => said ?? null,
      )

    if (options.opened !== false) {
      yield* decisions.decide(
        admin,
        batchId,
        { enabled: true, repeats: options.repeats === true ? { batchIds: [] } : null },
        LOCALE,
      )
      yield* begin
    }
    return {
      t,
      users,
      principal,
      admin,
      assessment,
      decisions,
      claims: yield* AssessmentClaims,
      batchId,
      itemId,
      roundOf,
      begin,
      enable,
      agreements,
      asks,
      agree,
      keep,
      decline,
      upload,
      file,
      waiting,
      look,
      takenUp,
      advice,
    }
  })

export type World = Effect.Success<ReturnType<typeof world>>
