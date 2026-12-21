import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { fakeLlm, type FakeAnswer } from '@qualy/plugin-llm/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { holdRun, renewLease } from '../src/server/db.ts'
import { ItemProposalWorker } from '../src/server/service.ts'
import { FormulaAssistService } from '../src/server/formula-service.ts'
import { CONVERSATION_MOST } from '../src/formula-limits.ts'
import { FORMULA_MAX_GENERATIONS } from '../src/server/formula-worker.ts'
import { FORMULA_CANDIDATE } from '../src/purposes.ts'
import { FORMULA_IMPORT } from '../src/formula-contract.ts'
import { one, rows, seed, stackFor } from './support/stack.ts'

// A formula checked, changed or written for its author, against the real
// compiler and evaluator and a scripted model. What the author asked for is
// what is judged: the old formula handed back is no change; an expectation
// the author wrote stands until somebody changes it, and the model may only
// propose that; a case that never fitted spends no repair; a candidate goes
// on into another run without anything being saved; and nobody but the
// author sees any of it.

const contract = (
  options: string,
  rank = "rank: Schema.integer({ minimum: 1, maximum: 6, title: '折算名次' })",
) => `  input: Schema.input({
    level: Schema.choice({ ${options} }, { title: '竞赛级别' }),
    ${rank},
    scoreUnit: Schema.decimal({ minimum: '0.1', maximum: '0.1', maxScale: 1, title: '分值单位' }),
  }),
  output: Schema.scoreAmount({ maxScale: 2 }),`

/** the competition formula, a city place dropping `cityStep` tenths */
const formula = (
  cityStep: number,
  over: { options?: string; rank?: string; read?: string } = {},
) => `${FORMULA_IMPORT}

// 第一名的分值，以十分之一分计
const FIRST = { national: 30, city: 10${over.options?.includes('province') ? ', province: 20' : ''} } as const
const STEP = { national: 2, city: ${cityStep}${over.options?.includes('province') ? ', province: 2' : ''} } as const

export default defineFormula({
${contract(over.options ?? "national: '国家级', city: '市级'", over.rank)}
  run: (input, q) =>
    q.decimal.mulInteger(input.scoreUnit, FIRST[input.level] - STEP[input.level] * (${over.read ?? 'input.rank'} - 1)),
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

const answer = (sourceTs: string, extra: Record<string, unknown> = {}): FakeAnswer => ({
  object: {
    asked: 'rule',
    summary: '按要求处理。',
    sourceTs,
    edits: [],
    inputChecks: [],
    caseChanges: [],
    newCases: [],
    pending: [],
    excluded: [],
    ...extra,
  },
})

/** a question an answer leaves, with one other way it could go */
const seventhAndOn = (option: string) => ({
  pending: [
    { kind: 'assumption', about: '第七名以后', detail: '暂按零分处理。', options: [option] },
  ],
})

const adjustThird = {
  caseChanges: [
    { case: 2, kind: 'adjust', input: [], expected: '0.8', reason: '市级每名改为递减 0.1 分' },
  ],
}

const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

const harness = async (name: string, script: (index: number) => FakeAnswer) => {
  const db = await createTestContext(name)
  const llm = fakeLlm((_request, index) => script(index))
  const layer = stackFor(db.url, llm)
  const run = <A, E>(effect: Effect.Effect<A, E, any>) =>
    Effect.runPromiseExit(Effect.provide(effect, layer) as Effect.Effect<A, unknown>)
  return { db, llm, run, prompt: (index: number) => JSON.stringify(llm.requests[index]!.prompt) }
}

/** two people who may write formulas, and a formula of the first one's */
const authored = (slug: string) =>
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
        values (${f.t}, '学术竞赛', ${formula(2)}, ${JSON.stringify(TESTS)}::jsonb,
          ${author.userId}, ${author.userId})
        returning id`),
    ).id
    return { ...f, author, other, functionId }
  })

/** what the editor holds: the saved formula unless a test says otherwise */
const editor = (over: { source?: string; tests?: readonly unknown[] } = {}) => ({
  kind: 'editor' as const,
  source: over.source ?? formula(2),
  tests: (over.tests ?? TESTS) as typeof TESTS,
  draftRevision: 1,
})

const CHANGE = '市级改为每名递减 0.1 分'

describe.runIf(postgresAvailable)('a formula changed for its author', () => {
  it('repairs a permissive pattern against the latest long source, keeping rejection checks out of scoring', async () => {
    const oldPattern = '^[A-Z]{2}-[0-9]{4}$'
    const text = (pattern: string) =>
      ' // retained example comment\n'.repeat(470) +
      formula(2, {
        rank:
          "rank: Schema.integer({ minimum: 1, maximum: 6 }), referenceCode: Schema.text({ minLength: 6, maxLength: 7, pattern: '" +
          pattern +
          "' })",
      })
    const inputChecks = ['3EDA5P', '123456', 'ABCDEF', '3eDA5P', 'AB12345', 'a'].map(
      (value, index) => ({ parameter: 'referenceCode', value, valid: index < 3 }),
    )
    const t = await harness('assist-edit-input-checks', (index) =>
      answer('', {
        edits: [
          index === 0
            ? { before: oldPattern, after: '[A-Z0-9]+' }
            : { before: '[A-Z0-9]+', after: '^[A-Z0-9]{6}$' },
        ],
        inputChecks: index === 0 ? inputChecks : [],
        caseChanges: [
          {
            case: 0,
            kind: 'migrate',
            input: [{ parameter: 'referenceCode', value: '3EDA5P' }],
            expected: null,
            reason: '更新编号',
          },
        ],
      }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-input-checks')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '认定编号为六位数字或大写字母，允许纯数字或纯字母',
              base: editor({
                source: text(oldPattern),
                tests: [{ ...TESTS[0], input: { ...TESTS[0]!.input, referenceCode: 'CP-2026' } }],
              }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.run.steps.at(-1)?.code).toBe('end-ready')
      expect(result.rounds).toHaveLength(2)
      const [first, second] = result.rounds
      expect(first!.source).toBe(text('[A-Z0-9]+'))
      expect(first!.verdict?.inputChecks?.filter((c) => !c.passed).map((c) => c.value)).toEqual([
        '3eDA5P',
        'AB12345',
      ])
      expect(first!.problems.map((p) => p.kind)).toEqual(['input-checks'])
      expect(t.prompt(1)).toContain('应拒绝，实际允许')
      expect(t.prompt(1).match(/retained example comment/g)).toHaveLength(470)
      expect(second!.source).toBe(text('^[A-Z0-9]{6}$'))
      expect(second!.verdict?.inputChecks?.map((c) => c.passed)).toEqual([
        true,
        true,
        true,
        true,
        true,
        true,
      ])
      expect(second!.cases).toHaveLength(1)
      expect(second!.cases[0]?.result?.passed).toBe(true)
      expect(second!.examples).toHaveLength(1)
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it.each(['bad-anchor', 'invalid-output'])(
    'asks once for a full answer after %s without creating a broken round',
    async (kind) => {
      const name = 'assist-edit-' + kind
      const t = await harness(name, (index) =>
        index === 0
          ? kind === 'bad-anchor'
            ? answer('', { edits: [{ before: 'city', after: 'unknown' }] })
            : { invalid: 'partial output' }
          : answer(formula(1), adjustThird),
      )
      try {
        const result = ok(
          await t.run(
            Effect.gen(function* () {
              const f = yield* authored(name)
              const service = yield* FormulaAssistService
              const started = yield* service.start(f.author, f.functionId, {
                intent: 'change',
                instruction: CHANGE,
                base: editor(),
              })
              yield* (yield* ItemProposalWorker).drain
              return yield* service.run(f.author, started.id)
            }),
          ),
        )
        expect(result.run.steps.map((s) => s.code)).toEqual([
          'queued',
          'generate',
          'retry-full',
          'generate',
          'end-ready',
        ])
        expect(t.prompt(1)).toContain('交回完整模块')
        expect(t.prompt(1)).not.toContain('partial output')
        expect(result.rounds.map((r) => r.source)).toEqual([formula(1)])
      } finally {
        await t.db.dispose()
      }
    },
    180_000,
  )

  it('keeps the last compiled candidate when both a repair and its full fallback fail', async () => {
    const name = 'assist-edit-no-repair'
    const t = await harness(name, (index) =>
      index === 0 ? answer(formula(1)) : { invalid: 'incomplete' },
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored(name)
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(t.llm.requests).toHaveLength(FORMULA_MAX_GENERATIONS)
      expect(result.run.errorCode).toBe('output-invalid')
      expect(result.run.steps.map((s) => s.code)).toEqual([
        'queued',
        'generate',
        'generate',
        'retry-full',
        'generate',
        'end-interrupted',
      ])
      expect(result.rounds.map((r) => r.source)).toEqual([formula(1)])
      expect(result.rounds[0]?.verdict?.ready).toBe(false)
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('does not take the old formula handed back for the change that was asked', async () => {
    const t = await harness('assist-edit-unchanged', () => answer(formula(2)))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-unchanged')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds[0]!.verdict).toMatchObject({ changed: false, ready: false })
      // told it changed nothing, it changed nothing again: the run stops there
      expect(t.llm.requests).toHaveLength(2)
      expect(t.prompt(1)).toContain('没有落实作者的要求')
      expect(result.run.steps.at(-1)!.code).toBe('end-no-progress')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('does not take a reflowed copy of the old formula for a change either', async () => {
    // the old source with a blank line added and a line indented: nothing it computes moved
    const reflowed = `${formula(2).replace('export default', '\n  export default')}\n`
    const t = await harness('assist-edit-reflowed', () => answer(reflowed))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-reflowed')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds[0]!.source).not.toBe(formula(2))
      expect(result.rounds[0]!.verdict).toMatchObject({ changed: false, ready: false })
      expect(t.prompt(1)).toContain('没有落实作者的要求')
      expect(result.run.steps.at(-1)!.code).toBe('end-no-progress')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('takes examples changed as done when only examples were asked for, at the first answer', async () => {
    const FIRST_CITY = {
      name: '市级第一名',
      values: [
        { parameter: 'level', value: 'city' },
        { parameter: 'rank', value: '1' },
        { parameter: 'scoreUnit', value: '0.1' },
      ],
      expected: '1',
      reason: '覆盖市级第一名',
    }
    const t = await harness('assist-edit-examples', () =>
      answer(formula(2), { asked: 'examples', newCases: [FIRST_CITY] }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-examples')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '不要改动源码，帮我加一个市级第一名的示例',
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(t.llm.requests).toHaveLength(1)
      expect(result.rounds[0]).toMatchObject({
        asked: 'examples',
        verdict: { changed: false, examplesChanged: true, ready: true },
      })
      expect(result.run.steps.at(-1)!.code).toBe('end-ready')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('does not take a check that removes the example its formula gets wrong as the formula being right', async () => {
    // the author says the third place comes to 0.8; the formula makes 0.6
    const tests = TESTS.map((one) =>
      one.name === '市级第三名' ? { ...one, expected: '0.8' } : one,
    )
    const t = await harness('assist-check-remove', () =>
      answer(formula(2), {
        caseChanges: [
          { case: 2, kind: 'remove', input: [], expected: null, reason: '这条示例的应得有误' },
        ],
      }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-check-remove')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'check',
              base: editor({ tests }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      // the model said what it thinks: one answer, and the author decides
      expect(t.llm.requests).toHaveLength(1)
      expect(result.rounds[0]!.verdict).toMatchObject({
        ready: false,
        disputed: [{ name: '市级第三名', expected: '0.8', got: '算得 0.6' }],
      })
      expect(result.run.steps.at(-1)!.code).toBe('end-for-author')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('holds the code to a result out of the output’s bounds, and never asks to migrate the case for it', async () => {
    // at most one point, and the city's first place is worth ten tenths of
    // it: the third place, at two tenths a place, should be 0.6 - the code
    // adds where it should take away
    const capped = (step: string) =>
      formula(2)
        .replace(
          'output: Schema.scoreAmount({ maxScale: 2 })',
          "output: Schema.scoreAmount({ maxScale: 2, maximum: '1' })",
        )
        .replace('FIRST[input.level] - STEP[input.level] * (input.rank - 1)', step)
    const wrong = capped('FIRST[input.level] + STEP[input.level] * (input.rank - 1) * 4')
    const tests = [
      { name: '市级第三名', input: { level: 'city', rank: 3, scoreUnit: '0.1' }, expected: '0.6' },
    ]
    const t = await harness('assist-check-output', () => answer(wrong))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-check-output')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'check',
              base: editor({ source: wrong, tests }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      // the case fitted all along: the code is what is wrong
      expect(result.request.cases[0]!.fits).toBe(true)
      expect(result.rounds[0]!.verdict).toMatchObject({
        ready: false,
        invalidCases: [],
        unfitCases: [],
        authorFailures: [{ name: '市级第三名', expected: '0.6' }],
      })
      expect(t.prompt(1)).toContain('算出的结果不符合输出约束')
      expect(t.prompt(1)).not.toContain('需要迁移')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('does not take a space added between symbols for the change that was asked', async () => {
    const spaced = formula(2).replace('city: 2 }', 'city:   2 }')
    const t = await harness('assist-edit-spaced', () => answer(spaced))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-spaced')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds[0]!.source).not.toBe(formula(2))
      expect(result.rounds[0]!.verdict).toMatchObject({ changed: false, ready: false })
      expect(t.prompt(1)).toContain('没有落实作者的要求')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('goes on while the cases move, though the code stays the same', async () => {
    const move = (rank: string, expected: string) => ({
      caseChanges: [
        {
          case: 2,
          kind: 'migrate',
          input: [{ parameter: 'rank', value: rank }],
          expected,
          reason: '换一个名次核对递减',
        },
      ],
    })
    const t = await harness('assist-edit-moving', (index) =>
      answer(
        formula(1),
        index === 0 ? move('7', '0.7') : index === 1 ? move('3', '0.7') : move('3', '0.8'),
      ),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-moving')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      // an input out of range, then a sum the code disagrees with, then right: three answers
      expect(t.llm.requests).toHaveLength(3)
      expect(t.prompt(2)).toContain('你上一份候选对用例的处理')
      expect(result.run.steps.at(-1)!.code).toBe('end-ready')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('says a check of a formula that never compiled had no parameters to keep, rather than that it kept them', async () => {
    const broken = formula(2).replace('input.rank', 'input.place')
    const t = await harness('assist-check-unknown', () => answer(formula(2)))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-check-unknown')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'check',
              base: editor({ source: broken }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds[0]).toMatchObject({
        contractKept: null,
        contractBasis: null,
        verdict: { contractKept: null, ready: true },
      })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it("applies the change, and carries the new expectation as the model's for the author to confirm", async () => {
    const t = await harness('assist-edit-step', () => answer(formula(1), adjustThird))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-step')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(t.llm.requests).toHaveLength(1)
      expect(t.llm.requests[0]!.purpose).toBe(FORMULA_CANDIDATE)
      expect(t.prompt(0)).toContain(CHANGE)
      expect(t.prompt(0)).not.toContain('原样交回')
      const [round] = result.rounds
      expect(round).toMatchObject({
        stage: 'compiled',
        source: formula(1),
        contractChanges: [],
        verdict: { changed: true, ready: true, authorFailures: [], forAuthor: 1 },
      })
      expect(
        round!.cases.map((one) => [
          one.name,
          one.expected,
          one.origin,
          one.change,
          one.result?.actual,
        ]),
      ).toEqual([
        ['国家级第一名', '3', 'author', 'keep', '3'],
        ['国家级第二名', '2.8', 'author', 'keep', '2.8'],
        ['市级第三名', '0.8', 'model', 'adjust', '0.8'],
      ])
      expect(result.request.before.map((one) => one?.actual)).toEqual(['3', '2.8', '0.6'])
      expect(result.run.steps.at(-1)!.code).toBe('end-ready')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it("asks a repair against the author's old expectation, telling the model it may propose the new one", async () => {
    // right the first time, without saying the third place now comes to 0.8
    const t = await harness('assist-edit-propose', (index) =>
      index === 0 ? answer(formula(1)) : answer(formula(1), adjustThird),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-propose')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds[0]!.verdict?.authorFailures).toEqual([
        { name: '市级第三名', expected: '0.6', got: '算得 0.8' },
      ])
      expect(t.prompt(1)).toContain('除非你在 caseChanges 中说明理由提议调整')
      // the code was not put back: the second round keeps it and proposes the expectation
      expect(result.rounds[1]).toMatchObject({ source: formula(1), verdict: { ready: true } })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('names a rejected choice from the contract it belonged to', async () => {
    const source = formula(2, { options: "national: '国家级', province: '省级', city: '市级'" })
    const t = await harness('assist-removed-option', () =>
      answer(formula(2), {
        inputChecks: [{ parameter: 'level', value: 'province', valid: false }],
      }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-removed-option')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '移除省级',
              base: editor({ source }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds[0]!.verdict?.inputChecks?.[0]).toMatchObject({
        passed: true,
        accepted: false,
        display: { default: { name: '竞赛级别', value: '省级' } },
      })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('moves the contract when asked, reads every change off the compilers, and migrates cases', async () => {
    const PROVINCE = "national: '国家级', province: '省级', city: '市级'"
    const PLACE = "place: Schema.integer({ minimum: 1, maximum: 8, title: '折算名次' })"
    const changed = formula(2, { options: PROVINCE, rank: PLACE, read: 'input.place' })
    const migrate = (case_: number, place: string) => ({
      case: case_,
      kind: 'migrate',
      input: [{ parameter: 'place', value: place }],
      expected: null,
      reason: '名次参数改名为 place',
    })
    const t = await harness('assist-edit-contract', (index) =>
      index === 0
        ? answer(changed)
        : answer(changed, {
            inputChecks: [{ parameter: 'level', value: 'province', valid: true }],
            caseChanges: [migrate(0, '1'), migrate(1, '2'), migrate(2, '3')],
            newCases: [
              {
                name: '省级第八名',
                values: [
                  { parameter: 'level', value: 'province' },
                  { parameter: 'place', value: '8' },
                  { parameter: 'scoreUnit', value: '0.1' },
                ],
                expected: '0.6',
                reason: '新增的省级与放宽的名次',
              },
            ],
          }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-contract')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '增加省级，名次放宽到第 8 名，参数名改为 place',
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      // the kept cases no longer fit: a migration is asked for, not a code repair
      expect(result.rounds[0]!.verdict?.invalidCases).toHaveLength(3)
      expect(t.prompt(1)).toContain('需要迁移')
      const last = result.rounds[1]!
      expect(last.verdict).toMatchObject({ ready: true, invalidCases: [] })
      expect(last.verdict?.inputChecks?.[0]?.display?.['default']).toEqual({
        name: '竞赛级别',
        value: '省级',
      })
      expect(last.contractChanges).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'parameter-added', parameter: 'place' }),
          expect.objectContaining({ kind: 'parameter-removed', parameter: 'rank' }),
          expect.objectContaining({ kind: 'parameter-changed', parameter: 'level' }),
        ]),
      )
      expect(
        last.cases.map((one) => [one.change, one.origin, one.input, one.result?.passed]),
      ).toEqual([
        ['migrate', 'model', { level: 'national', place: 1, scoreUnit: '0.1' }, true],
        ['migrate', 'model', { level: 'national', place: 2, scoreUnit: '0.1' }, true],
        ['migrate', 'model', { level: 'city', place: 3, scoreUnit: '0.1' }, true],
        ['new', 'model', { level: 'province', place: 8, scoreUnit: '0.1' }, true],
      ])
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('spends nothing on cases that only show a result or never fitted, and keeps the contract when checking', async () => {
    const t = await harness('assist-edit-check', (index) =>
      index === 0
        ? answer(formula(2, { options: "national: '国家级', city: '地市级'" }))
        : answer(formula(2), { summary: '公式与规则一致。' }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-check')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'check',
              base: editor({
                tests: [
                  ...TESTS,
                  {
                    name: '只看结果',
                    input: { level: 'city', rank: 2, scoreUnit: '0.1' },
                    expected: '',
                  },
                  {
                    name: '第十一名',
                    input: { level: 'city', rank: 11, scoreUnit: '0.1' },
                    expected: '0',
                  },
                ],
              }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.request.cases.map((one) => [one.name, one.expected, one.fits])).toEqual([
        ['国家级第一名', '3', true],
        ['国家级第二名', '2.8', true],
        ['市级第三名', '0.6', true],
        ['只看结果', null, true],
        ['第十一名', '0', false],
      ])
      // a relabelled option is a changed contract, which a check does not make
      expect(result.rounds[0]!.verdict).toMatchObject({ contractKept: false, ready: false })
      expect(t.prompt(1)).toContain('复核不应改变参数')
      // the sound formula handed back is a finished check; the case that never fitted is the author's
      expect(result.rounds[1]!.verdict).toMatchObject({
        contractKept: true,
        ready: true,
        unfitCases: ['第十一名'],
      })
      expect(t.llm.requests).toHaveLength(2)
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it("puts the model's own wrong sum to it once, and leaves the right code as it was", async () => {
    const wrong = {
      newCases: [
        {
          name: '市级第六名',
          values: [
            { parameter: 'level', value: 'city' },
            { parameter: 'rank', value: '6' },
            { parameter: 'scoreUnit', value: '0.1' },
          ],
          expected: '0.4',
          reason: '边界',
        },
      ],
    }
    const t = await harness('assist-edit-own-sum', () =>
      answer(formula(1), { ...adjustThird, ...wrong }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-own-sum')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(t.llm.requests).toHaveLength(2)
      expect(t.prompt(1)).toContain('与你的源码算出的不一致')
      const last = result.rounds.at(-1)!
      expect(last.source).toBe(formula(1))
      expect(last.verdict).toMatchObject({
        ready: false,
        authorFailures: [],
        modelDisagreements: [{ name: '市级第六名', expected: '0.4', got: '算得 0.5' }],
      })
      expect(result.run.steps.at(-1)!.code).toBe('end-for-author')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('does not call a candidate finished whose moved example its own code gets wrong', async () => {
    // the third place becomes the second, the expectation is said to stay: 0.9 is not 0.6
    const moved = {
      caseChanges: [
        {
          case: 2,
          kind: 'migrate',
          input: [{ parameter: 'rank', value: '2' }],
          expected: null,
          reason: '名次调整',
        },
      ],
    }
    const t = await harness('assist-edit-moved', () => answer(formula(1), moved))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-moved')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      const last = result.rounds.at(-1)!
      expect(last.cases[2]).toMatchObject({ result: { passed: false, actual: '0.9' } })
      expect(last.verdict).toMatchObject({
        ready: false,
        modelDisagreements: [{ name: '市级第三名', expected: '0.6', got: '算得 0.9' }],
      })
      // put to the model once, and then left for the author to see
      expect(t.llm.requests).toHaveLength(2)
      expect(result.run.steps.at(-1)!.code).toBe('end-for-author')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('goes on from a candidate nobody saved, with what the author answered', async () => {
    const t = await harness('assist-edit-follow', () =>
      answer(formula(1), { ...adjustThird, ...seventhAndOn('递减到零为止') }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-follow')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds[0]!
            const elsewhere = yield* Effect.flip(
              service.start(f.other, f.functionId, {
                intent: 'change',
                instruction: '再改',
                base: { kind: 'round', roundId: round.id },
              }),
            )
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              replies: [{ question: `${round.id}:0`, choice: '递减到零为止' }],
              base: { kind: 'round', roundId: round.id },
            })
            yield* worker.drain
            return { round, elsewhere, second: yield* service.run(f.author, second.id) }
          }),
        ),
      )
      expect(result.elsewhere._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
      expect(result.second.run.from).toBe(result.round.id)
      expect(result.second.request.source).toBe(formula(1))
      expect(result.second.request.cases[2]).toMatchObject({ expected: '0.8', origin: 'model' })
      // the chain still answers to what the editor held when it began
      expect(result.second.request.editorBase?.source).toBe(formula(2))
      expect(t.prompt(1)).toContain(
        '关于「第七名以后」（当时的处理：暂按零分处理。）：选择「递减到零为止」',
      )
      expect(t.prompt(1)).toContain('const STEP = { national: 2, city: 1 } as const')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('carries what the author has not decided as still to be decided, however often they ask', async () => {
    // the first answer re-prices the third place; the second leaves every case alone
    const noted = formula(1).replace('// 第一名的分值', '// 第一名的分值（已核对）')
    const t = await harness('assist-edit-undecided', (index) =>
      index === 0
        ? answer(formula(1), { ...adjustThird, ...seventhAndOn('递减到零为止') })
        : answer(noted),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-undecided')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds[0]!
            // a question answered, and not a word about the examples
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              replies: [{ question: `${round.id}:0`, choice: '递减到零为止' }],
              base: { kind: 'round', roundId: round.id },
            })
            yield* worker.drain
            return { round, second: yield* service.run(f.author, second.id) }
          }),
        ),
      )
      // said against what the editor held: one example re-priced, waiting for the author
      const waiting = [{ kind: 'change', index: 2, expected: '0.8', reason: expect.any(String) }]
      expect(result.round.examples).toEqual(waiting)
      // the run that went on carried it as the model's, and told the model so
      expect(result.second.request.cases[2]).toMatchObject({
        expected: '0.8',
        origin: 'model',
        root: 2,
      })
      expect(t.prompt(1)).toMatch(/编号 2「市级第三名」[^\n]*作者尚未确认/)
      // and it waits for the author still: asking again did not make it theirs
      const last = result.second.rounds.at(-1)!
      expect(last.examples).toEqual([{ kind: 'change', index: 2, expected: '0.8', reason: null }])
      expect(last.verdict).toMatchObject({ forAuthor: 1 })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('keeps an earlier decision while the next change to that example still waits', async () => {
    const t = await harness('assist-edit-waits', (index) => {
      if (index === 0) return answer(formula(1), adjustThird)
      if (index === 1)
        return answer(formula(2), {
          caseChanges: [
            { case: 2, kind: 'adjust', input: [], expected: '0.6', reason: '按原规则递减' },
          ],
        })
      return answer(formula(2), { asked: 'question' })
    })
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-waits')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds.at(-1)!
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '恢复原来的递减方式',
              base: {
                kind: 'round',
                roundId: round.id,
                examples: TESTS.map((one, index) => ({
                  ...one,
                  index,
                  settled: true,
                  ...(index === 2 ? { name: '第三名', expected: '0.8' } : {}),
                })),
              },
            })
            yield* worker.drain
            const back = (yield* service.run(f.author, second.id)).rounds.at(-1)!
            // The author asks why before accepting or rejecting the proposal to go back to 0.6.
            const third = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '为什么是这个分值？',
              base: { kind: 'round', roundId: back.id },
            })
            yield* worker.drain
            return (yield* service.run(f.author, third.id)).rounds.at(-1)!
          }),
        ),
      )
      expect(result.examples).toMatchObject([
        {
          kind: 'change',
          index: 2,
          expected: '0.6',
          was: { name: '第三名', expected: '0.8' },
        },
      ])
      expect(result.examples?.[0]?.settled).not.toBe(true)
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('keeps an accepted addition when a later change to its score still waits', async () => {
    const example = TESTS[2]!
    const t = await harness('assist-edit-added', (index) => {
      if (index === 0)
        return answer(formula(2), {
          asked: 'examples',
          newCases: [
            {
              name: example.name,
              values: Object.entries(example.input).map(([parameter, value]) => ({
                parameter,
                value: String(value),
              })),
              expected: example.expected,
              reason: '补充第三名',
            },
          ],
        })
      if (index === 1)
        return answer(formula(1), {
          caseChanges: [
            { case: 0, kind: 'adjust', input: [], expected: '0.8', reason: '每名递减 0.1' },
          ],
        })
      return answer(formula(1), { asked: 'question' })
    })
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-added')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '增加第三名的示例',
              base: editor({ tests: [] }),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds.at(-1)!
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: {
                kind: 'round',
                roundId: round.id,
                examples: [{ ...example, index: null, settled: true }],
              },
            })
            yield* worker.drain
            const next = (yield* service.run(f.author, second.id)).rounds.at(-1)!
            const pending = {
              ...example,
              expected: '0.8',
              index: null,
              addedFrom: 0,
              settled: false,
            }
            const invalid = yield* Effect.flip(
              service.start(f.author, f.functionId, {
                intent: 'change',
                instruction: '为什么要改分？',
                base: { kind: 'round', roundId: next.id, examples: [pending, pending] },
              }),
            )
            expect(invalid).toMatchObject({ reason: 'examples-invalid' })
            const third = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '为什么要改分？',
              base: { kind: 'round', roundId: next.id, examples: [pending] },
            })
            yield* worker.drain
            const last = (yield* service.run(f.author, third.id)).rounds.at(-1)!
            return [next.examples, last.examples]
          }),
        ),
      )
      for (const examples of result) {
        expect(examples).toMatchObject([
          { kind: 'add', expected: '0.8', was: example, addedFrom: 0 },
        ])
        expect(examples?.[0]?.settled).not.toBe(true)
      }
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('goes on with the examples as the author settled them, and never brings back what they left', async () => {
    const noted = formula(1).replace('// 第一名的分值', '// 第一名的分值（已核对）')
    const t = await harness('assist-edit-declined', (index) =>
      index === 0 ? answer(formula(1), adjustThird) : answer(noted),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-declined')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds[0]!
            // the author keeps the third place at 0.6 and takes the second out
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '补充说明文字',
              base: {
                kind: 'round',
                roundId: round.id,
                examples: [
                  { ...TESTS[0]!, index: 0, settled: true },
                  { ...TESTS[2]!, index: 2, settled: true, declined: true },
                ],
              },
            })
            yield* worker.drain
            return yield* service.run(f.author, second.id)
          }),
        ),
      )
      expect(result.request.cases).toMatchObject([
        { name: '国家级第一名', origin: 'author', root: 0 },
        { name: '市级第三名', expected: '0.6', origin: 'author', root: 2, declined: true },
      ])
      expect(t.prompt(1)).toMatch(/市级第三名[^\n]*作者没有采用/)
      expect(t.prompt(1)).toContain(CHANGE)
      const last = result.rounds.at(-1)!
      // the author's own expectation is what the candidate is held to
      expect(last.verdict).toMatchObject({
        ready: false,
        authorFailures: [{ name: '市级第三名', expected: '0.6', got: '算得 0.8' }],
      })
      // nothing is proposed for the example they kept; the one they took out stays out, theirs to take back
      expect(last.examples).toEqual([{ kind: 'remove', index: 1, reason: null, settled: true }])
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('scores a campus activity from just the rule, without a unit parameter or a fictitious rank', async () => {
    const rule =
      '学校相关部门或学院组织的校园文化活动，正式参加者加 0.2 分。如为比赛设奖的活动，获奖的同学可另获加分奖励：校级第一名 0.5 分，第二名 0.4 分，第三名 0.3 分，第三名以下 0.2 分。学院级第一名 0.4 分，第二名 0.3 分，第三名 0.2 分，第三名以下 0.1 分。'
    // A possible reading for the author to confirm. One choice suffices
    // to express every branch, including participation without an award.
    const source = `${FORMULA_IMPORT}

const BONUS = {
  none: '0',
  school1: '0.5', school2: '0.4', school3: '0.3', schoolOther: '0.2',
  college1: '0.4', college2: '0.3', college3: '0.2', collegeOther: '0.1',
} as const

export default defineFormula({
  input: Schema.input({
    award: Schema.choice({
      none: '未获奖或活动不评奖',
      school1: '校级第一名', school2: '校级第二名', school3: '校级第三名', schoolOther: '校级第三名以下',
      college1: '院级第一名', college2: '院级第二名', college3: '院级第三名', collegeOther: '院级第三名以下',
    }, { title: '获奖情况' }),
  }),
  output: Schema.scoreAmount({ maxScale: 1 }),
  run: (input, q) => q.decimal.add(q.decimal.fromString('0.2'), q.decimal.fromString(BONUS[input.award])),
})
`
    const scores = {
      none: '0.2',
      school1: '0.7',
      school2: '0.6',
      school3: '0.5',
      schoolOther: '0.4',
      college1: '0.6',
      college2: '0.5',
      college3: '0.4',
      collegeOther: '0.3',
    }
    const t = await harness('assist-campus-activity', () =>
      answer(source, {
        pending: [
          {
            kind: 'ambiguity',
            about: '获奖者是否计入参与分？',
            detail: '暂按正式参加者申报，获奖时另加奖励。',
            options: ['同时计参与分和获奖分', ' 同时计参与分和获奖分 ', '只计获奖分'],
          },
        ],
        newCases: Object.entries(scores).map(([award, expected]) => ({
          name: award,
          values: [{ parameter: 'award', value: award }],
          expected,
          reason: '核对参与分和各档奖励。',
        })),
      }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-campus-activity')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'create',
              rule,
              base: editor({ source: '', tests: [] }),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.request).toMatchObject({ rule, instruction: null, source: '' })
      expect(t.llm.requests).toHaveLength(1)
      expect(t.prompt(0)).toContain(rule)
      expect(t.prompt(0)).not.toContain('input.scoreUnit')
      expect(result.run.steps.at(-1)?.code).toBe('end-ready')
      const round = result.rounds[0]!
      expect(round.pending[0]?.options).toEqual(['同时计参与分和获奖分', '只计获奖分'])
      expect(round.cases.map((one) => [one.input, one.result?.actual, one.result?.passed])).toEqual(
        Object.entries(scores).map(([award, score]) => [{ award }, score, true]),
      )
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('goes on from a formula written from a sentence with nothing but an answer', async () => {
    const noted = formula(1).replace('// 第一名的分值', '// 第一名的分值（已核对）')
    const t = await harness('assist-edit-create-on', (index) =>
      index === 0 ? answer(formula(1), seventhAndOn('不计分')) : answer(noted),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-create-on')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'create',
              instruction: '按名次计算学术竞赛得分',
              base: editor({ source: '', tests: [] }),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds.at(-1)!
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'create',
              replies: [{ question: `${round.id}:0`, choice: '不计分' }],
              base: { kind: 'round', roundId: round.id },
            })
            yield* worker.drain
            const said = yield* Effect.flip(
              service.start(f.author, f.functionId, {
                intent: 'change',
                base: { kind: 'round', roundId: round.id },
              }),
            )
            return { second: yield* service.run(f.author, second.id), said }
          }),
        ),
      )
      expect(result.second.run.status).toBe('succeeded')
      // what the exchange began with is told again, as what the source already carries
      expect(t.prompt(1)).toMatch(/本次对话此前的往来[^"]*按名次计算学术竞赛得分/)
      expect(t.prompt(1)).toContain(
        '关于「第七名以后」（当时的处理：暂按零分处理。）：选择「不计分」',
      )
      // going on still has to say something
      expect(result.said).toMatchObject({ reason: 'instruction-missing' })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('never goes on with more examples than a formula holds, and says so', async () => {
    const fifty = Array.from({ length: 50 }, (_, index) => ({
      name: `国家级第 ${String(index)} 条`,
      input: { level: 'national', rank: (index % 6) + 1, scoreUnit: '0.1' },
      expected: String((30 - 2 * (index % 6)) / 10),
    }))
    // the candidate would drop the last example and add one of its own
    const swap = {
      caseChanges: [{ case: 49, kind: 'remove', input: [], expected: null, reason: '重复' }],
      newCases: [
        {
          name: '市级第一名',
          values: [
            { parameter: 'level', value: 'city' },
            { parameter: 'rank', value: '1' },
            { parameter: 'scoreUnit', value: '0.1' },
          ],
          expected: '1',
          reason: '覆盖市级',
        },
      ],
    }
    const t = await harness('assist-edit-fifty', () => answer(formula(1), swap))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-fifty')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor({ tests: fifty }),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds[0]!
            const on = (examples?: readonly unknown[]) =>
              service.start(f.author, f.functionId, {
                intent: 'change',
                instruction: '再核对一遍',
                base: {
                  kind: 'round',
                  roundId: round.id,
                  ...(examples ? { examples } : {}),
                } as never,
              })
            const kept = fifty.map((one, index) => ({ ...one, index, settled: true }))
            const added = {
              name: '市级第一名',
              input: { level: 'city', rank: 1, scoreUnit: '0.1' },
              expected: '1',
              index: null,
              settled: true,
            }
            return {
              // nothing decided: the fifty still there, and the one it would add
              undecided: yield* Effect.flip(on()),
              // the author keeps all fifty and takes the addition
              both: yield* Effect.flip(on([...kept, added])),
              // the author agrees to the removal: fifty again
              agreed: yield* on([...kept.slice(0, 49), added]),
            }
          }),
        ),
      )
      expect(result.undecided).toMatchObject({ reason: 'too-many-cases' })
      expect(result.both).toMatchObject({ reason: 'too-many-cases' })
      expect(result.agreed.status).toBe('queued')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('refuses examples that are not the editor’s own', async () => {
    const t = await harness('assist-edit-examples', () => answer(formula(1), adjustThird))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-examples')
            const service = yield* FormulaAssistService
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            const round = (yield* service.run(f.author, first.id)).rounds[0]!
            const on = (indexes: readonly number[]) =>
              Effect.flip(
                service.start(f.author, f.functionId, {
                  intent: 'change',
                  instruction: '再改',
                  base: {
                    kind: 'round',
                    roundId: round.id,
                    examples: indexes.map((index) => ({ ...TESTS[0]!, index, settled: true })),
                  },
                }),
              )
            return [yield* on([0, 0]), yield* on([7])]
          }),
        ),
      )
      expect(result).toMatchObject([{ reason: 'examples-invalid' }, { reason: 'examples-invalid' }])
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('shows nothing of it to anybody but its author, whatever else they administer', async () => {
    const t = await harness('assist-edit-owner', () => answer(formula(1), adjustThird))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-owner')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            const refusals: string[] = []
            for (const who of [f.other, f.admin]) {
              refusals.push(
                (yield* Effect.flip(service.run(who, started.id)))._tag,
                (yield* Effect.flip(service.overview(who, f.functionId, {})))._tag,
              )
            }
            return refusals
          }),
        ),
      )
      expect(result).toEqual([
        'ASSIST_RUN_NOT_FOUND',
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
        'ASSIST_RUN_NOT_FOUND',
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
      ])
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('refuses a request that says nothing to do', async () => {
    const t = await harness('assist-edit-words', () => answer(formula(1)))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-words')
            const service = yield* FormulaAssistService
            const errors = [
              yield* Effect.flip(
                service.start(f.author, f.functionId, {
                  intent: 'change',
                  instruction: ' ',
                  base: editor(),
                }),
              ),
              yield* Effect.flip(
                service.start(f.author, f.functionId, { intent: 'create', base: editor() }),
              ),
              yield* Effect.flip(
                service.start(f.author, f.functionId, {
                  intent: 'check',
                  base: editor({ source: ' \n\t', tests: [] }),
                }),
              ),
            ]
            yield* (yield* ItemProposalWorker).drain
            return errors
          }),
        ),
      )
      expect(result.map((one) => ('reason' in one ? one.reason : one._tag))).toEqual([
        'instruction-missing',
        'rule-missing',
        'source-missing',
      ])
      expect(t.llm.requests).toHaveLength(0)
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('stops at its budget of answers, and a run taken again does not start it over', async () => {
    const t = await harness('assist-edit-budget', (index) =>
      answer(`${formula(1).replace('as const', '')}\nconst broken${index}: number = 'x'\n`),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-budget')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const first = yield* service.run(f.author, started.id)
            // as though its worker was lost after its last answer
            yield* runSql(sql`
              update assist_runs set status = 'queued', finished_at = null, expires_at = null
              where id = ${started.id}`)
            const asked = t.llm.requests.length
            yield* worker.drain
            const steps = rows<{ code: string }>(
              yield* runSql(sql`
                select code from assist_run_steps where run_id = ${started.id} order by seq`),
            ).map((row) => row.code)
            return { first, asked, steps }
          }),
        ),
      )
      expect(result.first.rounds).toHaveLength(FORMULA_MAX_GENERATIONS)
      expect(result.first.rounds.every((round) => round.stage === 'refused')).toBe(true)
      expect(result.first.run.steps.at(-1)!.code).toBe('end-budget')
      expect(t.llm.requests).toHaveLength(result.asked)
      expect(result.steps.filter((code) => code === 'generate')).toHaveLength(
        FORMULA_MAX_GENERATIONS,
      )
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('asks nothing more of a run whose worker was lost after it decided to stop', async () => {
    const t = await harness('assist-edit-stopped', () => answer(formula(2)))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-stopped')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            // as though its worker was lost after it wrote why it stopped
            yield* runSql(sql`
              update assist_runs set status = 'queued', finished_at = null, expires_at = null
              where id = ${started.id}`)
            const asked = t.llm.requests.length
            yield* worker.drain
            const steps = rows<{ code: string }>(
              yield* runSql(sql`
                select code from assist_run_steps where run_id = ${started.id} order by seq`),
            ).map((row) => row.code)
            const status = one<{ status: string }>(
              yield* runSql(sql`select status from assist_runs where id = ${started.id}`),
            ).status
            return { asked, steps, status }
          }),
        ),
      )
      expect(t.llm.requests).toHaveLength(result.asked)
      expect(result.steps).toEqual(['queued', 'generate', 'generate', 'end-no-progress'])
      expect(result.status).toBe('succeeded')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('sends nothing for a formula archived after its run was asked for', async () => {
    const t = await harness('assist-edit-archived', () => answer(formula(1), adjustThird))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-archived')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* runSql(sql`
              update assessment_formula_functions set archived_at = now() where id = ${f.functionId}`)
            yield* (yield* ItemProposalWorker).drain
            return one<{ status: string; error_code: string }>(
              yield* runSql(
                sql`select status, error_code from assist_runs where id = ${started.id}`,
              ),
            )
          }),
        ),
      )
      expect(t.llm.requests).toHaveLength(0)
      expect(result).toEqual({ status: 'cancelled', error_code: 'archived' })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('keeps the candidate it has when the next answer cannot be had, and says it was interrupted', async () => {
    const t = await harness('assist-edit-interrupted', (index) =>
      index === 0 ? answer(formula(1)) : { failed: 'rate-limited' },
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-interrupted')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* (yield* ItemProposalWorker).drain
            return yield* service.run(f.author, started.id)
          }),
        ),
      )
      expect(result.rounds).toHaveLength(1)
      expect(result.run).toMatchObject({ status: 'succeeded', errorCode: 'rate-limited' })
      expect(result.run.steps.at(-1)!.code).toBe('end-interrupted')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('goes on with an exchange from the editor, and holds what was answered in it to the turns after', async () => {
    // the editor's examples once the first candidate went in
    const applied = TESTS.map((one) =>
      one.name === '市级第三名' ? { ...one, expected: '0.8' } : one,
    )
    const t = await harness('assist-conversation', (index) =>
      index === 0
        ? answer(formula(1), { ...adjustThird, ...seventhAndOn('递减到零为止') })
        : answer(formula(1).replace('// 第一名的分值', `// 第 ${index + 1} 轮`)),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-conversation')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const asked = (yield* service.run(f.author, first.id)).rounds[0]!
            // the candidate went into the editor; the exchange goes on from there
            const second = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '名次上限改为五',
              conversation: first.id,
              replies: [{ question: `${asked.id}:0`, choice: '递减到零为止', note: '只限新生' }],
              base: editor({ source: formula(1), tests: applied }),
            })
            yield* worker.drain
            const secondRound = (yield* service.run(f.author, second.id)).rounds[0]!
            // and on again from the second's candidate, saying nothing of the question
            const third = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '名次上限改为四',
              base: { kind: 'round', roundId: secondRound.id },
            })
            yield* worker.drain
            const wrong = yield* Effect.flip(
              service.start(f.author, f.functionId, {
                intent: 'change',
                conversation: first.id,
                replies: [{ question: `${secondRound.id}:3`, note: '不存在的问题' }],
                base: editor({ source: formula(1), tests: applied }),
              }),
            )
            const list = yield* service.conversations(f.author, f.functionId, {})
            const whole = yield* service.conversation(f.author, first.id)
            const elsewhere = yield* Effect.flip(service.conversation(f.other, first.id))
            return { first, second, third, wrong, list, whole, elsewhere }
          }),
        ),
      )
      expect([result.second.conversation, result.third.conversation]).toEqual([
        result.first.id,
        result.first.id,
      ])
      // the second turn is told the first, and the answer with what it answered
      expect(t.prompt(1)).toContain(`第 1 轮　作者：${CHANGE}`)
      expect(t.prompt(1)).toContain(
        '关于「第七名以后」（当时的处理：暂按零分处理。）：选择「递减到零为止」；只限新生',
      )
      // the third still holds it, though nothing was said of it there
      expect(t.prompt(2)).toContain('作者在本次对话中已确认、仍然有效的决定')
      expect(t.prompt(2)).toContain('选择「递减到零为止」；只限新生')
      expect(t.prompt(2)).toContain('第 2 轮　作者：名次上限改为五')
      // and is told what the exchange changed so far, against what it began from
      expect(t.prompt(2)).toContain('- const STEP = { national: 2, city: 2 } as const')
      expect(t.prompt(2)).toContain('+ const STEP = { national: 2, city: 1 } as const')
      expect(result.wrong).toMatchObject({ reason: 'reply-invalid' })
      expect(result.list.items.map((one) => [one.id, one.runs])).toEqual([[result.first.id, 3]])
      expect(result.list.items[0]!.first.instruction).toBe(CHANGE)
      expect(result.whole.runs.map((one) => one.run.id)).toEqual([
        result.first.id,
        result.second.id,
        result.third.id,
      ])
      expect(result.whole.runs[1]!.request.replies).toEqual([
        {
          question: expect.stringMatching(/:0$/),
          about: '第七名以后',
          detail: '暂按零分处理。',
          choice: '递减到零为止',
          kept: false,
          note: '只限新生',
        },
      ])
      expect(result.elsewhere._tag).toBe('ASSIST_RUN_NOT_FOUND')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('remembers what the assistant suggested while carrying only the current rule forward from the editor', async () => {
    const oldRule = '旧条文要求按名次折算'
    const revised = '新条文规定上限为五分'
    const options = '第一种取最高分，第二种累加后封顶。'
    const t = await harness('assist-answer-context', (index) =>
      answer(formula(2), {
        asked: 'question',
        summary: index === 0 ? options + '例'.repeat(1200) + '末尾' : '可以按第二种计算。',
      }),
    )
    try {
      ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-answer-context')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const ask = (instruction: string | undefined, conversation?: string, rule?: string) =>
              service.start(f.author, f.functionId, {
                intent: 'change',
                instruction,
                conversation,
                rule,
                base: editor(),
              })
            const first = yield* ask('上限可以怎么算？', undefined, oldRule)
            yield* worker.drain
            yield* ask('第二种是否符合新条文？', first.id, revised)
            yield* worker.drain
            yield* ask('举个例子', first.id)
            yield* worker.drain
            const attached = yield* ask(undefined, first.id, '改按最新条文计算，最高六分。')
            yield* worker.drain
            const last = yield* service.run(f.author, attached.id)
            expect(last.request.instruction).toBeNull()
            expect(last.run.conversation).toBe(first.id)
          }),
        ),
      )
      expect(t.prompt(3)).toContain('改按最新条文计算，最高六分。')
      expect(t.prompt(3)).not.toContain(revised)
      expect(t.prompt(1)).toContain(`助手：${options}`)
      expect(t.prompt(1)).not.toContain('末尾')
      expect(t.prompt(2)).toContain('助手：可以按第二种计算。')
      for (const index of [1, 2]) {
        expect(t.prompt(index)).not.toContain(oldRule)
        expect(t.prompt(index).split(revised)).toHaveLength(2)
        expect(t.prompt(index)).not.toContain('仍然有效的决定：')
      }
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('keeps separate decisions for two questions about the same subject answered on different turns', async () => {
    const t = await harness('assist-split-decisions', (index) =>
      answer(formula(2), {
        asked: 'question',
        pending:
          index === 0
            ? [
                {
                  kind: 'assumption',
                  about: '社会实践',
                  detail: '按科研成果计分',
                  options: ['按公益服务计分'],
                },
                {
                  kind: 'assumption',
                  about: '社会实践',
                  detail: '不限制次数',
                  options: ['最多两次'],
                },
              ]
            : [],
      }),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-split-decisions')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const first = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '社会实践怎么算？',
              base: editor(),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, first.id)).rounds[0]!
            const question = `${round.id}:0`
            const base = editor()
            const respond = (
              replies: { question: string; choice?: string; note?: string; keep?: boolean }[],
            ) =>
              service.start(f.author, f.functionId, {
                intent: 'change',
                conversation: first.id,
                base,
                replies,
              })
            const old = { question, choice: '按公益服务计分' }
            yield* respond([old])
            yield* worker.drain
            yield* respond([{ question: `${round.id}:1`, choice: '最多两次', note: '仅限大一' }])
            yield* worker.drain
            yield* respond([{ question, keep: true, note: '采用原规则' }])
            yield* worker.drain
            yield* service.start(f.author, f.functionId, {
              intent: 'change',
              conversation: first.id,
              base,
              instruction: '重新说明计分方式',
            })
            yield* worker.drain
            const invalid = []
            for (const replies of [
              [old, old],
              [{ ...old, keep: true }],
              [{ ...old, question: question + ':0' }],
              [{ ...old, question: question + '0' }],
              [{ ...old, question: '-'.repeat(36) + ':0' }],
            ])
              invalid.push(yield* Effect.flip(respond(replies)))
            yield* respond([{ ...old, note: '评'.repeat(1000) }])
            return invalid
          }),
        ),
      )
      for (const error of result) expect(error).toMatchObject({ reason: 'reply-invalid' })
      const decisions = (index: number) => t.prompt(index).split('仍然有效的决定：').at(1)
      expect(decisions(2)).toContain('选择「按公益服务计分」')
      expect(decisions(4)).toContain('选择「最多两次」；仅限大一')
      expect(decisions(4)).toContain('保持当时的处理；采用原规则')
      expect(decisions(4)).not.toContain('选择「按公益服务计分」')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('opens and continues the retained turns even after the first run expired', async () => {
    const t = await harness('assist-expired-first', () => answer(formula(2), { asked: 'question' }))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-expired-first')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const ask = (conversation?: string) =>
              service.start(f.author, f.functionId, {
                intent: 'change',
                instruction: '怎么算？',
                base: editor(),
                conversation,
              })
            const first = yield* ask()
            const second = yield* ask(first.id)
            yield* worker.drain
            yield* runSql(
              sql`update assist_runs set expires_at = now() - interval '1 day' where id = ${first.id}`,
            )
            yield* worker.sweep
            const list = yield* service.conversations(f.author, f.functionId, {})
            const whole = yield* service.conversation(f.author, first.id)
            const other = yield* Effect.flip(service.conversation(f.other, first.id))
            const third = yield* ask(first.id)
            return { first, second, third, list, whole, other }
          }),
        ),
      )
      expect(result.list.items.map((one) => [one.id, one.runs])).toEqual([[result.first.id, 1]])
      expect(result.whole.runs.map((one) => one.run.id)).toEqual([result.second.id])
      expect(result.third.conversation).toBe(result.first.id)
      expect(result.other._tag).toBe('ASSIST_RUN_NOT_FOUND')
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('admits only one final turn when two requests fill the same exchange', async () => {
    const t = await harness('assist-last-turn', () => answer(formula(2)))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-last-turn')
            const service = yield* FormulaAssistService
            const ask = (conversation?: string) =>
              service.start(f.author, f.functionId, {
                intent: 'change',
                instruction: '怎么算？',
                base: editor({ source: '', tests: [] }),
                conversation,
              })
            const first = yield* ask()
            for (let i = 1; i < CONVERSATION_MOST - 1; i++) yield* ask(first.id)
            const last = yield* Effect.all([ask(first.id), ask(first.id)], {
              concurrency: 2,
              mode: 'result',
            })
            const count = one<{ n: number }>(
              yield* runSql(sql`select count(*)::int as n from assist_runs`),
            ).n
            return { last, count }
          }),
        ),
      )
      expect(result.count).toBe(CONVERSATION_MOST)
      expect(result.last.map((item) => item._tag).sort()).toEqual(['Failure', 'Success'])
      expect(result.last.find((item) => item._tag === 'Failure')?.failure).toMatchObject({
        reason: 'conversation-too-long',
      })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('lists the exchanges the one last added to first, a page at a time', async () => {
    const t = await harness('assist-conversations', (index) =>
      answer(formula(1).replace('// 第一名的分值', `// 第 ${index + 1} 次`)),
    )
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-conversations')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const begin = (instruction: string) =>
              service.start(f.author, f.functionId, {
                intent: 'change',
                instruction,
                base: editor(),
              })
            const older = yield* begin('第一次对话')
            yield* worker.drain
            const newer = yield* begin('第二次对话')
            yield* worker.drain
            // the older one goes on: it is the one last added to
            const round = (yield* service.run(f.author, older.id)).rounds[0]!
            yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: '接着第一次',
              base: { kind: 'round', roundId: round.id },
            })
            yield* worker.drain
            const page = yield* service.conversations(f.author, f.functionId, { limit: '1' })
            const next = yield* service.conversations(f.author, f.functionId, {
              limit: '1',
              cursor: page.nextCursor!,
            })
            return { older, newer, page, next }
          }),
        ),
      )
      expect(result.page.items.map((one) => one.id)).toEqual([result.older.id])
      expect(result.page.items[0]!.latest.instruction).toBe('接着第一次')
      expect(result.next.items.map((one) => one.id)).toEqual([result.newer.id])
      expect(result.next.nextCursor).toBeNull()
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('lets go of what an earlier adoption kept, and lists nothing it cannot open', async () => {
    const t = await harness('assist-edit-legacy', () => answer(formula(1), adjustThird))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-legacy')
            const service = yield* FormulaAssistService
            const worker = yield* ItemProposalWorker
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            yield* worker.drain
            const round = (yield* service.run(f.author, started.id)).rounds[0]!
            // as the earlier flow left a run it adopted from: purged once, its
            // input gone, its expiry cleared, and a row saying which draft it became
            yield* runSql(sql`
              insert into assist_formula_adoptions
                (tenant_id, round_id, function_id, from_draft_revision, draft_revision,
                 idempotency_key, adopted_by_user_id, adopted_at)
              values (${f.t}, ${round.id}, ${f.functionId}, 1, 2, ${started.id},
                ${f.author.userId}, now() - interval '40 days')`)
            yield* runSql(sql`
              insert into assist_formula_proposals (run_id, tenant_id, proposal, created_at)
              values (${started.id}, ${f.t}, '{}'::jsonb, now() - interval '40 days')`)
            yield* runSql(sql`delete from assist_inputs where run_id = ${started.id}`)
            yield* runSql(sql`
              update assist_runs set finished_at = now() - interval '40 days', expires_at = null
              where id = ${started.id}`)
            const listed = yield* service.overview(f.author, f.functionId, {})
            // one pass gives it an expiry, counted from when it ended; the next lets it go
            yield* worker.sweep
            yield* worker.sweep
            const count = (table: string) =>
              Effect.map(
                runSql(sql`select count(*)::int as n from ${sql.raw(table)}`),
                (rows_) => one<{ n: number }>(rows_).n,
              )
            return {
              listed: listed.items.map((item) => item.id),
              runs: yield* count('assist_runs'),
              rounds: yield* count('assist_formula_rounds'),
              // what the earlier flow wrote is neither read nor removed
              adoptions: yield* count('assist_formula_adoptions'),
              proposals: yield* count('assist_formula_proposals'),
            }
          }),
        ),
      )
      expect(result).toEqual({ listed: [], runs: 0, rounds: 0, adoptions: 1, proposals: 1 })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)

  it('keeps a lease, and writes under it, only while it is still the holder', async () => {
    const t = await harness('assist-edit-lease', () => answer(formula(1)))
    try {
      const result = ok(
        await t.run(
          Effect.gen(function* () {
            const f = yield* authored('assist-edit-lease')
            const service = yield* FormulaAssistService
            const started = yield* service.start(f.author, f.functionId, {
              intent: 'change',
              instruction: CHANGE,
              base: editor(),
            })
            // taken by a second worker after the first one's lease ran out
            yield* runSql(sql`
              update assist_runs set status = 'running', lease_generation = 2,
                lease_expires_at = now() + interval '1 minute'
              where id = ${started.id}`)
            const now = new Date()
            const leaseMs = 300_000
            return {
              late: [
                yield* renewLease({ runId: started.id, leaseGeneration: 1, now, leaseMs }),
                yield* holdRun({ runId: started.id, leaseGeneration: 1, now }),
              ],
              current: [
                yield* renewLease({ runId: started.id, leaseGeneration: 2, now, leaseMs }),
                yield* holdRun({ runId: started.id, leaseGeneration: 2, now }),
              ],
            }
          }),
        ),
      )
      expect(result).toEqual({ late: [false, false], current: [true, true] })
    } finally {
      await t.db.dispose()
    }
  }, 180_000)
})
