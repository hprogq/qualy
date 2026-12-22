import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Deferred, Duration, Effect, Exit, Fiber } from 'effect'
import { describe, expect, it } from 'vitest'
import type { Principal } from '@qualy/rbac-contract'
import { transaction } from '@qualy/plugin-database/server'
import {
  createTestContext,
  postgresAvailable,
  runSql,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import type { CreateItemInput } from '@qualy/plugin-assessment/plugin'
import { Assessment } from '@qualy/plugin-assessment/testkit'
import { fakeLlm, type FakeAnswer } from '@qualy/plugin-llm/testkit'
import type { GenerateObjectRequest } from '@qualy/plugin-llm/server'
import { finishRun, purgeExpired, retireRuns } from '../src/server/db.ts'
import { ItemProposalService, ItemProposalWorker } from '../src/server/service.ts'
import { ITEM_PROPOSAL } from '../src/purposes.ts'
import { one, reviewPolicy, rows, seed, stackFor } from './support/stack.ts'

// A piece of the rules in, draft questions out, and only a person's adoption
// turns one into a question - through the item editor's own gate, once,
// however often it is asked. Article 4's blood donation (a fixed point) is
// adopted whole; Article 6's student cadres (a table of caps, a judgement,
// posts held together) must not be adoptable at all.

const ARTICLE_4 = '（2）考评学期参加学校组织的献血活动履行公民献血义务的，凭献血证期末加 1 分。'
const ARTICLE_6 = `（二）学生在学期担任以下学生干部工作满一学期，尽职尽责且测评合格的，由辅导员在期末综合素质测评总成绩中给予加分奖励。
| 担任学生干部名称 | 期末奖励最高分 |
| 校级、学院学生组织主席团成员，分团委副书记 | 3.0 |
（五）学生干部身兼多职者，按最高职务计分，不累计计分。学生干部对待工作极不负责、同学反映意见比较强烈的，虽担任学生干部也可不给予学生干部奖励加分。`

const blood = {
  title: '无偿献血',
  description: null,
  channel: 'participant',
  maxEntries: 1,
  fields: [
    {
      key: 'donated-on',
      type: 'date',
      label: '献血日期',
      required: true,
      options: null,
      inMaterialRange: true,
      maxCount: null,
    },
    {
      key: 'certificate-no',
      type: 'text',
      label: '献血证编号',
      required: true,
      options: null,
      inMaterialRange: null,
      maxCount: null,
    },
    {
      key: 'proof',
      type: 'attachment',
      label: '献血证照片',
      required: true,
      options: null,
      inMaterialRange: null,
      maxCount: 2,
    },
  ],
  scoring: { kind: 'fixed', value: '1', intent: null },
  aggregator: 'sum',
  groupHint: '品德行为表现',
  references: [{ clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' }],
  verificationHints: ['核对献血证原件'],
  unresolved: [],
}

const bloodItem = (
  scoreGroupId: string,
  over?: {
    readonly title?: string
    readonly maxEntries?: number | null
    readonly reviewPolicy?: unknown
    readonly value?: string
    readonly aggregator?: 'sum@1' | 'max@1'
  },
): CreateItemInput => ({
  itemType: 'evidence',
  title: over?.title ?? '无偿献血',
  scoreGroupId,
  maxEntries: over?.maxEntries === undefined ? 1 : over.maxEntries,
  config: {
    entryChannels: ['participant'],
    formConfig: {
      fields: [
        {
          key: 'donated-on',
          type: 'date',
          label: '献血日期',
          required: true,
          inMaterialRange: true,
        },
        {
          key: 'certificate-no',
          type: 'text',
          label: '献血证编号',
          required: true,
          maxLength: 200,
        },
        { key: 'proof', type: 'attachment', label: '献血证照片', required: true, maxCount: 2 },
      ],
    },
    scoringConfig: {
      calculator: { ref: 'fixed@1', config: { value: over?.value ?? '1' } },
      aggregator: { ref: over?.aggregator ?? 'sum@1', config: {} },
    },
    reviewPolicy: over?.reviewPolicy ?? reviewPolicy,
  },
})

const altReviewPolicy = {
  normal: {
    stages: [
      {
        id: 's1',
        selector: {
          kind: 'roleAt',
          nodeTypeId: '01920000-0000-7000-8000-0000000000d1',
          roleIds: ['01920000-0000-7000-8000-0000000000d3'],
        },
        quorum: { type: 'any' },
      },
    ],
  },
  escalation: { stages: [] },
}

const cadre = {
  title: '学生干部奖励',
  description: null,
  channel: 'administrative',
  maxEntries: null,
  fields: [],
  scoring: {
    kind: 'formula',
    value: null,
    intent: '按所任最高职务取表中的期末奖励最高分，作为上限由辅导员评定',
  },
  aggregator: 'max',
  groupHint: '文体表现',
  references: [{ clause: '第六条（二）', quote: '期末奖励最高分' }],
  verificationHints: [],
  unresolved: [
    { topic: '兼任', detail: '身兼多职按最高职务计分，不累计', blocking: false },
    { topic: '裁量', detail: '工作极不负责者可不给予加分，须人工判断', blocking: true },
  ],
}

type Request = GenerateObjectRequest<unknown, Record<string, unknown>, unknown>

/** the user-provided rules the request carried, ignoring system instructions */
const textOf = (request: Request) =>
  JSON.stringify(
    Array.isArray(request.prompt)
      ? request.prompt.filter((msg) => (msg as { role?: string }).role === 'user')
      : request.prompt,
  )

const byArticle = (request: Request): FakeAnswer => {
  const said = textOf(request)
  if (said.includes('献血')) return { object: { items: [blood] } }
  if (said.includes('学生干部')) return { object: { items: [cadre] } }
  return { refused: 'unconfigured' }
}

const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

const harness = async (name: string, answer = byArticle) => {
  const db = await createTestContext(name)
  const llm = fakeLlm(answer)
  const layer = stackFor(db.url, llm)
  const run = <A, E>(effect: Effect.Effect<A, E, any>) =>
    Effect.runPromiseExit(Effect.provide(effect, layer) as Effect.Effect<A, unknown>)
  return { db, llm, run }
}

/** starts a run on these rules and lets the worker finish it */
const propose = (
  as: Parameters<ItemProposalService['Service']['start']>[0],
  batchId: string,
  text: string,
) =>
  Effect.gen(function* () {
    const service = yield* ItemProposalService
    const started = yield* service.start(as, batchId, { text })
    yield* (yield* ItemProposalWorker).drain
    return yield* service.run(as, started.id)
  })

/** adds a second tenant administrator so concurrency tests use two distinct principals */
const secondAdmin = (tenantId: string, existingAdminId: string) =>
  Effect.gen(function* () {
    const template = one<{
      user_type_id: string
      primary_org_node_id: string
      role_id: string
    }>(
      yield* runSql(sql`
        select u.user_type_id, u.primary_org_node_id, rg.role_id
        from users u
        join role_grants rg on rg.tenant_id = u.tenant_id and rg.user_id = u.id
        where u.tenant_id = ${tenantId} and u.id = ${existingAdminId}
        limit 1`),
    )
    const userId = one<{ id: string }>(
      yield* runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenantId}, 'Admin B', ${template.user_type_id}, ${template.primary_org_node_id})
        returning id`),
    ).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      values (${tenantId}, ${userId}, ${template.role_id})`)
    return { tenantId, userId, sessionId: 's-b' } satisfies Principal
  })

/** polls pg_stat_activity on the context's separate pool until another backend waits on blockerPid */
const waitForCandidateLockWaiter = async (
  db: TestContext,
  blockerPid: number,
  timeoutMs = 5_000,
): Promise<number> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = await db.query<{ pid: number }>(
      `select pid from pg_stat_activity
       where datname = current_database()
         and wait_event_type = 'Lock'
         and $1 = any(pg_blocking_pids(pid))
         and query ilike '%assist_candidates%'`,
      [blockerPid],
    )
    if (found.rows.length > 0) return Number(found.rows[0]!.pid)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(
    `timed out waiting for a backend to block on assist_candidates held by pid ${blockerPid}`,
  )
}

describe.runIf(postgresAvailable)('proposed questions', () => {
  it('adopts the blood donation draft once, as a draft question, however often it is asked', async () => {
    const { db, llm, run } = await harness('assist-article-4')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-four')
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const key = randomUUID()
            const itemInput = bloodItem(f.moralGroupId)
            const first = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: key,
              item: itemInput,
            })
            const again = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: key,
              item: itemInput,
            })
            const otherKey = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: randomUUID(),
              item: itemInput,
            })
            const bystanderReplay = yield* Effect.flip(
              service.adopt(f.bystander, candidate.id, {
                revision: candidate.revision,
                idempotencyKey: key,
                item: itemInput,
              }),
            )
            const item = yield* (yield* Assessment).getItem(f.t, first.itemId, f.admin)
            const after = yield* service.run(f.admin, detail.run.id)
            const adoptions = rows(
              yield* runSql(
                sql`select item_id from assist_adoptions where candidate_id = ${candidate.id}`,
              ),
            )
            const audit = rows<{ action_code: string }>(
              yield* runSql(
                sql`select action_code from audit_events where tenant_id = ${f.t} and action_code like 'assist.%'`,
              ),
            )
            return {
              f,
              detail,
              candidate,
              first,
              again,
              otherKey,
              bystanderReplay,
              item,
              after,
              adoptions,
              audit,
            }
          }),
        ),
      )
      expect(result.detail.run.status).toBe('succeeded')
      expect(result.detail.run.steps.map((step) => step.code)).toEqual([
        'queued',
        'reading',
        'generating',
        'done',
      ])
      // the group the model named; review route is explicitly chosen in the item editor
      expect(result.candidate).toMatchObject({
        level: 'adoptable',
        author: 'model',
        scoreGroupId: result.f.moralGroupId,
        policyItemId: null,
        blockers: [],
        issues: [],
      })
      expect(result.first.itemRevisionId).not.toBeNull()
      expect(result.again.itemId).toBe(result.first.itemId)
      expect(result.otherKey.itemId).toBe(result.first.itemId)
      expect(result.bystanderReplay).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(result.adoptions).toHaveLength(1)
      expect(result.item).toMatchObject({ title: '无偿献血', status: 'draft', maxEntries: 1 })
      expect(result.item.currentRevision?.scoringConfig).toMatchObject({
        calculator: { ref: 'fixed@1', config: { value: '1' } },
        aggregator: { ref: 'sum@1' },
      })
      expect(result.after.candidates[0]).toMatchObject({
        level: 'adopted',
        adoption: {
          itemId: result.first.itemId,
          itemRevisionId: result.first.itemRevisionId,
          baseRevision: 1,
          revision: 2,
          itemState: 'openable',
        },
      })
      expect(result.audit.map((row) => row.action_code)).toEqual(['assist.item-candidate.adopt'])
      // what the gateway was asked for
      expect(llm.requests[0]).toMatchObject({
        purpose: ITEM_PROPOSAL,
        dataClass: 'tenant_content',
        generation: 1,
        objectName: 'item_proposals',
      })
      expect(llm.requests[0]!.run?.ref).toBe(`assist-run:${result.detail.run.id}`)
    } finally {
      await db.dispose()
    }
  })

  it('will not adopt the student cadre draft: its amount is a cap and it needs a judgement', async () => {
    const { db, run } = await harness('assist-article-6')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-six')
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_6)
            const candidate = detail.candidates[0]!
            const refused = yield* Effect.flip(
              service.adopt(f.admin, candidate.id, {
                revision: candidate.revision,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.sportsGroupId, { title: '学生干部奖励' }),
              }),
            )
            const items = yield* (yield* Assessment).listItems(f.t, f.batchId, f.admin)
            return { candidate, refused, items }
          }),
        ),
      )
      expect(result.candidate.level).toBe('blocked')
      expect(result.candidate.blockers).toEqual(['needs-formula', 'unresolved-blocking'])
      expect(result.candidate.policyQuestions).toEqual([
        {
          id: 'u-1',
          topic: '裁量',
          detail: '工作极不负责者可不给予加分，须人工判断',
          kind: 'unsupported',
          expressible: false,
        },
      ])
      expect(result.candidate.proposal.aggregator).toBe('max')
      expect(result.refused).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['needs-formula', 'unresolved-blocking'],
      })
      // nothing was created around the refusal
      expect(result.items.items.map((item) => item.title)).toEqual(['退役复学'])
    } finally {
      await db.dispose()
    }
  })

  it('keeps every edit as a revision, and adopts only the revision that was read', async () => {
    const { db, run } = await harness('assist-revisions')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-revisions')
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const stale = yield* Effect.flip(
              service.revise(f.admin, candidate.id, {
                expectedRevision: 7,
                proposal: candidate.proposal,
                scoreGroupId: candidate.scoreGroupId,
                policyItemId: candidate.policyItemId,
              }),
            )
            const revised = yield* service.revise(f.admin, candidate.id, {
              expectedRevision: candidate.revision,
              proposal: { ...candidate.proposal, title: '无偿献血（凭献血证）' },
              scoreGroupId: f.sportsGroupId,
              policyItemId: candidate.policyItemId,
            })
            const old = yield* Effect.flip(
              service.adopt(f.admin, candidate.id, {
                revision: candidate.revision,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.sportsGroupId, { title: '无偿献血（凭献血证）' }),
              }),
            )
            const adopted = yield* service.adopt(f.admin, candidate.id, {
              revision: revised.revision,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.sportsGroupId, { title: '无偿献血（凭献血证）' }),
            })
            const item = yield* (yield* Assessment).getItem(f.t, adopted.itemId, f.admin)
            const history = rows<{ revision: number; author: string }>(
              yield* runSql(
                sql`select revision, author from assist_candidate_revisions where candidate_id = ${candidate.id} order by revision`,
              ),
            )
            return { f, stale, revised, old, item, history }
          }),
        ),
      )
      expect(result.stale).toMatchObject({ _tag: 'ASSIST_CANDIDATE_CHANGED', revision: 1 })
      expect(result.revised).toMatchObject({ revision: 2, author: 'person', level: 'adoptable' })
      expect(result.old).toMatchObject({ _tag: 'ASSIST_CANDIDATE_CHANGED', revision: 2 })
      expect(result.item).toMatchObject({
        title: '无偿献血（凭献血证）',
        scoreGroupId: result.f.sportsGroupId,
      })
      expect(result.history).toEqual([
        { revision: 1, author: 'model' },
        { revision: 2, author: 'person' },
        { revision: 3, author: 'person' },
      ])
    } finally {
      await db.dispose()
    }
  })

  it('hides everything once models are turned off, and does not bring it back under the next generation', async () => {
    const { db, llm, run } = await harness('assist-switch')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-switch')
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            llm.set({ state: 'tenant-disabled' })
            const offList = yield* service.overview(f.admin, f.batchId, {})
            const offRun = yield* Effect.flip(service.run(f.admin, detail.run.id))
            const offStart = yield* Effect.flip(
              service.start(f.admin, f.batchId, { text: ARTICLE_4 }),
            )
            const offAdopt = yield* Effect.flip(
              service.adopt(f.admin, candidate.id, {
                revision: candidate.revision,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
              }),
            )
            llm.set({ state: 'ready', generation: 2 })
            const onList = yield* service.overview(f.admin, f.batchId, {})
            const onRun = yield* Effect.flip(service.run(f.admin, detail.run.id))
            return { offList, offRun, offStart, offAdopt, onList, onRun }
          }),
        ),
      )
      expect(result.offList).toEqual({
        availability: { state: 'tenant-disabled' },
        items: [],
        nextCursor: null,
      })
      expect(result.offRun).toMatchObject({ _tag: 'ASSIST_RUN_NOT_FOUND' })
      expect(result.offStart).toMatchObject({
        _tag: 'ASSIST_UNAVAILABLE',
        state: 'tenant-disabled',
      })
      expect(result.offAdopt).toMatchObject({ _tag: 'ASSIST_UNAVAILABLE' })
      expect(result.onList.items).toEqual([])
      expect(result.onRun).toMatchObject({ _tag: 'ASSIST_RUN_NOT_FOUND' })
    } finally {
      await db.dispose()
    }
  })

  it('retires queued and leased work without touching completed history or calling the provider', async () => {
    const { db, run, llm } = await harness('retired-runs')
    try {
      ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('retired')
            const service = yield* ItemProposalService
            const { id } = yield* service.start(f.admin, f.batchId, { text: ARTICLE_4 })
            const at = new Date()
            const ids = [id]
            for (const status of ['running', 'succeeded']) {
              const copy = one<{ id: string }>(
                yield* runSql(sql`insert into assist_runs(tenant_id,batch_id,purpose,prompt_version,llm_generation,created_by_user_id,created_at,status)
        select tenant_id,batch_id,purpose,prompt_version,llm_generation,created_by_user_id,created_at,${status} from assist_runs where id=${id} returning id`),
              )
              ids.push(copy.id)
            }
            yield* retireRuns(at)
            yield* retireRuns(new Date(at.getTime() + 100))
            for (const [index, key] of ids.entries()) {
              const row = one<{ status: string; code: string | null; finished_at: string | null }>(
                yield* runSql(
                  sql`select status,error_code as code,finished_at from assist_runs where id=${key}`,
                ),
              )
              expect(row.status).toBe(index === 2 ? 'succeeded' : 'cancelled')
              if (index !== 2) {
                expect(row.code).toBe('feature-retired')
                expect(new Date(row.finished_at!)).toEqual(at)
              }
            }
          }),
        ),
      )
      expect(llm.requests).toHaveLength(0)
    } finally {
      await db.dispose()
    }
  })

  it('cancels a queued run whose generation ended before it was sent', async () => {
    const { db, llm, run } = await harness('assist-cancel')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-cancel')
            const service = yield* ItemProposalService
            const started = yield* service.start(f.admin, f.batchId, { text: ARTICLE_4 })
            // off and on again while the run waited: the gateway refuses the old generation
            llm.set({ generation: 2 })
            yield* (yield* ItemProposalWorker).drain
            return one<{ status: string; error_code: string }>(
              yield* runSql(
                sql`select status, error_code from assist_runs where id = ${started.id}`,
              ),
            )
          }),
        ),
      )
      expect(result).toEqual({ status: 'cancelled', error_code: 'superseded' })
      expect(llm.requests).toHaveLength(1)
    } finally {
      await db.dispose()
    }
  })

  it('writes nothing for a worker whose lease was taken over', async () => {
    const { db, run } = await harness('assist-lease')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-lease')
            const service = yield* ItemProposalService
            const started = yield* service.start(f.admin, f.batchId, { text: ARTICLE_4 })
            // as a worker that claimed it under generation 1 and lost it to another
            yield* runSql(sql`
              update assist_runs set status = 'running', lease_generation = 2,
                lease_expires_at = now() + interval '5 minutes', attempts = 2
              where id = ${started.id}`)
            const late = yield* finishRun({
              runId: started.id,
              leaseGeneration: 1,
              now: new Date(),
              status: 'succeeded',
              errorCode: null,
              expiresAt: new Date(),
            })
            const current = yield* finishRun({
              runId: started.id,
              leaseGeneration: 2,
              now: new Date(),
              status: 'failed',
              errorCode: 'test',
              expiresAt: new Date(),
            })
            return { late, current }
          }),
        ),
      )
      expect(result).toEqual({ late: false, current: true })
    } finally {
      await db.dispose()
    }
  })

  it('deletes what nobody adopted after thirty days, sooner once models were turned off, and keeps what became a question', async () => {
    const ended = new Date(Date.now() - 31 * 86_400_000)
    const { db, llm, run } = await harness('assist-retention')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-retention')
            const service = yield* ItemProposalService
            const worker = yield* ItemProposalWorker
            const kept = yield* propose(f.admin, f.batchId, ARTICLE_4)
            yield* service.adopt(f.admin, kept.candidates[0]!.id, {
              revision: 1,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.moralGroupId),
            })
            const dropped = yield* propose(f.admin, f.batchId, ARTICLE_6)
            const fresh = yield* propose(f.admin, f.batchId, ARTICLE_6)
            // the first two runs are past their thirty days; the third is not
            yield* runSql(sql`
              update assist_runs set expires_at = now() - interval '1 minute'
              where id in (${kept.run.id}, ${dropped.run.id})`)
            const first = yield* worker.sweep
            const again = yield* worker.sweep
            const left = rows<{ id: string }>(
              yield* runSql(sql`select id from assist_runs where tenant_id = ${f.t}`),
            ).map((row) => row.id)
            const candidates = rows<{ run_id: string }>(
              yield* runSql(sql`select run_id from assist_candidates where tenant_id = ${f.t}`),
            ).map((row) => row.run_id)
            const inputs = rows<{ run_id: string }>(
              yield* runSql(sql`select run_id from assist_inputs where tenant_id = ${f.t}`),
            ).map((row) => row.run_id)
            // models were turned off 31 days ago: the third run's thirty days end now
            llm.set({ state: 'tenant-disabled', endedAt: () => ended })
            yield* worker.sweep
            const afterOff = rows(
              yield* runSql(sql`select id from assist_runs where id = ${fresh.run.id}`),
            )
            return { kept, dropped, fresh, first, again, left, candidates, inputs, afterOff }
          }),
        ),
      )
      expect(result.first).toBe(2)
      expect(result.again).toBe(0)
      expect(result.left.sort()).toEqual([result.kept.run.id, result.fresh.run.id].sort())
      expect(result.candidates.sort()).toEqual([result.kept.run.id, result.fresh.run.id].sort())
      expect(result.inputs).toEqual([result.fresh.run.id])
      expect(result.afterOff).toEqual([])
    } finally {
      await db.dispose()
    }
  })

  it('expires a run that ends without its worker, and one that ended so before', async () => {
    const ended = new Date(Date.now() - 31 * 86_400_000)
    const { db, llm, run } = await harness('assist-unworked-retention')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-unworked-retention')
            const service = yield* ItemProposalService
            const worker = yield* ItemProposalWorker
            const expiryOf = (id: string) =>
              Effect.map(
                runSql(sql`select expires_at from assist_runs where id = ${id}`),
                (found) => one<{ expires_at: string | null }>(found).expires_at,
              )
            // a run kept for what was adopted from it: its expiry was cleared on purpose
            const adopted = yield* propose(f.admin, f.batchId, ARTICLE_4)
            yield* service.adopt(f.admin, adopted.candidates[0]!.id, {
              revision: 1,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.moralGroupId),
            })
            yield* runSql(sql`
              update assist_runs set expires_at = now() - interval '1 minute'
              where id = ${adopted.run.id}`)
            yield* worker.sweep
            const keptExpiry = yield* expiryOf(adopted.run.id)
            // ended forty days ago without an expiry, as runs given up on used to
            const before = yield* service.start(f.admin, f.batchId, { text: ARTICLE_4 })
            yield* runSql(sql`
              update assist_runs set status = 'failed', error_code = 'abandoned',
                finished_at = now() - interval '40 days', expires_at = null
              where id = ${before.id}`)
            // its lease ran out once too often: the worker gives it up
            const exhausted = yield* service.start(f.admin, f.batchId, { text: ARTICLE_4 })
            yield* runSql(sql`
              update assist_runs set status = 'running', attempts = 3,
                lease_expires_at = now() - interval '1 minute'
              where id = ${exhausted.id}`)
            yield* worker.drain
            const abandonedExpiry = yield* expiryOf(exhausted.id)
            yield* worker.sweep
            const afterBackfill = rows<{ id: string }>(
              yield* runSql(sql`select id from assist_runs where tenant_id = ${f.t}`),
            ).map((row) => row.id)
            // still waiting when models were turned off, thirty-one days ago
            const waiting = yield* service.start(f.admin, f.batchId, { text: ARTICLE_4 })
            llm.set({ state: 'tenant-disabled', endedAt: () => ended })
            yield* worker.sweep
            const left = rows<{ id: string }>(
              yield* runSql(sql`select id from assist_runs where tenant_id = ${f.t}`),
            ).map((row) => row.id)
            const inputs = rows(
              yield* runSql(sql`select run_id from assist_inputs where tenant_id = ${f.t}`),
            )
            const candidates = rows<{ run_id: string }>(
              yield* runSql(sql`select run_id from assist_candidates where tenant_id = ${f.t}`),
            ).map((row) => row.run_id)
            return {
              adopted: adopted.run.id,
              before: before.id,
              exhausted: exhausted.id,
              waiting: waiting.id,
              keptExpiry,
              abandonedExpiry,
              afterBackfill,
              left,
              inputs,
              candidates,
            }
          }),
        ),
      )
      expect(result.keptExpiry).toBeNull()
      // given up on: thirty days from now, as any other run that ended
      expect(result.abandonedExpiry).not.toBeNull()
      expect(new Date(result.abandonedExpiry!).getTime()).toBeGreaterThan(
        Date.now() + 29 * 86_400_000,
      )
      // the run that ended forty days ago without an expiry is gone at the next sweep
      expect(result.afterBackfill.sort()).toEqual([result.adopted, result.exhausted].sort())
      // turned off thirty-one days ago: what was waiting, and what was given up on, are gone
      expect(result.left).toEqual([result.adopted])
      expect(result.inputs).toEqual([])
      expect(result.candidates).toEqual([result.adopted])
    } finally {
      await db.dispose()
    }
  })

  it('refuses rules it will not send, and anybody who does not manage the batch', async () => {
    const { db, llm, run } = await harness('assist-refusals')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-refusals')
            const service = yield* ItemProposalService
            return {
              empty: yield* Effect.flip(service.start(f.admin, f.batchId, { text: '   ' })),
              long: yield* Effect.flip(
                service.start(f.admin, f.batchId, { text: 'x'.repeat(20_001) }),
              ),
              gif: yield* Effect.flip(
                service.start(f.admin, f.batchId, {
                  image: { mediaType: 'image/gif', data: 'AAAA' },
                }),
              ),
              stranger: yield* Effect.flip(
                service.start(f.bystander, f.batchId, { text: ARTICLE_4 }),
              ),
              strangerList: yield* Effect.flip(service.overview(f.bystander, f.batchId, {})),
            }
          }),
        ),
      )
      expect(result.empty).toMatchObject({ _tag: 'ASSIST_INPUT_INVALID', reason: 'empty' })
      expect(result.long).toMatchObject({ reason: 'too-long' })
      expect(result.gif).toMatchObject({ reason: 'image-type' })
      expect(result.stranger).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(result.strangerList).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(llm.requests).toEqual([])
    } finally {
      await db.dispose()
    }
  })

  it('rejects adopting revision 1 when another admin saves revision 2 while adoption waits on the lock', async () => {
    const { db, run } = await harness('assist-concurrent-revise-adopt')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-concurrent-revise-adopt')
            const adminB = yield* secondAdmin(f.t, f.admin.userId)
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!

            const revisedInTx = yield* Deferred.make<{ pid: number }>()
            const allowCommit = yield* Deferred.make<void>()

            const fiberA = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  const revised = yield* service.revise(f.admin, candidate.id, {
                    expectedRevision: 1,
                    proposal: { ...candidate.proposal, title: '无偿献血（第 2 版）' },
                    scoreGroupId: f.sportsGroupId,
                    policyItemId: candidate.policyItemId,
                  })
                  yield* Deferred.succeed(revisedInTx, { pid })
                  yield* Deferred.await(allowCommit).pipe(Effect.timeout(Duration.seconds(10)))
                  return revised
                }),
              ),
            )

            const { pid: pidA } = yield* Deferred.await(revisedInTx).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            const visibleBeforeCommit = Number(
              (yield* Effect.promise(() =>
                db.row<{ max_rev: number }>(
                  'select max(revision) as max_rev from assist_candidate_revisions where candidate_id = $1',
                  [candidate.id],
                ),
              )).max_rev,
            )

            const fiberB = yield* Effect.forkChild(
              service
                .adopt(adminB, candidate.id, {
                  revision: 1,
                  idempotencyKey: randomUUID(),
                  item: bloodItem(f.moralGroupId),
                })
                .pipe(Effect.exit),
            )

            let pidB = -1
            try {
              pidB = yield* Effect.promise(() => waitForCandidateLockWaiter(db, pidA))
            } finally {
              yield* Deferred.succeed(allowCommit, undefined)
            }

            const revisedA = yield* Fiber.join(fiberA)
            const exitB = yield* Fiber.join(fiberB)

            const itemsBeforeV2 = yield* (yield* Assessment).listItems(f.t, f.batchId, f.admin)
            const adoptionsBeforeV2 = rows(
              yield* runSql(
                sql`select item_id, revision from assist_adoptions where candidate_id = ${candidate.id}`,
              ),
            )
            const auditsBeforeV2 = rows<{ action_code: string }>(
              yield* runSql(
                sql`select action_code from audit_events where tenant_id = ${f.t} and action_code like 'assist.%'`,
              ),
            )

            const adoptedV2 = yield* service.adopt(adminB, candidate.id, {
              revision: 2,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.sportsGroupId, { title: '无偿献血（第 2 版）' }),
            })
            const createdItem = yield* (yield* Assessment).getItem(f.t, adoptedV2.itemId, f.admin)
            const adoptionsAfterV2 = rows<{
              item_id: string
              revision: number
              base_revision: number
            }>(
              yield* runSql(
                sql`select item_id, revision, base_revision from assist_adoptions where candidate_id = ${candidate.id}`,
              ),
            )
            const auditsAfterV2 = rows<{
              action_code: string
              details: {
                itemId: string
                itemRevisionId: string | null
                revision: number
                baseRevision: number
                runId: string
              }
            }>(
              yield* runSql(
                sql`select action_code, details from audit_events where tenant_id = ${f.t} and action_code = 'assist.item-candidate.adopt'`,
              ),
            )

            return {
              f,
              detail,
              pidA,
              pidB,
              visibleBeforeCommit,
              revisedA,
              exitB,
              itemsBeforeV2,
              adoptionsBeforeV2,
              auditsBeforeV2,
              adoptedV2,
              createdItem,
              adoptionsAfterV2,
              auditsAfterV2,
            }
          }),
        ),
      )

      expect(result.pidB).not.toBe(result.pidA)
      expect(result.visibleBeforeCommit).toBe(1)
      expect(result.revisedA).toMatchObject({ revision: 2, author: 'person' })
      expect(Exit.isFailure(result.exitB)).toBe(true)
      const failureB = Exit.isFailure(result.exitB)
        ? result.exitB.cause.reasons.find((reason) => reason._tag === 'Fail')?.error
        : undefined
      expect(failureB).toMatchObject({ _tag: 'ASSIST_CANDIDATE_CHANGED', revision: 2 })
      expect(result.itemsBeforeV2.items.map((item) => item.title)).toEqual(['退役复学'])
      expect(result.adoptionsBeforeV2).toEqual([])
      expect(result.auditsBeforeV2).toEqual([])

      expect(result.createdItem).toMatchObject({
        title: '无偿献血（第 2 版）',
        status: 'draft',
        scoreGroupId: result.f.sportsGroupId,
        maxEntries: 1,
      })
      expect(result.adoptionsAfterV2).toEqual([
        { item_id: result.adoptedV2.itemId, revision: 3, base_revision: 2 },
      ])
      expect(result.auditsAfterV2).toEqual([
        {
          action_code: 'assist.item-candidate.adopt',
          details: {
            itemId: result.adoptedV2.itemId,
            itemRevisionId: result.adoptedV2.itemRevisionId,
            revision: 3,
            baseRevision: 2,
            runId: result.detail.run.id,
          },
        },
      ])
    } finally {
      await db.dispose()
    }
  })

  it('creates one draft, one adoption and one audit when two admins adopt the same revision concurrently', async () => {
    const { db, run } = await harness('assist-concurrent-adopt-adopt')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-concurrent-adopt-adopt')
            const adminB = yield* secondAdmin(f.t, f.admin.userId)
            const service = yield* ItemProposalService

            const runRace = (sameKey: boolean) =>
              Effect.gen(function* () {
                const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
                const candidate = detail.candidates[0]!
                const keyA = randomUUID()
                const keyB = sameKey ? keyA : randomUUID()
                const sharedItem = bloodItem(f.moralGroupId)
                const adoptedInTx = yield* Deferred.make<{ pid: number }>()
                const allowCommit = yield* Deferred.make<void>()

                const fiberA = yield* Effect.forkChild(
                  transaction(
                    Effect.gen(function* () {
                      const pid = one<{ pid: number }>(
                        yield* runSql(sql`select pg_backend_pid() as pid`),
                      ).pid
                      const adopted = yield* service.adopt(f.admin, candidate.id, {
                        revision: candidate.revision,
                        idempotencyKey: keyA,
                        item: sharedItem,
                      })
                      yield* Deferred.succeed(adoptedInTx, { pid })
                      yield* Deferred.await(allowCommit).pipe(Effect.timeout(Duration.seconds(10)))
                      return adopted
                    }),
                  ),
                )

                const { pid: pidA } = yield* Deferred.await(adoptedInTx).pipe(
                  Effect.timeout(Duration.seconds(10)),
                )
                const fiberB = yield* Effect.forkChild(
                  service.adopt(adminB, candidate.id, {
                    revision: candidate.revision,
                    idempotencyKey: keyB,
                    item: sharedItem,
                  }),
                )

                let pidB = -1
                try {
                  pidB = yield* Effect.promise(() => waitForCandidateLockWaiter(db, pidA))
                } finally {
                  yield* Deferred.succeed(allowCommit, undefined)
                }

                const first = yield* Fiber.join(fiberA)
                const second = yield* Fiber.join(fiberB)
                const retrySameKey = yield* service.adopt(adminB, candidate.id, {
                  revision: candidate.revision,
                  idempotencyKey: keyA,
                  item: sharedItem,
                })
                const retryNewKey = yield* service.adopt(adminB, candidate.id, {
                  revision: candidate.revision,
                  idempotencyKey: randomUUID(),
                  item: sharedItem,
                })
                const adoptions = rows<{ item_id: string; revision: number }>(
                  yield* runSql(
                    sql`select item_id, revision from assist_adoptions where candidate_id = ${candidate.id}`,
                  ),
                )
                const audits = rows<{ action_code: string }>(
                  yield* runSql(
                    sql`select action_code from audit_events
                        where tenant_id = ${f.t}
                          and action_code = 'assist.item-candidate.adopt'
                          and target_id = ${candidate.id}`,
                  ),
                )
                return { pidA, pidB, first, second, retrySameKey, retryNewKey, adoptions, audits }
              })

            const sameKey = yield* runRace(true)
            const diffKey = yield* runRace(false)
            const items = yield* (yield* Assessment).listItems(f.t, f.batchId, f.admin)
            return { sameKey, diffKey, items }
          }),
        ),
      )

      for (const oneRace of [result.sameKey, result.diffKey]) {
        expect(oneRace.pidB).not.toBe(oneRace.pidA)
        expect(oneRace.second.itemId).toBe(oneRace.first.itemId)
        expect(oneRace.retrySameKey.itemId).toBe(oneRace.first.itemId)
        expect(oneRace.retryNewKey.itemId).toBe(oneRace.first.itemId)
        expect(oneRace.adoptions).toEqual([{ item_id: oneRace.first.itemId, revision: 2 }])
        expect(oneRace.audits).toHaveLength(1)
      }
      expect(result.sameKey.first.itemId).not.toBe(result.diffKey.first.itemId)
      expect(result.items.items.filter((item) => item.title === '无偿献血')).toHaveLength(2)
    } finally {
      await db.dispose()
    }
  })

  it('returns ASSIST_CANDIDATE_CHANGED when two admins save from the same revision concurrently', async () => {
    const { db, run } = await harness('assist-concurrent-revise-revise')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-concurrent-revise-revise')
            const adminB = yield* secondAdmin(f.t, f.admin.userId)
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!

            const revisedInTx = yield* Deferred.make<{ pid: number }>()
            const allowCommit = yield* Deferred.make<void>()

            const fiberA = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  const revised = yield* service.revise(f.admin, candidate.id, {
                    expectedRevision: 1,
                    proposal: { ...candidate.proposal, title: '无偿献血（A 修订）' },
                    scoreGroupId: candidate.scoreGroupId,
                    policyItemId: candidate.policyItemId,
                  })
                  yield* Deferred.succeed(revisedInTx, { pid })
                  yield* Deferred.await(allowCommit).pipe(Effect.timeout(Duration.seconds(10)))
                  return revised
                }),
              ),
            )

            const { pid: pidA } = yield* Deferred.await(revisedInTx).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            const fiberB = yield* Effect.forkChild(
              service
                .revise(adminB, candidate.id, {
                  expectedRevision: 1,
                  proposal: { ...candidate.proposal, title: '无偿献血（B 修订）' },
                  scoreGroupId: candidate.scoreGroupId,
                  policyItemId: candidate.policyItemId,
                })
                .pipe(Effect.exit),
            )

            let pidB = -1
            try {
              pidB = yield* Effect.promise(() => waitForCandidateLockWaiter(db, pidA))
            } finally {
              yield* Deferred.succeed(allowCommit, undefined)
            }

            const revisedA = yield* Fiber.join(fiberA)
            const exitB = yield* Fiber.join(fiberB)
            const history = rows<{ revision: number; author: string }>(
              yield* runSql(
                sql`select revision, author from assist_candidate_revisions where candidate_id = ${candidate.id} order by revision`,
              ),
            )
            return { pidA, pidB, revisedA, exitB, history }
          }),
        ),
      )

      expect(result.pidB).not.toBe(result.pidA)
      expect(result.revisedA).toMatchObject({ revision: 2, author: 'person' })
      expect(Exit.isFailure(result.exitB)).toBe(true)
      const failureB = Exit.isFailure(result.exitB)
        ? result.exitB.cause.reasons.find((reason) => reason._tag === 'Fail')?.error
        : undefined
      expect(failureB).toMatchObject({ _tag: 'ASSIST_CANDIDATE_CHANGED', revision: 2 })
      expect(result.history).toEqual([
        { revision: 1, author: 'model' },
        { revision: 2, author: 'person' },
      ])
    } finally {
      await db.dispose()
    }
  })

  it('keeps copied review policy as an independent snapshot even if the source item is later modified or voided', async () => {
    const { db, run } = await harness('assist-policy-snapshot-isolation')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const assessment = yield* Assessment
            const service = yield* ItemProposalService
            const f = yield* seed('assist-policy-snapshot')
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const sourceBefore = yield* assessment.getItem(f.t, f.existingItemId, f.admin)
            const copiedPolicy = structuredClone(sourceBefore.currentRevision!.reviewPolicy)

            // Adopt with an explicit snapshot copied from the existing item
            const adopted = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.moralGroupId, { reviewPolicy: copiedPolicy }),
            })

            // Now modify AND void the original source item: the adopted draft must remain untouched
            yield* assessment.updateItem(
              f.t,
              f.existingItemId,
              {
                expectedRevisionId: sourceBefore.currentRevision!.id,
                config: {
                  entryChannels: ['participant'],
                  formConfig: { fields: [] },
                  scoringConfig: {
                    calculator: { ref: 'fixed@1', config: { value: '3' } },
                    aggregator: { ref: 'sum@1', config: {} },
                  },
                  reviewPolicy: altReviewPolicy,
                },
              },
              f.admin,
            )
            yield* assessment.setItemStatus(f.t, f.existingItemId, { status: 'active' }, f.admin)
            const plan = yield* assessment.getPlan(f.t, f.batchId, f.admin)
            yield* assessment.schedulePhase(
              f.t,
              f.batchId,
              plan[0]!.id,
              Date.now() + 3_600_000,
              f.admin,
            )
            yield* assessment.advancePhase(
              f.t,
              f.batchId,
              { to: plan[0]!.id, force: true, reason: 'enter phase to void source item' },
              f.admin,
            )
            yield* assessment.setItemStatus(
              f.t,
              f.existingItemId,
              { status: 'voided', reason: 'source question withdrawn' },
              f.admin,
            )
            const adoptedAfter = yield* assessment.getItem(f.t, adopted.itemId, f.admin)
            const viewAfter = yield* service.run(f.admin, detail.run.id)
            return { copiedPolicy, adoptedAfter, viewAfter }
          }),
        ),
      )
      expect(result.adoptedAfter.currentRevision?.reviewPolicy).toEqual(result.copiedPolicy)
      expect(result.viewAfter.options.policySources).toEqual([
        { id: result.adoptedAfter.id, title: '无偿献血' },
      ])
    } finally {
      await db.dispose()
    }
  })

  it('rejects reusing an idempotency key across two distinct candidates sequentially and concurrently', async () => {
    const { db, run } = await harness('assist-idempotency-reuse')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-idempotency-reuse')
            const adminB = yield* secondAdmin(f.t, f.admin.userId)
            const service = yield* ItemProposalService
            const assessment = yield* Assessment

            // Sequential cross-candidate reuse
            const runA = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const runB = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candA = runA.candidates[0]!
            const candB = runB.candidates[0]!
            const seqKey = randomUUID()
            const itemInput = bloodItem(f.moralGroupId)
            const adoptedA = yield* service.adopt(f.admin, candA.id, {
              revision: 1,
              idempotencyKey: seqKey,
              item: itemInput,
            })
            const seqBystander = yield* Effect.flip(
              service.adopt(f.bystander, candB.id, {
                revision: 1,
                idempotencyKey: seqKey,
                item: itemInput,
              }),
            )
            const seqReuse = yield* Effect.exit(
              service.adopt(f.admin, candB.id, {
                revision: 1,
                idempotencyKey: seqKey,
                item: itemInput,
              }),
            )
            const retryA = yield* service.adopt(f.admin, candA.id, {
              revision: 1,
              idempotencyKey: seqKey,
              item: itemInput,
            })

            // Concurrent cross-candidate reuse on the same idempotency key
            const runC = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const runD = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candC = runC.candidates[0]!
            const candD = runD.candidates[0]!
            const concKey = randomUUID()
            const insertedInTx = yield* Deferred.make<{ pid: number }>()
            const allowCommit = yield* Deferred.make<void>()

            const fiberC = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  const adopted = yield* service.adopt(f.admin, candC.id, {
                    revision: 1,
                    idempotencyKey: concKey,
                    item: itemInput,
                  })
                  yield* Deferred.succeed(insertedInTx, { pid })
                  yield* Deferred.await(allowCommit).pipe(Effect.timeout(Duration.seconds(10)))
                  return adopted
                }),
              ),
            )

            const { pid: pidC } = yield* Deferred.await(insertedInTx).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            const fiberD = yield* Effect.forkChild(
              Effect.exit(
                service.adopt(adminB, candD.id, {
                  revision: 1,
                  idempotencyKey: concKey,
                  item: itemInput,
                }),
              ),
            )

            let waited = false
            try {
              const deadline = Date.now() + 5_000
              while (Date.now() < deadline) {
                const found = yield* Effect.promise(() =>
                  db.query<{ pid: number }>(
                    `select pid from pg_stat_activity
                     where datname = current_database()
                       and wait_event_type = 'Lock'
                       and $1 = any(pg_blocking_pids(pid))`,
                    [pidC],
                  ),
                )
                if (found.rows.length > 0) {
                  waited = true
                  break
                }
                yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 20)))
              }
            } finally {
              yield* Deferred.succeed(allowCommit, undefined)
            }

            const adoptedC = yield* Fiber.join(fiberC)
            const concReuse = yield* Fiber.join(fiberD)
            const allItems = yield* assessment.listItems(f.t, f.batchId, f.admin)
            const adoptions = rows<{ candidate_id: string; item_id: string }>(
              yield* runSql(
                sql`select candidate_id, item_id from assist_adoptions where tenant_id = ${f.t}`,
              ),
            )
            const audits = rows<{ target_id: string }>(
              yield* runSql(
                sql`select target_id from audit_events where tenant_id = ${f.t} and action_code = 'assist.item-candidate.adopt'`,
              ),
            )
            return {
              candA,
              candC,
              adoptedA,
              seqBystander,
              seqReuse,
              retryA,
              waited,
              adoptedC,
              concReuse,
              allItems,
              adoptions,
              audits,
            }
          }),
        ),
      )

      expect(result.seqBystander).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(result.retryA.itemId).toBe(result.adoptedA.itemId)
      expect(result.waited).toBe(true)

      for (const exit of [result.seqReuse, result.concReuse]) {
        expect(Exit.isFailure(exit)).toBe(true)
        const failure = Exit.isFailure(exit)
          ? exit.cause.reasons.find((reason) => reason._tag === 'Fail')?.error
          : undefined
        expect(failure).toMatchObject({ _tag: 'ASSIST_IDEMPOTENCY_KEY_REUSED' })
      }

      // Only the initial existing item + candA + candC exist (candB and candD rolled back cleanly)
      expect(result.allItems.items).toHaveLength(3)
      expect(result.adoptions).toHaveLength(2)
      expect(result.adoptions.map((one) => one.candidate_id).sort()).toEqual(
        [result.candA.id, result.candC.id].sort(),
      )
      expect(result.audits).toHaveLength(2)
    } finally {
      await db.dispose()
    }
  })

  it('rejects borrowedPolicyItemId creation when the source item is voided concurrently while waiting on the batch lock', async () => {
    const { db, run } = await harness('assist-concurrent-void-adopt')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-concurrent-void-adopt')
            const adminB = yield* secondAdmin(f.t, f.admin.userId)
            const assessment = yield* Assessment

            yield* assessment.setItemStatus(f.t, f.existingItemId, { status: 'active' }, f.admin)
            const plan = yield* assessment.getPlan(f.t, f.batchId, f.admin)
            yield* assessment.schedulePhase(
              f.t,
              f.batchId,
              plan[0]!.id,
              Date.now() + 3_600_000,
              f.admin,
            )
            yield* assessment.advancePhase(
              f.t,
              f.batchId,
              { to: plan[0]!.id, force: true, reason: 'enter phase for concurrent void test' },
              f.admin,
            )

            const voidedInTx = yield* Deferred.make<{ pid: number }>()
            const allowCommit = yield* Deferred.make<void>()

            const fiberA = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  yield* assessment.setItemStatus(
                    f.t,
                    f.existingItemId,
                    { status: 'voided', reason: 'source withdrawn during borrow' },
                    f.admin,
                  )
                  yield* Deferred.succeed(voidedInTx, { pid })
                  yield* Deferred.await(allowCommit).pipe(Effect.timeout(Duration.seconds(10)))
                }),
              ),
            )

            const { pid: pidA } = yield* Deferred.await(voidedInTx).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            const fiberB = yield* Effect.forkChild(
              Effect.exit(
                assessment.createItem(
                  f.t,
                  f.batchId,
                  {
                    ...bloodItem(f.moralGroupId),
                    borrowedPolicyItemId: f.existingItemId,
                  },
                  adminB,
                ),
              ),
            )

            let blockedQuery: string | null = null
            try {
              const deadline = Date.now() + 5_000
              while (Date.now() < deadline) {
                const waiting = yield* Effect.promise(() =>
                  db.query<{ query: string }>(
                    `select query from pg_stat_activity
                     where datname = current_database()
                       and wait_event_type = 'Lock'
                       and $1 = any(pg_blocking_pids(pid))`,
                    [pidA],
                  ),
                )
                if (waiting.rows.length > 0) {
                  blockedQuery = waiting.rows[0]!.query
                  break
                }
                yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 20)))
              }
            } finally {
              yield* Deferred.succeed(allowCommit, undefined)
            }

            yield* Fiber.join(fiberA)
            const exitB = yield* Fiber.join(fiberB)
            const items = yield* assessment.listItems(f.t, f.batchId, f.admin)
            return { blockedQuery, exitB, items }
          }),
        ),
      )

      expect(result.blockedQuery).toContain('assessment_batches')
      expect(Exit.isFailure(result.exitB)).toBe(true)
      const failure = Exit.isFailure(result.exitB)
        ? result.exitB.cause.reasons.find((reason) => reason._tag === 'Fail')?.error
        : undefined
      expect(failure).toMatchObject({
        _tag: 'ASSESSMENT_ITEM_CONFIG_INVALID',
      })
      expect(
        result.items.items.map((item) => ({ title: item.title, status: item.status })),
      ).toEqual([{ title: '退役复学', status: 'voided' }])
    } finally {
      await db.dispose()
    }
  })

  it('rejects a foreign idempotency key even after the target candidate is already adopted, while keeping own-key, fresh-key, uppercase-UUID and auth guarantees', async () => {
    const { db, run } = await harness('assist-idempotency-precedence')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-idempotency-precedence')
            const service = yield* ItemProposalService
            const assessment = yield* Assessment
            const candA = (yield* propose(f.admin, f.batchId, ARTICLE_4)).candidates[0]!
            const candB = (yield* propose(f.admin, f.batchId, ARTICLE_4)).candidates[0]!
            const keyA = randomUUID()
            const keyB = randomUUID()
            const keyFresh = randomUUID()
            const itemInput = bloodItem(f.moralGroupId)

            // Adopt A with keyA; unadopted B with keyA must fail with ASSIST_IDEMPOTENCY_KEY_REUSED
            const first = yield* service.adopt(f.admin, candA.id, {
              revision: candA.revision,
              idempotencyKey: keyA,
              item: itemInput,
            })
            const unadoptedBWithKeyA = yield* Effect.flip(
              service.adopt(f.admin, candB.id, {
                revision: candB.revision,
                idempotencyKey: keyA,
                item: itemInput,
              }),
            )

            // Adopt B with keyB; now BOTH A and B are adopted
            const second = yield* service.adopt(f.admin, candB.id, {
              revision: candB.revision,
              idempotencyKey: keyB,
              item: itemInput,
            })

            // Retrying already-adopted B with keyA (bound to A) must STILL fail with ASSIST_IDEMPOTENCY_KEY_REUSED
            const adoptedBWithKeyA = yield* Effect.exit(
              service.adopt(f.admin, candB.id, {
                revision: candB.revision,
                idempotencyKey: keyA,
                item: itemInput,
              }),
            )

            // Retrying already-adopted B with own keyB, uppercase candidateId, and an unbound fresh key must all return B's itemId
            const retryOwnKey = yield* service.adopt(f.admin, candB.id, {
              revision: candB.revision,
              idempotencyKey: keyB,
              item: itemInput,
            })
            const retryUppercaseId = yield* service.adopt(f.admin, candB.id.toUpperCase(), {
              revision: candB.revision,
              idempotencyKey: keyB,
              item: itemInput,
            })
            const retryFreshKey = yield* service.adopt(f.admin, candB.id, {
              revision: candB.revision,
              idempotencyKey: keyFresh,
              item: itemInput,
            })

            // Non-manager using keyA on B must still hit auth/visibility check BEFORE key conflict
            const nonManagerWithKeyA = yield* Effect.flip(
              service.adopt(f.bystander, candB.id, {
                revision: candB.revision,
                idempotencyKey: keyA,
                item: itemInput,
              }),
            )

            const items = yield* assessment.listItems(f.t, f.batchId, f.admin)
            const adoptions = rows<{ candidate_id: string; item_id: string }>(
              yield* runSql(
                sql`select candidate_id, item_id from assist_adoptions where tenant_id = ${f.t}`,
              ),
            )
            return {
              first,
              second,
              unadoptedBWithKeyA,
              adoptedBWithKeyA,
              retryOwnKey,
              retryUppercaseId,
              retryFreshKey,
              nonManagerWithKeyA,
              items,
              adoptions,
            }
          }),
        ),
      )

      expect(result.first.itemId).not.toBe(result.second.itemId)
      expect(result.unadoptedBWithKeyA._tag).toBe('ASSIST_IDEMPOTENCY_KEY_REUSED')
      expect(Exit.isFailure(result.adoptedBWithKeyA)).toBe(true)
      const conflict = Exit.isFailure(result.adoptedBWithKeyA)
        ? result.adoptedBWithKeyA.cause.reasons.find((reason) => reason._tag === 'Fail')?.error
        : undefined
      expect(conflict).toMatchObject({ _tag: 'ASSIST_IDEMPOTENCY_KEY_REUSED' })
      expect(result.retryOwnKey.itemId).toBe(result.second.itemId)
      expect(result.retryUppercaseId.itemId).toBe(result.second.itemId)
      expect(result.retryFreshKey.itemId).toBe(result.second.itemId)
      expect(result.nonManagerWithKeyA._tag).toBe('ACCESS_DENIED')
      expect(result.items.items).toHaveLength(3)
      expect(result.adoptions).toHaveLength(2)
    } finally {
      await db.dispose()
    }
  })

  it('preserves adopted candidate, revisions, run and idempotent retry when expiry sweep runs concurrently with adopt', async () => {
    const { db, run } = await harness('assist-concurrent-adopt-sweep', () => ({
      object: {
        items: [blood, { ...blood, title: '无偿献血（未采用项）' }],
      },
    }))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-concurrent-adopt-sweep')
            const service = yield* ItemProposalService
            const worker = yield* ItemProposalWorker
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const adoptedCand = detail.candidates[0]!
            const unadoptedCand = detail.candidates[1]!
            const input = {
              revision: adoptedCand.revision,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.moralGroupId),
            }

            const adoptedInTx = yield* Deferred.make<number>()
            const releaseAdopt = yield* Deferred.make<void>()

            const fiberAdopt = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  const saved = yield* service.adopt(f.admin, adoptedCand.id, input)
                  yield* Deferred.succeed(adoptedInTx, pid)
                  yield* Deferred.await(releaseAdopt).pipe(Effect.timeout(Duration.seconds(10)))
                  return saved
                }),
              ),
            )

            const pidAdopt = yield* Deferred.await(adoptedInTx).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            // Expire the run AFTER adopt acquired the candidate lock and inserted adoption, BEFORE commit
            yield* runSql(
              sql`update assist_runs set expires_at = now() - interval '1 minute' where id = ${detail.run.id}`,
            )

            const fiberSweep = yield* Effect.forkChild(worker.sweep)
            let pidSweep: number | null = null
            try {
              pidSweep = yield* Effect.promise(() =>
                waitForCandidateLockWaiter(db, pidAdopt, 4_000).catch(() => null),
              )
            } finally {
              yield* Deferred.succeed(releaseAdopt, undefined)
            }

            const saved = yield* Fiber.join(fiberAdopt)
            const firstSweep = yield* Fiber.join(fiberSweep)
            const secondSweep = yield* worker.sweep

            const counts = one<{
              adoptions: number
              items: number
              adopted_cands: number
              adopted_revs: number
              unadopted_cands: number
              unadopted_revs: number
              runs: number
              inputs: number
              steps: number
            }>(
              yield* runSql(sql`select
                (select count(*)::int from assist_adoptions where candidate_id = ${adoptedCand.id}) as adoptions,
                (select count(*)::int from assessment_items where id = ${saved.itemId}) as items,
                (select count(*)::int from assist_candidates where id = ${adoptedCand.id}) as adopted_cands,
                (select count(*)::int from assist_candidate_revisions where candidate_id = ${adoptedCand.id}) as adopted_revs,
                (select count(*)::int from assist_candidates where id = ${unadoptedCand.id}) as unadopted_cands,
                (select count(*)::int from assist_candidate_revisions where candidate_id = ${unadoptedCand.id}) as unadopted_revs,
                (select count(*)::int from assist_runs where id = ${detail.run.id}) as runs,
                (select count(*)::int from assist_inputs where run_id = ${detail.run.id}) as inputs,
                (select count(*)::int from assist_run_steps where run_id = ${detail.run.id}) as steps`),
            )
            const retry = yield* Effect.exit(service.adopt(f.admin, adoptedCand.id, input))
            return { pidAdopt, pidSweep, saved, firstSweep, secondSweep, counts, retry }
          }),
        ),
      )

      expect(result.pidSweep).not.toBeNull()
      expect(result.pidSweep).not.toBe(result.pidAdopt)
      expect(result.firstSweep).toBe(1)
      expect(result.secondSweep).toBe(0)
      expect(result.counts).toEqual({
        adoptions: 1,
        items: 1,
        adopted_cands: 1,
        adopted_revs: 2,
        unadopted_cands: 0,
        unadopted_revs: 0,
        runs: 1,
        inputs: 0,
        steps: 0,
      })
      expect(Exit.isSuccess(result.retry)).toBe(true)
      if (Exit.isSuccess(result.retry)) {
        expect(result.retry.value.itemId).toBe(result.saved.itemId)
      }
    } finally {
      await db.dispose()
    }
  })

  it('rejects adopt with zero writes when expiry sweep deletes the candidate first under lock', async () => {
    const { db, run } = await harness('assist-concurrent-sweep-first')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-concurrent-sweep-first')
            const service = yield* ItemProposalService
            const assessment = yield* Assessment
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!

            yield* runSql(
              sql`update assist_runs set expires_at = now() - interval '1 minute' where id = ${detail.run.id}`,
            )

            const sweepLocked = yield* Deferred.make<number>()
            const releaseSweep = yield* Deferred.make<void>()

            // Hold the candidate lock inside a sweep-like transaction before deleting and committing
            const fiberSweep = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  yield* runSql(
                    sql`select id from assist_candidates where id = ${candidate.id} for update`,
                  )
                  yield* Deferred.succeed(sweepLocked, pid)
                  yield* Deferred.await(releaseSweep).pipe(Effect.timeout(Duration.seconds(10)))
                  return yield* purgeExpired({ now: new Date(Date.now() + 60_000), limit: 100 })
                }),
              ),
            )

            const pidSweep = yield* Deferred.await(sweepLocked).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            const fiberAdopt = yield* Effect.forkChild(
              Effect.exit(
                service.adopt(f.admin, candidate.id, {
                  revision: candidate.revision,
                  idempotencyKey: randomUUID(),
                  item: bloodItem(f.moralGroupId),
                }),
              ),
            )

            let pidAdopt: number | null = null
            try {
              pidAdopt = yield* Effect.promise(() =>
                waitForCandidateLockWaiter(db, pidSweep, 4_000).catch(() => null),
              )
            } finally {
              yield* Deferred.succeed(releaseSweep, undefined)
            }

            const purged = yield* Fiber.join(fiberSweep)
            const adoptExit = yield* Fiber.join(fiberAdopt)
            const items = yield* assessment.listItems(f.t, f.batchId, f.admin)
            const counts = one<{
              adoptions: number
              candidates: number
              runs: number
              audits: number
            }>(
              yield* runSql(sql`select
                (select count(*)::int from assist_adoptions where candidate_id = ${candidate.id}) as adoptions,
                (select count(*)::int from assist_candidates where id = ${candidate.id}) as candidates,
                (select count(*)::int from assist_runs where id = ${detail.run.id}) as runs,
                (select count(*)::int from audit_events where tenant_id = ${f.t} and action_code = 'assist.item-candidate.adopt') as audits`),
            )
            return { pidSweep, pidAdopt, purged, adoptExit, items, counts }
          }),
        ),
      )

      expect(result.pidAdopt).not.toBeNull()
      expect(result.pidAdopt).not.toBe(result.pidSweep)
      expect(result.purged).toBe(1)
      expect(Exit.isFailure(result.adoptExit)).toBe(true)
      const failure = Exit.isFailure(result.adoptExit)
        ? result.adoptExit.cause.reasons.find((r) => r._tag === 'Fail')?.error
        : undefined
      expect(failure).toMatchObject({ _tag: 'ASSIST_CANDIDATE_NOT_FOUND' })
      expect(result.items.items).toHaveLength(1)
      expect(result.counts).toEqual({ adoptions: 0, candidates: 0, runs: 0, audits: 0 })
    } finally {
      await db.dispose()
    }
  })

  it('keeps adoption provenance without rebuilding a second draft and marks itemState deleted after the draft is deleted', async () => {
    const { db, run } = await harness('assist-deleted-draft-state')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-deleted-draft-state')
            const service = yield* ItemProposalService
            const assessment = yield* Assessment
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const key = randomUUID()
            const itemInput = bloodItem(f.moralGroupId)

            const adopted = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: key,
              item: itemInput,
            })
            const beforeDeleteView = yield* service.run(f.admin, detail.run.id)

            // Legally delete the unpublished draft question
            yield* assessment.deleteItem(f.t, adopted.itemId, f.admin)

            const afterDeleteView = yield* service.run(f.admin, detail.run.id)
            const retrySameKey = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: key,
              item: itemInput,
            })
            const retryFreshKey = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: randomUUID(),
              item: itemInput,
            })
            const counts = one<{ adoptions: number; items: number; revisions: number }>(
              yield* runSql(sql`select
                (select count(*)::int from assist_adoptions where candidate_id = ${candidate.id}) as adoptions,
                (select count(*)::int from assessment_items where id = ${adopted.itemId}) as items,
                (select count(*)::int from assessment_item_revisions where item_id = ${adopted.itemId}) as revisions`),
            )
            return {
              adopted,
              beforeDeleteAdoption: beforeDeleteView.candidates[0]!.adoption,
              afterDeleteAdoption: afterDeleteView.candidates[0]!.adoption,
              retrySameKey,
              retryFreshKey,
              counts,
            }
          }),
        ),
      )

      expect(result.adopted.itemState).toBe('openable')
      expect(result.beforeDeleteAdoption).toMatchObject({
        itemId: result.adopted.itemId,
        itemState: 'openable',
      })
      expect(result.afterDeleteAdoption).toMatchObject({
        itemId: result.adopted.itemId,
        itemState: 'deleted',
      })
      expect(result.retrySameKey).toEqual({
        itemId: result.adopted.itemId,
        itemRevisionId: result.adopted.itemRevisionId,
        itemState: 'deleted',
        item: null,
      })
      expect(result.retryFreshKey).toEqual({
        itemId: result.adopted.itemId,
        itemRevisionId: result.adopted.itemRevisionId,
        itemState: 'deleted',
        item: null,
      })
      expect(result.counts).toEqual({ adoptions: 1, items: 0, revisions: 0 })
    } finally {
      await db.dispose()
    }
  })

  it('adopts blood donation into an empty batch with zero existing items, records provenance, and hides it after switch-off or generation change', async () => {
    const { db, llm, run } = await harness('assist-empty-batch-blood')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-empty-batch-blood', { empty: true })
            const service = yield* ItemProposalService
            const assessment = yield* Assessment
            const beforeItems = yield* assessment.listItems(f.t, f.batchId, f.admin)
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const loaded = yield* service.candidate(f.admin, candidate.id)

            const itemInput = bloodItem(f.moralGroupId, {
              title: '无偿献血（献血证加 1 分）',
              maxEntries: 1,
            })
            const adopted = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: randomUUID(),
              item: itemInput,
            })
            const created = yield* assessment.getItem(f.t, adopted.itemId, f.admin)
            const provenance = yield* service.provenance(f.admin, f.batchId, adopted.itemId)
            const bystanderProv = yield* Effect.flip(
              service.provenance(f.bystander, f.batchId, adopted.itemId),
            )
            const history = rows<{ revision: number; author: string }>(
              yield* runSql(
                sql`select revision, author from assist_candidate_revisions where candidate_id = ${candidate.id} order by revision`,
              ),
            )
            const adoptionRow = one<{
              base_revision: number
              revision: number
              item_revision_id: string
              submission_digest: string
              created_meta: Record<string, unknown>
            }>(
              yield* runSql(
                sql`select base_revision, revision, item_revision_id, submission_digest, created_meta
                    from assist_adoptions where candidate_id = ${candidate.id}`,
              ),
            )

            // Switch off AI -> provenance must hide; next generation -> still hidden
            llm.set({ state: 'tenant-disabled' })
            const provWhenOff = yield* service.provenance(f.admin, f.batchId, adopted.itemId)
            llm.set({ state: 'ready', generation: 2 })
            const provNextGen = yield* service.provenance(f.admin, f.batchId, adopted.itemId)

            return {
              f,
              beforeItems,
              candidate,
              loaded,
              adopted,
              created,
              provenance,
              bystanderProv,
              history,
              adoptionRow,
              provWhenOff,
              provNextGen,
            }
          }),
        ),
      )

      expect(result.beforeItems.items).toEqual([])
      expect(result.candidate).toMatchObject({
        level: 'adoptable',
        blockers: [],
        policyItemId: null,
        scoreGroupId: result.f.moralGroupId,
      })
      expect(result.candidate.proposal.verificationHints).toEqual(['核对献血证原件'])
      expect(result.loaded.candidate.id).toBe(result.candidate.id)
      expect(result.loaded.options.policySources).toEqual([])
      expect(result.created).toMatchObject({
        title: '无偿献血（献血证加 1 分）',
        status: 'draft',
        scoreGroupId: result.f.moralGroupId,
        maxEntries: 1,
      })
      expect(result.created.currentRevision?.reviewPolicy).toEqual(reviewPolicy)
      expect(result.history).toEqual([
        { revision: 1, author: 'model' },
        { revision: 2, author: 'person' },
      ])
      expect(result.adoptionRow).toMatchObject({
        base_revision: 1,
        revision: 2,
        item_revision_id: result.created.currentRevision!.id,
        created_meta: {
          title: '无偿献血（献血证加 1 分）',
          scoreGroupId: result.f.moralGroupId,
          maxEntries: 1,
          itemType: 'evidence',
        },
      })
      expect(result.adoptionRow.submission_digest).toMatch(/^[0-9a-f]{64}$/)
      expect(result.provenance.provenance).toMatchObject({
        candidateId: result.candidate.id,
        baseRevision: 1,
        adoptedRevision: 2,
        itemRevisionId: result.created.currentRevision!.id,
        modelProposal: { title: '无偿献血', verificationHints: ['核对献血证原件'] },
        confirmed: {
          version: 1,
          title: '无偿献血（献血证加 1 分）',
          scoreGroupId: result.f.moralGroupId,
          maxEntries: 1,
          scoring: { kind: 'fixed', value: '1' },
          aggregation: { kind: 'sum' },
        },
      })
      expect(result.bystanderProv).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(result.provWhenOff).toEqual({ provenance: null })
      expect(result.provNextGen).toEqual({ provenance: null })
    } finally {
      await db.dispose()
    }
  })

  it('rejects conflicting editor configurations from two admins sequentially and concurrently, while keeping equivalent retries idempotent even after later edits', async () => {
    const { db, run } = await harness('assist-editor-conflict')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-editor-conflict', { empty: true })
            const adminB = yield* secondAdmin(f.t, f.admin.userId)
            const service = yield* ItemProposalService
            const assessment = yield* Assessment

            // 1. Sequential conflict + same-key modified payload + post-edit equivalent retry
            const seqRun = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const seqCand = seqRun.candidates[0]!
            const keyA = randomUUID()
            const itemA = bloodItem(f.moralGroupId, { title: '无偿献血 A', reviewPolicy })
            const itemB = bloodItem(f.moralGroupId, {
              title: '无偿献血 B',
              reviewPolicy: altReviewPolicy,
            })
            const adoptedA = yield* service.adopt(f.admin, seqCand.id, {
              revision: 1,
              idempotencyKey: keyA,
              item: itemA,
            })
            const seqConflictOtherAdmin = yield* Effect.flip(
              service.adopt(adminB, seqCand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: itemB,
              }),
            )
            const seqConflictSameKeyModified = yield* Effect.flip(
              service.adopt(f.admin, seqCand.id, {
                revision: 1,
                idempotencyKey: keyA,
                item: itemB,
              }),
            )
            // Mutate itemA via normal item editor; original retry with itemA must STILL be idempotent!
            yield* assessment.updateItem(
              f.t,
              adoptedA.itemId,
              {
                expectedRevisionId: adoptedA.itemRevisionId!,
                title: '无偿献血 A（后续已改）',
              },
              f.admin,
            )
            const postEditRetryA = yield* service.adopt(f.admin, seqCand.id, {
              revision: 1,
              idempotencyKey: keyA,
              item: itemA,
            })

            // 2. Concurrent conflict under real DB lock
            const concRun = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const concCand = concRun.candidates[0]!
            const adoptedInTx = yield* Deferred.make<number>()
            const allowCommit = yield* Deferred.make<void>()

            const fiberA = yield* Effect.forkChild(
              transaction(
                Effect.gen(function* () {
                  const pid = one<{ pid: number }>(
                    yield* runSql(sql`select pg_backend_pid() as pid`),
                  ).pid
                  const saved = yield* service.adopt(f.admin, concCand.id, {
                    revision: 1,
                    idempotencyKey: randomUUID(),
                    item: itemA,
                  })
                  yield* Deferred.succeed(adoptedInTx, pid)
                  yield* Deferred.await(allowCommit).pipe(Effect.timeout(Duration.seconds(10)))
                  return saved
                }),
              ),
            )
            const pidA = yield* Deferred.await(adoptedInTx).pipe(
              Effect.timeout(Duration.seconds(10)),
            )
            const fiberB = yield* Effect.forkChild(
              Effect.exit(
                service.adopt(adminB, concCand.id, {
                  revision: 1,
                  idempotencyKey: randomUUID(),
                  item: itemB,
                }),
              ),
            )
            let pidB = -1
            try {
              pidB = yield* Effect.promise(() => waitForCandidateLockWaiter(db, pidA))
            } finally {
              yield* Deferred.succeed(allowCommit, undefined)
            }
            const concA = yield* Fiber.join(fiberA)
            const concB = yield* Fiber.join(fiberB)
            const items = yield* assessment.listItems(f.t, f.batchId, f.admin)
            return {
              adoptedA,
              seqConflictOtherAdmin,
              seqConflictSameKeyModified,
              postEditRetryA,
              pidA,
              pidB,
              concA,
              concB,
              items,
            }
          }),
        ),
      )

      expect(result.seqConflictOtherAdmin).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_ALREADY_ADOPTED',
        itemId: result.adoptedA.itemId,
        itemState: 'openable',
        adoptedRevision: 2,
      })
      expect(result.seqConflictSameKeyModified).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_ALREADY_ADOPTED',
        itemId: result.adoptedA.itemId,
        itemState: 'openable',
        adoptedRevision: 2,
      })
      expect(result.postEditRetryA.itemId).toBe(result.adoptedA.itemId)
      expect(result.postEditRetryA.itemState).toBe('openable')
      expect(result.pidB).not.toBe(result.pidA)
      expect(Exit.isFailure(result.concB)).toBe(true)
      const failureB = Exit.isFailure(result.concB)
        ? result.concB.cause.reasons.find((r) => r._tag === 'Fail')?.error
        : undefined
      expect(failureB).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_ALREADY_ADOPTED',
        itemId: result.concA.itemId,
        itemState: 'openable',
        adoptedRevision: 2,
      })
      expect(result.items.items).toHaveLength(2)
    } finally {
      await db.dispose()
    }
  })

  it('refuses unadopted candidate adoption when final editor item payload is omitted', async () => {
    const { db, run } = await harness('assist-editor-required')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-editor-required', { empty: true })
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const refused = yield* Effect.flip(
              service.adopt(f.admin, candidate.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
              }),
            )
            const items = yield* (yield* Assessment).listItems(f.t, f.batchId, f.admin)
            return { refused, items }
          }),
        ),
      )
      expect(result.refused).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['editor-required'],
      })
      expect(result.items.items).toEqual([])
    } finally {
      await db.dispose()
    }
  })

  it('rolls back candidate revision, item, adoption and audit atomically when editor item config is invalid', async () => {
    const { db, run } = await harness('assist-editor-rollback')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-editor-rollback', { empty: true })
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            const invalid = yield* Effect.flip(
              service.adopt(f.admin, candidate.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId, {
                  reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
                }),
              }),
            )
            const counts = one<{
              revisions: number
              adoptions: number
              items: number
              audits: number
            }>(
              yield* runSql(sql`select
                (select count(*)::int from assist_candidate_revisions where candidate_id = ${candidate.id}) as revisions,
                (select count(*)::int from assist_adoptions where candidate_id = ${candidate.id}) as adoptions,
                (select count(*)::int from assessment_items where batch_id = ${f.batchId}) as items,
                (select count(*)::int from audit_events where tenant_id = ${f.t} and action_code = 'assist.item-candidate.adopt') as audits`),
            )
            return { invalid, counts }
          }),
        ),
      )
      expect(result.invalid).toMatchObject({ _tag: 'ASSESSMENT_ITEM_CONFIG_INVALID' })
      expect(result.counts).toEqual({ revisions: 1, adoptions: 0, items: 0, audits: 0 })
    } finally {
      await db.dispose()
    }
  })

  it('decodes legacy proposals without verificationHints and replays legacy adoptions without item payload', async () => {
    const { db, run } = await harness('assist-legacy-compat')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-legacy-compat')
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const candidate = detail.candidates[0]!
            // Strip verificationHints from v1 and insert a legacy adoption row (null digest/itemRevisionId/baseRevision)
            const legacyProposal = { ...blood } as Record<string, unknown>
            delete legacyProposal.verificationHints
            yield* runSql(
              sql`update assist_candidate_revisions set proposal = ${JSON.stringify(legacyProposal)}::jsonb where candidate_id = ${candidate.id}`,
            )
            const legacyKey = randomUUID()
            yield* runSql(
              sql`insert into assist_adoptions
                  (tenant_id, candidate_id, revision, idempotency_key, item_id, adopted_by_user_id, adopted_at)
                  values (${f.t}, ${candidate.id}, 1, ${legacyKey}, ${f.existingItemId}, ${f.admin.userId}, now())`,
            )
            const view = yield* service.run(f.admin, detail.run.id)
            const replay = yield* service.adopt(f.admin, candidate.id, {
              revision: 1,
              idempotencyKey: legacyKey,
            })
            const prov = yield* service.provenance(f.admin, f.batchId, f.existingItemId)
            return { f, view, replay, prov }
          }),
        ),
      )
      expect(result.view.candidates[0]).toMatchObject({
        level: 'adopted',
        adoption: {
          itemId: result.f.existingItemId,
          itemRevisionId: null,
          baseRevision: null,
          itemState: 'openable',
        },
      })
      expect(result.replay).toMatchObject({
        itemId: result.f.existingItemId,
        itemRevisionId: null,
        itemState: 'openable',
      })
      expect(result.prov.provenance).toMatchObject({
        adoptedRevision: 1,
        baseRevision: null,
        itemRevisionId: null,
        createdMeta: null,
        confirmed: null,
      })
      expect(result.view.candidates[0]!.adoption?.confirmed).toBeNull()
    } finally {
      await db.dispose()
    }
  })

  it('records lossless confirmed summaries for edited fields, long titles, high maxEntries, top-n-sum, dual channels, later v2 item edits and draft deletion', async () => {
    const { db, run } = await harness('assist-confirmed-fidelity')
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-confirmed-fidelity', { empty: true })
            const service = yield* ItemProposalService
            const assessment = yield* Assessment
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const cand = detail.candidates[0]!

            const longTitle = '献'.repeat(61)
            const editedFields = [
              {
                key: 'donated-on',
                type: 'date',
                label: '献血日期',
                required: true,
                inMaterialRange: true,
              },
              {
                key: 'certificate-no',
                type: 'text',
                label: '献血证编号',
                required: false,
                maxLength: 200,
              },
            ]
            const dualChannelPolicy = {
              normal: reviewPolicy.normal,
              escalation: {
                stages: [
                  {
                    id: 'e1',
                    selector: {
                      kind: 'roleAt',
                      nodeTypeId: '01920000-0000-7000-8000-0000000000d1',
                      roleIds: ['01920000-0000-7000-8000-0000000000d3'],
                    },
                    quorum: { type: 'any' },
                  },
                ],
              },
            }
            const adopted = yield* service.adopt(f.admin, cand.id, {
              revision: 1,
              idempotencyKey: randomUUID(),
              item: {
                itemType: 'evidence',
                title: longTitle,
                scoreGroupId: f.sportsGroupId,
                maxEntries: 60,
                config: {
                  entryChannels: ['participant', 'administrative'],
                  formConfig: { fields: editedFields },
                  scoringConfig: {
                    calculator: { ref: 'fixed@1', config: { value: '1.5' } },
                    aggregator: { ref: 'top-n-sum@1', config: { n: 2 } },
                  },
                  reviewPolicy: dualChannelPolicy,
                  displayConfig: { description: '人工确认补充说明' },
                },
              },
            })
            const v1Item = yield* assessment.getItem(f.t, adopted.itemId, f.admin)
            const provAtV1 = yield* service.provenance(f.admin, f.batchId, adopted.itemId)

            // Update item to v2 in normal editor: provenance MUST still trace v1 revision and v1 confirmed summary!
            yield* assessment.updateItem(
              f.t,
              adopted.itemId,
              {
                expectedRevisionId: v1Item.currentRevision!.id,
                title: '后续改成第 2 版标题',
                maxEntries: 3,
                config: {
                  entryChannels: ['participant'],
                  formConfig: { fields: [] },
                  scoringConfig: {
                    calculator: { ref: 'fixed@1', config: { value: '5' } },
                    aggregator: { ref: 'max@1', config: {} },
                  },
                  reviewPolicy,
                },
              },
              f.admin,
            )
            const provAfterV2Edit = yield* service.provenance(f.admin, f.batchId, adopted.itemId)
            const runViewBeforeDelete = yield* service.run(f.admin, detail.run.id)

            // Delete the draft question: adoption record retains confirmed summary & marks itemState deleted
            yield* assessment.deleteItem(f.t, adopted.itemId, f.admin)
            const runViewAfterDelete = yield* service.run(f.admin, detail.run.id)

            return {
              f,
              longTitle,
              v1RevId: v1Item.currentRevision!.id,
              provAtV1,
              provAfterV2Edit,
              runViewBeforeDelete,
              runViewAfterDelete,
            }
          }),
        ),
      )

      const expectedConfirmed = {
        version: 1,
        title: result.longTitle,
        description: '人工确认补充说明',
        scoreGroupId: result.f.sportsGroupId,
        itemType: 'evidence',
        entryChannels: ['participant', 'administrative'],
        maxEntries: 60,
        fields: [
          { key: 'donated-on', type: 'date', label: '献血日期', required: true },
          { key: 'certificate-no', type: 'text', label: '献血证编号', required: false },
        ],
        scoring: { kind: 'fixed', value: '1.5' },
        aggregation: { kind: 'top-n-sum', n: 2 },
        reviewStageCount: 1,
        escalationStageCount: 1,
        reviewMode: 'review',
      }
      expect(result.provAtV1.provenance).toMatchObject({
        itemRevisionId: result.v1RevId,
        modelProposal: {
          title: '无偿献血',
          maxEntries: 1,
          aggregator: 'sum',
        },
        confirmed: expectedConfirmed,
      })
      // Later v2 edit on the item never rewrites adoption-time v1 provenance
      expect(result.provAfterV2Edit.provenance).toMatchObject({
        itemRevisionId: result.v1RevId,
        confirmed: expectedConfirmed,
      })
      expect(result.runViewBeforeDelete.candidates[0]!.adoption?.confirmed).toEqual(
        expectedConfirmed,
      )
      // Model v1 proposal on candidate view remains untouched for comparison
      expect(result.runViewBeforeDelete.candidates[0]!.proposal.title).toBe('无偿献血')
      expect(result.runViewBeforeDelete.candidates[0]!.proposal.fields).toHaveLength(3)
      // Deleting the draft keeps confirmed summary while marking itemState deleted
      expect(result.runViewAfterDelete.candidates[0]!.adoption).toMatchObject({
        itemState: 'deleted',
        confirmed: expectedConfirmed,
      })
    } finally {
      await db.dispose()
    }
  })

  it('requires config-bound policy decisions before adoption and rejects missing, mismatched, duplicate or unknown answers with zero writes', async () => {
    const repeatedBlood = {
      ...blood,
      maxEntries: 1,
      aggregator: 'sum' as const,
      unresolved: [
        {
          topic: '多次献血',
          detail: '学期内多次献血，累计还是只计一次？',
          blocking: true,
        },
      ],
    }
    const { db, run } = await harness('assist-policy-decisions-single', () => ({
      object: { items: [repeatedBlood] },
    }))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-policy-decisions-single', { empty: true })
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const cand = detail.candidates[0]!

            const countWrites = Effect.gen(function* () {
              return one<{
                items: number
                revs: number
                adoptions: number
                audits: number
              }>(
                yield* runSql(sql`select
                  (select count(*)::int from assessment_items where batch_id = ${f.batchId}) as items,
                  (select count(*)::int from assist_candidate_revisions where candidate_id = ${cand.id} and author = 'person') as revs,
                  (select count(*)::int from assist_adoptions where candidate_id = ${cand.id}) as adoptions,
                  (select count(*)::int from audit_events where tenant_id = ${f.t} and action_code = 'assist.item-candidate.adopt') as audits`),
              )
            })

            // 1. Missing policyDecisions -> refused, zero writes
            const missing = yield* Effect.flip(
              service.adopt(f.admin, cand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
              }),
            )
            // 2. Decision contradicts item config (choice says multi-max, item is maxEntries: 1, sum@1) -> refused, zero writes
            const mismatched = yield* Effect.flip(
              service.adopt(f.admin, cand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
                policyDecisions: [{ questionId: 'u-0', kind: 'entry-policy', choice: 'multi-max' }],
              }),
            )
            // 3. Duplicate questionId -> refused, zero writes
            const duplicate = yield* Effect.flip(
              service.adopt(f.admin, cand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
                policyDecisions: [
                  { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
                  { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
                ],
              }),
            )
            // 4. Unknown questionId -> refused, zero writes
            const unknown = yield* Effect.flip(
              service.adopt(f.admin, cand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
                policyDecisions: [
                  { questionId: 'u-9', kind: 'entry-policy', choice: 'single-entry' },
                ],
              }),
            )
            const writesAfterRefusals = yield* countWrites

            // 5. Consistent decision matching real item config -> succeeds
            const key = randomUUID()
            const multiMaxItem = {
              ...bloodItem(f.moralGroupId),
              maxEntries: null,
              config: {
                ...bloodItem(f.moralGroupId).config,
                scoringConfig: {
                  calculator: { ref: 'fixed@1', config: { value: '1' } },
                  aggregator: { ref: 'max@1', config: {} },
                },
              },
            }
            const adopted = yield* service.adopt(f.admin, cand.id, {
              revision: 1,
              idempotencyKey: key,
              item: multiMaxItem,
              policyDecisions: [{ questionId: 'u-0', kind: 'entry-policy', choice: 'multi-max' }],
            })
            // Idempotent retry with identical item + decision returns same item
            const retrySame = yield* service.adopt(f.admin, cand.id, {
              revision: 1,
              idempotencyKey: key,
              item: multiMaxItem,
              policyDecisions: [{ questionId: 'u-0', kind: 'entry-policy', choice: 'multi-max' }],
            })
            const prov = yield* service.provenance(f.admin, f.batchId, adopted.itemId)
            return {
              cand,
              missing,
              mismatched,
              duplicate,
              unknown,
              writesAfterRefusals,
              adopted,
              retrySame,
              prov,
            }
          }),
        ),
      )

      expect(result.cand.level).toBe('needs-review')
      expect(result.cand.blockers).toEqual([])
      expect(result.cand.policyQuestions).toEqual([
        {
          id: 'u-0',
          topic: '多次献血',
          detail: '学期内多次献血，累计还是只计一次？',
          kind: 'entry-policy',
          expressible: true,
        },
      ])
      expect(result.missing).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['unresolved-blocking'],
      })
      expect(result.mismatched).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['unresolved-blocking'],
      })
      expect(result.duplicate).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['unresolved-blocking'],
      })
      expect(result.unknown).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['unresolved-blocking'],
      })
      expect(result.writesAfterRefusals).toEqual({
        items: 0,
        revs: 0,
        adoptions: 0,
        audits: 0,
      })
      expect(result.retrySame.itemId).toBe(result.adopted.itemId)
      expect(result.prov.provenance?.policyDecisions).toEqual([
        { questionId: 'u-0', kind: 'entry-policy', choice: 'multi-max' },
      ])
      expect(result.prov.provenance?.confirmed?.aggregation).toEqual({ kind: 'max' })
      expect(result.prov.provenance?.confirmed?.maxEntries).toBeNull()
    } finally {
      await db.dispose()
    }
  })

  it('tracks duplicate-topic blocking policy questions distinctly by index and keeps unsupported policies blocked', async () => {
    const sameTopic = {
      ...blood,
      unresolved: [
        { topic: '多次献血', detail: '学期内多次献血，累计还是只计一次？', blocking: true },
        { topic: '多次献血', detail: '多次献血应归入哪个计分组？', blocking: true },
      ],
    }
    const mutuallyExclusive = {
      ...blood,
      title: '志愿服务互斥项',
      unresolved: [{ topic: '互斥', detail: '与优秀志愿者奖项是否互斥不可兼得？', blocking: true }],
    }
    const { db, run } = await harness('assist-policy-decisions-edge', () => ({
      object: { items: [sameTopic, mutuallyExclusive] },
    }))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* seed('assist-policy-decisions-edge', { empty: true })
            const service = yield* ItemProposalService
            const detail = yield* propose(f.admin, f.batchId, ARTICLE_4)
            const dupCand = detail.candidates[0]!
            const unsupCand = detail.candidates[1]!

            // Partial answer (only u-0, missing u-1) fails with zero writes
            const partial = yield* Effect.flip(
              service.adopt(f.admin, dupCand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
                policyDecisions: [
                  { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
                ],
              }),
            )
            // Answering both distinct index-bound questions succeeds
            const both = yield* service.adopt(f.admin, dupCand.id, {
              revision: 1,
              idempotencyKey: randomUUID(),
              item: bloodItem(f.moralGroupId),
              policyDecisions: [
                { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
                { questionId: 'u-1', kind: 'score-group', scoreGroupId: f.moralGroupId },
              ],
            })
            // Unsupported policy stays blocked even if caller supplies arbitrary decisions
            const unsupported = yield* Effect.flip(
              service.adopt(f.admin, unsupCand.id, {
                revision: 1,
                idempotencyKey: randomUUID(),
                item: bloodItem(f.moralGroupId),
                policyDecisions: [
                  { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
                ],
              }),
            )
            const prov = yield* service.provenance(f.admin, f.batchId, both.itemId)
            return { dupCand, unsupCand, partial, both, unsupported, prov }
          }),
        ),
      )

      expect(result.dupCand.policyQuestions.map((q) => ({ id: q.id, kind: q.kind }))).toEqual([
        { id: 'u-0', kind: 'entry-policy' },
        { id: 'u-1', kind: 'score-group' },
      ])
      expect(result.partial).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['unresolved-blocking'],
      })
      expect(result.prov.provenance?.policyDecisions).toEqual([
        { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
        {
          questionId: 'u-1',
          kind: 'score-group',
          scoreGroupId: result.prov.provenance?.confirmed?.scoreGroupId,
        },
      ])
      expect(result.unsupCand.level).toBe('blocked')
      expect(result.unsupCand.blockers).toEqual(['unresolved-blocking'])
      expect(result.unsupCand.policyQuestions[0]).toMatchObject({
        id: 'u-0',
        kind: 'unsupported',
        expressible: false,
      })
      expect(result.unsupported).toMatchObject({
        _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE',
        blockers: ['unresolved-blocking'],
      })
    } finally {
      await db.dispose()
    }
  })
})
