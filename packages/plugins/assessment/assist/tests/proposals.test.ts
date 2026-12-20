import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '@qualy/plugin-assessment/testkit'
import { fakeLlm, type FakeAnswer } from '@qualy/plugin-llm/testkit'
import type { GenerateObjectRequest } from '@qualy/plugin-llm/server'
import { finishRun } from '../src/server/db.ts'
import { ItemProposalService, ItemProposalWorker } from '../src/server/service.ts'
import { ITEM_PROPOSAL } from '../src/purposes.ts'
import { one, rows, seed, stackFor } from './support/stack.ts'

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
  unresolved: [],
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
  unresolved: [
    { topic: '兼任', detail: '身兼多职按最高职务计分，不累计', blocking: false },
    { topic: '裁量', detail: '工作极不负责者可不给予加分，须人工判断', blocking: true },
  ],
}

type Request = GenerateObjectRequest<unknown, Record<string, unknown>, unknown>

/** the text the request carried, whatever shape the prompt took */
const textOf = (request: Request) => JSON.stringify(request.prompt)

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
            const first = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: key,
            })
            const again = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: key,
            })
            const otherKey = yield* service.adopt(f.admin, candidate.id, {
              revision: candidate.revision,
              idempotencyKey: randomUUID(),
            })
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
            return { f, detail, candidate, first, again, otherKey, item, after, adoptions, audit }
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
      // the group the model named and the batch's own review route, chosen by the program
      expect(result.candidate).toMatchObject({
        level: 'adoptable',
        author: 'model',
        scoreGroupId: result.f.moralGroupId,
        policyItemId: result.f.existingItemId,
        blockers: [],
        issues: [],
      })
      expect(result.again.itemId).toBe(result.first.itemId)
      expect(result.otherKey.itemId).toBe(result.first.itemId)
      expect(result.adoptions).toHaveLength(1)
      expect(result.item).toMatchObject({ title: '无偿献血', status: 'draft', maxEntries: 1 })
      expect(result.item.currentRevision?.scoringConfig).toMatchObject({
        calculator: { ref: 'fixed@1', config: { value: '1' } },
        aggregator: { ref: 'sum@1' },
      })
      expect(result.after.candidates[0]).toMatchObject({
        level: 'adopted',
        adoption: { itemId: result.first.itemId },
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
              }),
            )
            const items = yield* (yield* Assessment).listItems(f.t, f.batchId, f.admin)
            return { candidate, refused, items }
          }),
        ),
      )
      expect(result.candidate.level).toBe('blocked')
      expect(result.candidate.blockers).toEqual(['needs-formula', 'unresolved-blocking'])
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
              }),
            )
            const adopted = yield* service.adopt(f.admin, candidate.id, {
              revision: revised.revision,
              idempotencyKey: randomUUID(),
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
})
