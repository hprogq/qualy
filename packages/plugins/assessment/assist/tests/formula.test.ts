import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { fakeLlm, type FakeAnswer } from '@qualy/plugin-llm/testkit'
import { FormulaCandidates } from '@qualy/plugin-assessment-formula/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { holdRun, renewLease } from '../src/server/db.ts'
import { ItemProposalWorker } from '../src/server/service.ts'
import { FORMULA_MAX_GENERATIONS, FormulaAssistService } from '../src/server/formula-service.ts'
import { FORMULA_CANDIDATE } from '../src/purposes.ts'
import { FORMULA_IMPORT } from '../src/formula-contract.ts'
import { one, rows, seed, stackFor } from './support/stack.ts'

// A formula reviewed or repaired for its author: the run reads the saved
// draft and its tests, the model answers with declarations and a run, the
// program writes the contract and the formula plugin tries every round, and
// only the author's adoption saves one - over the draft revision the run
// read, once, however often it is asked. Nobody but the author sees any of
// it, whatever else they may administer.

const CONTRACT = `  input: Schema.input({
    level: Schema.choice({ national: '国家级', city: '市级' }, { title: '竞赛级别' }),
    rank: Schema.integer({ minimum: 1, maximum: 6, title: '折算名次' }),
    scoreUnit: Schema.decimal({ minimum: '0.1', maximum: '0.1', maxScale: 1, title: '分值单位' }),
  }),
  output: Schema.scoreAmount({ maxScale: 2 }),`

const DECLARATIONS = 'const FIRST = { national: 30, city: 10 } as const'
const RIGHT =
  '(input, q) => q.decimal.mulInteger(input.scoreUnit, FIRST[input.level] - 2 * (input.rank - 1))'
const STEEP =
  '(input, q) => q.decimal.mulInteger(input.scoreUnit, FIRST[input.level] - 3 * (input.rank - 1))'
const UNTYPED = '(input) => 3'

const formula = (run: string) => `${FORMULA_IMPORT}

${DECLARATIONS}

export default defineFormula({
${CONTRACT}
  run: ${run},
})
`

const TESTS = [
  { name: '国家级第一名', input: { level: 'national', rank: 1, scoreUnit: '0.1' }, expected: '3' },
  {
    name: '国家级第二名',
    input: { level: 'national', rank: 2, scoreUnit: '0.1' },
    expected: '2.8',
  },
  { name: '市级第三名', input: { level: 'city', rank: 3, scoreUnit: '0.1' }, expected: '0.6' },
]

const answer = (run: string, extra: Record<string, unknown> = {}): FakeAnswer => ({
  object: {
    declarations: DECLARATIONS,
    run,
    suggestedCases: [],
    excluded: [],
    pending: [],
    ...extra,
  },
})

const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

type Script = (index: number) => FakeAnswer

const harness = async (name: string, script: Script) => {
  const db = await createTestContext(name)
  const llm = fakeLlm((_request, index) => script(index))
  const layer = stackFor(db.url, llm)
  const run = <A, E>(effect: Effect.Effect<A, E, any>) =>
    Effect.runPromiseExit(Effect.provide(effect, layer) as Effect.Effect<A, unknown>)
  return { db, llm, run }
}

/** two people who may write formulas, and a formula of the first one's with a steep draft */
const authored = (slug: string, draft = formula(STEEP)) =>
  Effect.gen(function* () {
    const f = yield* seed(slug)
    const role = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status)
        values (${f.t}, 'formula-author', 'Formula author', 'tenant', 'active') returning id`),
    ).id
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${f.t}, ${role}, p.id from permissions p where p.code = 'assessment.formula.author'`)
    const person = (name: string) =>
      Effect.gen(function* () {
        const id = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            select tenant_id, ${name}, user_type_id, primary_org_node_id from users
            where id = ${f.admin.userId} returning id`),
        ).id
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id) values (${f.t}, ${id}, ${role})`)
        return { tenantId: f.t, userId: id, sessionId: 's' } satisfies Principal
      })
    const author = yield* person('Author')
    const other = yield* person('Other author')
    const functionId = one<{ id: string }>(
      yield* runSql(sql`
        insert into assessment_formula_functions
          (tenant_id, name, draft_source_ts, draft_tests, created_by, updated_by)
        values (${f.t}, '学术竞赛', ${draft}, ${JSON.stringify(TESTS)}::jsonb,
          ${author.userId}, ${author.userId})
        returning id`),
    ).id
    return { ...f, author, other, functionId }
  })

describe.runIf(postgresAvailable)('a formula reviewed for its author', () => {
  it('repairs the draft on what came back, and saves only what the author adopts, once', async () => {
    // a type error first, then the right formula once told what the compiler said
    const { db, llm, run } = await harness('assist-formula-repair', (index) =>
      answer(index === 0 ? UNTYPED : RIGHT, {
        pending: [{ kind: 'assumption', about: '第七名以后', detail: '契约只到第六名' }],
      }),
    )
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-repair')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, { mode: 'review' })
            yield* (yield* ItemProposalWorker).drain
            const detail = yield* service.run(f.author, started.id)
            const last = detail.rounds.at(-1)!
            const key = randomUUID()
            const adopted = yield* service.adopt(f.author, last.id, { idempotencyKey: key })
            const again = yield* service.adopt(f.author, last.id, { idempotencyKey: key })
            const draft = yield* (yield* FormulaCandidates).readDraft(f.functionId, f.author)
            const listed = yield* service.overview(f.author, f.functionId, {})
            return { detail, adopted, again, draft, listed }
          }),
        ),
      )
      const [first, second] = result.detail.rounds
      expect(result.detail.rounds).toHaveLength(2)
      expect(first).toMatchObject({
        generation: 1,
        adoptable: false,
        verdict: { compiled: false, feedback: { kind: 'refused' } },
      })
      expect(second).toMatchObject({
        generation: 2,
        adoptable: true,
        verdict: { compiled: true, contractKept: true, regressionPassed: true, confirmedPassed: 3 },
        pending: [{ kind: 'assumption', about: '第七名以后' }],
      })
      // the program wrote the contract; the model only the declarations and the run
      expect(second!.source).toBe(formula(RIGHT))
      expect(result.detail.request).toMatchObject({ baseSource: formula(STEEP), confirmed: TESTS })
      expect(result.detail.run).toMatchObject({ status: 'succeeded', baseDraftRevision: 1 })
      expect(result.detail.run.steps.map((step) => step.code)).toEqual([
        'queued',
        'generate',
        'generate',
        'end-passed',
      ])
      // the first request asked for a review of the steep draft and its failed cases;
      // the second carried the compiler's words about the first answer
      expect(llm.requests).toHaveLength(2)
      expect(llm.requests.map((request) => request.purpose)).toEqual([
        FORMULA_CANDIDATE,
        FORMULA_CANDIDATE,
      ])
      expect(JSON.stringify(llm.requests[0]!.prompt)).toContain('国家级第二名')
      expect(JSON.stringify(llm.requests[1]!.prompt)).toContain('类型检查失败')
      expect(result.adopted).toEqual({ draftRevision: 2 })
      expect(result.again).toEqual({ draftRevision: 2 })
      expect(result.draft).toMatchObject({ draftRevision: 2, draftSourceTs: formula(RIGHT) })
      expect(result.listed.items.map((item) => item.id)).toEqual([result.detail.run.id])
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('shows nothing of it to anybody but its author, whatever else they administer', async () => {
    const { db, run } = await harness('assist-formula-owner', () => answer(RIGHT))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-owner')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, { mode: 'review' })
            yield* (yield* ItemProposalWorker).drain
            const detail = yield* service.run(f.author, started.id)
            const round = detail.rounds[0]!.id
            const refusals = []
            // another author, and the tenant's administrator who holds every permission
            for (const who of [f.other, f.admin]) {
              refusals.push(
                yield* Effect.flip(service.run(who, started.id)),
                yield* Effect.flip(service.adopt(who, round, { idempotencyKey: randomUUID() })),
                yield* Effect.flip(service.overview(who, f.functionId, {})),
                yield* Effect.flip(service.start(who, f.functionId, { mode: 'review' })),
              )
            }
            return refusals.map((one) => one._tag)
          }),
        ),
      )
      expect(result).toEqual([
        'ASSIST_RUN_NOT_FOUND',
        'ASSIST_FORMULA_ROUND_NOT_FOUND',
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
        'ASSIST_RUN_NOT_FOUND',
        'ASSIST_FORMULA_ROUND_NOT_FOUND',
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
      ])
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('will not save over a draft saved after the run read it', async () => {
    const { db, run } = await harness('assist-formula-moved', () => answer(RIGHT))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-moved')
            const service = yield* FormulaAssistService
            const candidates = yield* FormulaCandidates
            const started = yield* service.start(f.author, f.functionId, { mode: 'review' })
            yield* (yield* ItemProposalWorker).drain
            const detail = yield* service.run(f.author, started.id)
            // the author kept working in the editor meanwhile
            yield* candidates.saveDraft(
              f.functionId,
              { expectedDraftRevision: 1, sourceTs: `${formula(STEEP)}// 作者自己的修改\n` },
              f.author,
            )
            const moved = yield* Effect.flip(
              service.adopt(f.author, detail.rounds[0]!.id, { idempotencyKey: randomUUID() }),
            )
            const draft = yield* candidates.readDraft(f.functionId, f.author)
            return { moved, draft }
          }),
        ),
      )
      expect(result.moved).toMatchObject({ _tag: 'ASSIST_FORMULA_DRAFT_MOVED', draftRevision: 2 })
      expect(result.draft.draftSourceTs).toBe(`${formula(STEEP)}// 作者自己的修改\n`)
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('asks for a change only when told what change, and keeps the contract it read', async () => {
    const { db, llm, run } = await harness('assist-formula-revise', () => answer(RIGHT))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-revise', formula(RIGHT))
            const service = yield* FormulaAssistService
            const missing = yield* Effect.flip(
              service.start(f.author, f.functionId, { mode: 'revise', instruction: '  ' }),
            )
            const started = yield* service.start(f.author, f.functionId, {
              mode: 'revise',
              instruction: '市级改为每名递减 0.1 分',
            })
            yield* (yield* ItemProposalWorker).drain
            return { missing, detail: yield* service.run(f.author, started.id) }
          }),
        ),
      )
      expect(result.missing).toMatchObject({ reason: 'instruction-missing' })
      // a draft that already passes is still put to the model once: the change was asked for
      expect(llm.requests).toHaveLength(1)
      expect(JSON.stringify(llm.requests[0]!.prompt)).toContain('市级改为每名递减 0.1 分')
      expect(result.detail.rounds).toHaveLength(1)
      expect(result.detail.run.steps.at(-1)!.code).toBe('end-passed')
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('writes a new formula from a contract its author settled, and saves the cases with it', async () => {
    const proposal = {
      scope: '计算单条学术竞赛获奖的得分',
      contract: {
        parameters: [
          {
            name: 'level',
            kind: 'choice',
            title: '竞赛级别',
            description: '',
            options: [
              { key: 'national', label: '国家级' },
              { key: 'city', label: '市级' },
            ],
            minimum: null,
            maximum: null,
            maxScale: null,
          },
          {
            name: 'rank',
            kind: 'integer',
            title: '折算名次',
            description: '',
            options: [],
            minimum: '1',
            maximum: '6',
            maxScale: null,
          },
          {
            name: 'scoreUnit',
            kind: 'decimal',
            title: '分值单位',
            description: '',
            options: [],
            minimum: '0.1',
            maximum: '0.1',
            maxScale: 1,
          },
        ],
        outputMaxScale: 2,
      },
      suggestedCases: [
        {
          name: '国家级第二名',
          values: [
            { parameter: 'level', value: 'national' },
            { parameter: 'rank', value: '2' },
            { parameter: 'scoreUnit', value: '0.1' },
          ],
          expected: '2.8',
        },
      ],
      excluded: [{ rule: '同一活动只计最高分。', handledBy: 'aggregation', reason: '多条申报' }],
      pending: [],
    }
    const { db, llm, run } = await harness('assist-formula-generate', (index) =>
      index === 0 ? { object: proposal } : answer(RIGHT),
    )
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-generate', '')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const noRule = yield* Effect.flip(
              service.start(f.author, f.functionId, { mode: 'propose' }),
            )
            const proposing = yield* service.start(f.author, f.functionId, {
              mode: 'propose',
              rule: '第一名国家级加 3 分，市级加 1 分，第二名至最后一名的加分递减 0.2 分。',
            })
            yield* worker.drain
            const proposed = yield* service.run(f.author, proposing.id)
            const settled = proposed.proposal!
            const broken = yield* Effect.flip(
              service.start(f.author, f.functionId, {
                mode: 'generate',
                contract: {
                  ...settled.contract,
                  parameters: [settled.contract.parameters[0]!, settled.contract.parameters[0]!],
                },
                cases: [],
              }),
            )
            const generating = yield* service.start(f.author, f.functionId, {
              mode: 'generate',
              instruction: settled.scope,
              rule: '第一名国家级加 3 分，市级加 1 分，第二名至最后一名的加分递减 0.2 分。',
              contract: settled.contract,
              cases: settled.suggestedCases,
            })
            yield* worker.drain
            const generated = yield* service.run(f.author, generating.id)
            yield* service.adopt(f.author, generated.rounds[0]!.id, {
              idempotencyKey: randomUUID(),
            })
            const draft = yield* (yield* FormulaCandidates).readDraft(f.functionId, f.author)
            return { noRule, proposed, broken, generated, draft }
          }),
        ),
      )
      expect(result.noRule).toMatchObject({ reason: 'rule-missing' })
      expect(result.proposed.run).toMatchObject({ mode: 'propose', status: 'succeeded' })
      expect(result.proposed.proposal?.scope).toBe('计算单条学术竞赛获奖的得分')
      expect(result.broken).toMatchObject({
        _tag: 'ASSIST_FORMULA_CONTRACT_INVALID',
        problems: [{ parameter: 'level', reason: 'duplicate-name' }],
      })
      // the first answer was asked for from the rule, not as a repair of the empty draft
      expect(JSON.stringify(llm.requests[1]!.prompt)).not.toContain('上一次的源码')
      expect(result.generated.rounds).toHaveLength(1)
      expect(result.generated.rounds[0]).toMatchObject({
        adoptable: true,
        verdict: { regressionPassed: true, confirmedPassed: 1, confirmedCount: 1 },
      })
      // the program wrote the contract from what was settled
      expect(result.generated.rounds[0]!.source).toBe(formula(RIGHT))
      expect(result.draft.draftSourceTs).toBe(formula(RIGHT))
      expect(result.draft.draftTests).toEqual([
        {
          name: '国家级第二名',
          input: { level: 'national', rank: 2, scoreUnit: '0.1' },
          expected: '2.8',
        },
      ])
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('calls a new formula without confirmed cases unchecked, and asks only once', async () => {
    const { db, llm, run } = await harness('assist-formula-unchecked', () =>
      answer('(input) => input.value', { declarations: '' }),
    )
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-unchecked', '')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              mode: 'generate',
              contract: {
                parameters: [
                  {
                    name: 'value',
                    kind: 'decimal',
                    title: '分值',
                    description: '',
                    options: [],
                    minimum: '0',
                    maximum: '10',
                    maxScale: 2,
                  },
                ],
                outputMaxScale: 2,
              },
              cases: [],
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      // nothing confirmed: nothing to repair against, so nothing more is asked
      expect(llm.requests).toHaveLength(1)
      expect(result.rounds[0]).toMatchObject({
        adoptable: true,
        verdict: { compiled: true, contractKept: true, regressionPassed: false, confirmedCount: 0 },
      })
      expect(result.run.steps.at(-1)!.code).toBe('end-nothing-to-say')
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('keeps a lease, and writes under it, only while it is still the holder', async () => {
    const { db, run } = await harness('assist-formula-lease', () => answer(RIGHT))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-lease')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, { mode: 'review' })
            // taken by a second worker after the first one's lease ran out
            yield* runSql(sql`
              update assist_runs set status = 'running', lease_generation = 2,
                lease_expires_at = now() + interval '1 minute'
              where id = ${started.id}`)
            const now = new Date()
            const late = {
              renew: yield* renewLease({
                runId: started.id,
                leaseGeneration: 1,
                now,
                leaseMs: 300_000,
              }),
              hold: yield* holdRun({ runId: started.id, leaseGeneration: 1, now }),
            }
            const current = {
              renew: yield* renewLease({
                runId: started.id,
                leaseGeneration: 2,
                now,
                leaseMs: 300_000,
              }),
              hold: yield* holdRun({ runId: started.id, leaseGeneration: 2, now }),
            }
            const until = one<{ lease_expires_at: string }>(
              yield* runSql(sql`select lease_expires_at from assist_runs where id = ${started.id}`),
            ).lease_expires_at
            return { late, current, until }
          }),
        ),
      )
      expect(result.late).toEqual({ renew: false, hold: false })
      expect(result.current).toEqual({ renew: true, hold: true })
      expect(new Date(result.until).getTime()).toBeGreaterThan(Date.now() + 4 * 60_000)
    } finally {
      await db.dispose()
    }
  }, 180_000)

  it('stops when an answer repeats the source, and a restarted run gets no fresh budget', async () => {
    // the steep formula back, every time
    const { db, llm, run } = await harness('assist-formula-budget', () => answer(STEEP))
    try {
      const result = ok(
        await run(
          Effect.gen(function* () {
            const f = yield* authored('assist-formula-budget')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const started = yield* service.start(f.author, f.functionId, { mode: 'review' })
            yield* worker.drain
            const repeated = yield* service.run(f.author, started.id)
            // as though its worker was lost after spending every generation:
            // taken again, it asks for nothing more
            for (const later of [10, 20]) {
              yield* runSql(sql`
                insert into assist_run_steps (tenant_id, run_id, seq, code, at)
                select tenant_id, run_id, seq + ${later}, 'generate', at from assist_run_steps
                where run_id = ${started.id} and code = 'generate' and seq < 10`)
            }
            yield* runSql(sql`
              update assist_runs set status = 'queued', finished_at = null, expires_at = null
              where id = ${started.id}`)
            const asked = llm.requests.length
            yield* worker.drain
            const steps = rows<{ code: string }>(
              yield* runSql(sql`
                select code from assist_run_steps where run_id = ${started.id} order by seq`),
            ).map((row) => row.code)
            return { repeated, asked, steps }
          }),
        ),
      )
      expect(result.repeated.rounds).toHaveLength(1)
      expect(result.repeated.run.steps.at(-1)!.code).toBe('end-no-progress')
      expect(result.asked).toBe(1)
      expect(llm.requests).toHaveLength(1)
      expect(result.steps.filter((code) => code === 'generate')).toHaveLength(
        FORMULA_MAX_GENERATIONS,
      )
      expect(result.steps.at(-1)).toBe('end-budget')
    } finally {
      await db.dispose()
    }
  }, 180_000)
})
