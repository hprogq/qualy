import { inspect } from 'node:util'
import { Deferred, Effect, Exit, Fiber, Layer, Ref } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Orm } from '@qualy/plugin-database/server'
import { sandboxLocalLayer } from '@qualy/plugin-sandbox/testkit'
import { formulaAuthoringLocalLayer } from '@qualy/plugin-assessment-formula/testkit'
import { SOURCE_LIMIT } from '@qualy/sandbox-rpc'
import type { Rbac } from '@qualy/rbac-contract/effect'
import { FormulaCandidates, MAX_EVALUATION_CASES } from '../src/plugin.ts'
import { FormulaAuthoring } from '../src/server/authoring.ts'
import { candidatesLayer } from '../src/server/candidates.ts'
import { FormulaLibrary, TESTS_LIMIT, layer as formulaLayer } from '../src/server/index.ts'
import { one, seedFormulaFixture, servicesFor } from './support/stack.ts'
import { scoringBudgetLayer } from '../src/scoring/budget.ts'

// A candidate is a source in nobody's library: another plugin proposes it,
// and the narrow face tries it. What is held here is that the face is the
// editor's own try-run and nothing beside it - the same capability, the same
// compiler and evaluator, the same allowance - and that trying keeps nothing.

/**
 * Holds a source that carries GATED inside the compiler until the gate
 * opens, and says how many are held. The compiler is outside the sandbox
 * lane every run shares, so a held compile keeps its run's seat without
 * keeping anybody else's run from finishing.
 */
interface Gate {
  readonly held: Ref.Ref<number>
  readonly bothHeld: Deferred.Deferred<void>
  readonly open: Deferred.Deferred<void>
}

const GATED = '// gated\n'

const gatedAuthoring = (gate: Gate | undefined) =>
  gate === undefined
    ? formulaAuthoringLocalLayer
    : Layer.effect(
        FormulaAuthoring,
        Effect.gen(function* () {
          const inner = yield* FormulaAuthoring
          return FormulaAuthoring.of({
            compile: (source) =>
              source.includes(GATED)
                ? Ref.updateAndGet(gate.held, (n) => n + 1).pipe(
                    Effect.tap((n) =>
                      n === 2 ? Deferred.succeed(gate.bothHeld, undefined) : Effect.void,
                    ),
                    Effect.andThen(Deferred.await(gate.open)),
                    Effect.andThen(inner.compile(source)),
                  )
                : inner.compile(source),
          })
        }),
      ).pipe(Layer.provide(formulaAuthoringLocalLayer))

const stack = (url: string, gate?: Gate) =>
  candidatesLayer.pipe(
    Layer.provideMerge(
      formulaLayer.pipe(
        Layer.provide(sandboxLocalLayer({ size: 1, variant: 'release' })),
        Layer.provide(gatedAuthoring(gate)),
      ),
    ),
    Layer.provideMerge(servicesFor(url)),
    Layer.provideMerge(scoringBudgetLayer),
  )

const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, FormulaCandidates | FormulaLibrary | Rbac | Orm>,
  gate?: Gate,
) => Effect.runPromiseExit(Effect.provide(effect, stack(url, gate) as never) as Effect.Effect<A, E>)

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

const IDENTITY = `import { Schema, defineFormula } from '@qualy/formula'

export default defineFormula({
  input: Schema.input({
    value: Schema.decimal({ minimum: '0.00', maximum: '10.00', maxScale: 2, title: '分值' }),
  }),
  output: Schema.scoreAmount({ maxScale: 2 }),
  run: (input) => input.value,
})
`

// answers with a parameter the contract never declared, on the source's eighth line
const MISTYPED = IDENTITY.replace('input.value,', 'input.amount,')

// reaches for a module a formula may not have
const IMPORTING = `import fs from 'node:fs'\n${IDENTITY}`

const CASES = [
  { input: { value: '3.00' } },
  { input: { value: '2.50' }, expected: '2.5' },
  { input: { value: '2.00' }, expected: '5' },
  // past the contract's maximum: refused before the formula runs
  { input: { value: '11.00' }, expected: '11' },
]

/** how many rows of this tenant's the library keeps, over every table it writes */
const kept = (tenantId: string) =>
  Effect.map(
    runSql(sql`
      select
        (select count(*) from assessment_formula_functions where tenant_id = ${tenantId}) +
        (select count(*) from assessment_formula_versions where tenant_id = ${tenantId}) +
        (select count(*) from assessment_formula_draft_revisions where tenant_id = ${tenantId})
        as rows`),
    (result) => Number(one<{ rows: string }>(result).rows),
  )

describe.runIf(postgresAvailable)('a candidate formula', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-formula-candidates')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('creates one private initial revision including its cases and searches only the author library', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-new')
          const api = yield* FormulaCandidates
          const as = f.principal(f.authorA)
          const tests = [{ name: 'example', input: { value: '2.50' }, expected: '2.5' }]
          const created = yield* api.createDraft({ name: 'Private', source: IDENTITY, tests }, as)
          const draft = yield* api.readDraft(created.functionId, as)
          expect(draft.draftTests).toEqual(tests)
          expect(draft.draftSourceTs).toBe(IDENTITY)
          expect(draft.draftRevision).toBe(1)
          expect(draft.latestVersion).toBeNull()
          const saved = one<{ tests: unknown }>(
            yield* runSql(
              sql`select tests from assessment_formula_draft_revisions where function_id=${created.functionId} and revision_no=1`,
            ),
          )
          expect(saved.tests).toEqual(tests)
          return {
            mine: yield* api.search('Priv', 1, as),
            other: yield* api.search('Priv', 1, f.principal(f.authorB)),
            rows: yield* kept(f.t),
          }
        }),
      ),
    )
    expect(result.mine.total).toBe(1)
    expect(result.other.total).toBe(0)
    expect(result.rows).toBe(2)
  })
  it('is tried as a draft is, with no formula to hold it and nothing kept', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-tried')
          const candidates = yield* FormulaCandidates
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const tried = yield* candidates.evaluate(IDENTITY, CASES, as)
          const after = yield* kept(f.t)
          // the same source in a formula of this author's, tried from the
          // editor: one compiler and one evaluator, so the two agree
          const created = yield* library.createFunction(f.t, { name: '认定分值' }, as)
          const asDraft = yield* library.evaluateDraft(f.t, created.id, IDENTITY, CASES, as)
          return { tried, after, asDraft }
        }),
      ),
    )
    expect(outcome.tried.results).toEqual([
      // ran, and proves nothing: no expectation was given
      { actual: '3' },
      { actual: '2.5', passed: true, expected: '2.5' },
      { actual: '2', passed: false, expected: '5' },
      {
        passed: false,
        expected: '11',
        problems: [expect.objectContaining({ at: 'input', parameter: 'value' })],
      },
    ])
    expect(outcome.after).toBe(0)
    expect(outcome.tried.results).toEqual(outcome.asDraft.results)
    expect(outcome.tried.sourceSha256).toBe(outcome.asDraft.sourceSha256)
    expect(outcome.tried.contractSha256).toBe(outcome.asDraft.contractSha256)
    expect(outcome.tried.inputSchema).toEqual(outcome.asDraft.inputSchema)
    expect(outcome.tried.outputSchema).toEqual(outcome.asDraft.outputSchema)
  }, 180_000)

  it('asks the authoring capability of the person it is tried for', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-capability')
          const candidates = yield* FormulaCandidates
          const stranger = yield* Effect.flip(
            candidates.evaluate(IDENTITY, CASES, f.principal(f.bystander)),
          )
          yield* f.revokeAuthoring(f.authorA)
          const revoked = yield* Effect.flip(
            candidates.evaluate(IDENTITY, CASES, f.principal(f.authorA)),
          )
          return { stranger, revoked }
        }),
      ),
    )
    expect(outcome.stranger._tag).toBe('ACCESS_DENIED')
    expect(outcome.revoked._tag).toBe('ACCESS_DENIED')
  }, 120_000)

  it('answers a source that does not compile with what the compiler said', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-refusals')
          const candidates = yield* FormulaCandidates
          const as = f.principal(f.authorA)
          const mistyped = yield* Effect.flip(candidates.evaluate(MISTYPED, CASES, as))
          const importing = yield* Effect.flip(candidates.evaluate(IMPORTING, CASES, as))
          return { mistyped, importing }
        }),
      ),
    )
    // the row a repair would be written from: where, which rule, in what words
    expect(outcome.mistyped).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_TYPECHECK_FAILED',
      diagnostics: [
        { line: 8, code: expect.stringMatching(/^TS\d+$/), message: expect.any(String) },
      ],
      truncated: false,
    })
    expect(outcome.importing).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_SOURCE_REFUSED',
      reason: 'import',
    })
  }, 120_000)

  it('holds a caller that is not the api to the ceilings the api keeps', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-ceilings')
          const candidates = yield* FormulaCandidates
          const as = f.principal(f.authorA)
          const heavy = yield* Effect.flip(
            candidates.evaluate(IDENTITY, [{ input: { value: 'x'.repeat(TESTS_LIMIT) } }], as),
          )
          const long = yield* Effect.flip(
            candidates.evaluate(`${IDENTITY}// ${'x'.repeat(SOURCE_LIMIT)}\n`, CASES, as),
          )
          // one case too many is the caller's own mistake, not a refusal
          const crowded = yield* Effect.exit(
            candidates.evaluate(
              IDENTITY,
              Array.from({ length: MAX_EVALUATION_CASES + 1 }, () => CASES[0]!),
              as,
            ),
          )
          const full = yield* candidates.evaluate(
            IDENTITY,
            Array.from({ length: MAX_EVALUATION_CASES }, () => CASES[0]!),
            as,
          )
          return { heavy, long, crowded, full: full.results.length }
        }),
      ),
    )
    expect(outcome.heavy).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_TESTS_TOO_LARGE',
      limit: TESTS_LIMIT,
    })
    expect(outcome.long).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE',
      limit: SOURCE_LIMIT,
    })
    expect(Exit.isFailure(outcome.crowded)).toBe(true)
    if (Exit.isFailure(outcome.crowded)) {
      expect(outcome.crowded.cause.reasons.map((reason) => reason._tag)).toEqual(['Die'])
    }
    expect(outcome.full).toBe(MAX_EVALUATION_CASES)
  }, 180_000)

  it('advances a private draft once per baseline and stops at an intervening save', async () => {
    ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-advance')
          const as = f.principal(f.authorA)
          const candidates = yield* FormulaCandidates
          const library = yield* FormulaLibrary
          const tests = [{ name: 'three', input: { value: '3.00' }, expected: '3' }]
          const { functionId } = yield* candidates.createDraft(
            { name: 'Score', source: IDENTITY, tests },
            as,
          )
          const edit = {
            functionId,
            baseRevision: 1,
            source: '// next\n' + IDENTITY,
            tests,
            ref: 'assistant:one',
          }
          expect(
            yield* Effect.flip(candidates.advanceDraft(edit, f.principal(f.authorB))),
          ).toMatchObject({ _tag: 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND' })
          const results = yield* Effect.all(
            [edit, { ...edit, source: '// other\n' + IDENTITY }].map((patch) =>
              Effect.result(candidates.advanceDraft(patch, as)),
            ),
            { concurrency: 2 },
          )
          expect(results.flatMap((r) => (r._tag === 'Success' ? [r.success] : []))).toMatchObject([
            { functionId, draftRevision: 2 },
          ])
          expect(results.flatMap((r) => (r._tag === 'Failure' ? [r.failure] : []))).toMatchObject([
            { _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT', draftRevision: 2 },
          ])
          expect(yield* library.getDraftRevision(f.t, functionId, 2, as)).toMatchObject({
            candidate: { ref: edit.ref, edited: false },
            savedBy: as.userId,
          })
          expect(
            yield* candidates.advanceDraft(
              { ...edit, baseRevision: 2, ref: 'assistant:other', source: IDENTITY },
              as,
            ),
          ).toBeNull()
          yield* library.updateDraft(
            f.t,
            functionId,
            { expectedDraftRevision: 2, draftSourceTs: '// manual\n' + IDENTITY },
            as,
          )
          expect(yield* candidates.advanceDraft({ ...edit, baseRevision: 3 }, as)).toBeNull()
          expect((yield* candidates.readDraft(functionId, as)).draftRevision).toBe(3)
        }),
      ),
    )
  }, 90000)

  it('saves over the revision a change was made from, once, and tells later whose it was', async () => {
    ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-save')
          const as = f.principal(f.authorA)
          const candidates = yield* FormulaCandidates
          const library = yield* FormulaLibrary
          const tests = [{ name: 'three', input: { value: '3.00' }, expected: '3' }]
          const { functionId } = yield* candidates.createDraft(
            { name: 'Score', source: IDENTITY, tests },
            as,
          )
          // what its author did since does not stand in the way: only the revision counts
          yield* library.updateDraft(
            f.t,
            functionId,
            { expectedDraftRevision: 1, draftSourceTs: '// manual\n' + IDENTITY },
            as,
          )
          const ref = 'assistant:one'
          const change = {
            functionId,
            baseRevision: 2,
            source: '// next\n' + IDENTITY,
            tests: [...tests, { name: 'four', input: { value: '4.00' }, expected: '4' }],
            ref,
          }
          expect(
            yield* Effect.flip(candidates.saveDraft(change, f.principal(f.authorB))),
          ).toMatchObject({ _tag: 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND' })
          expect(
            yield* Effect.flip(candidates.saveDraft({ ...change, baseRevision: 1 }, as)),
          ).toMatchObject({ _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT', draftRevision: 2 })
          const saved = yield* Effect.all(
            [change, change].map((one) => Effect.result(candidates.saveDraft(one, as))),
            { concurrency: 2 },
          )
          expect(saved.flatMap((r) => (r._tag === 'Success' ? [r.success] : []))).toEqual([
            { functionId, draftRevision: 3, name: 'Score' },
          ])
          expect(yield* library.getDraftRevision(f.t, functionId, 3, as)).toMatchObject({
            sourceTs: change.source,
            tests: change.tests,
            candidate: { ref, edited: false },
          })

          const savedAs = (source: string, from: string, who = as) =>
            candidates.savedFrom(functionId, 3, from, source, who)
          expect(yield* savedAs(change.source, ref)).toEqual({ edited: false })
          expect(yield* savedAs(IDENTITY, ref)).toBeNull()
          expect(yield* savedAs(change.source, 'assistant:two')).toBeNull()
          expect(yield* savedAs(change.source, ref, f.principal(f.authorB))).toBeNull()
          expect(yield* candidates.savedFrom(functionId, 9, ref, change.source, as)).toBeNull()

          // settled in the editor, with examples of the author's own
          const again = '// settled\n' + IDENTITY
          yield* library.updateDraft(
            f.t,
            functionId,
            {
              expectedDraftRevision: 3,
              draftSourceTs: again,
              candidate: { ref, edited: true },
            },
            as,
          )
          expect(yield* candidates.savedFrom(functionId, 4, ref, again, as)).toEqual({
            edited: true,
          })

          yield* library.setStatus(f.t, functionId, 'archived', as)
          expect(
            yield* Effect.flip(candidates.saveDraft({ ...change, baseRevision: 4 }, as)),
          ).toMatchObject({ _tag: 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED' })
        }),
      ),
    )
  }, 90000)

  it("reads an author's own draft, and nobody else's", async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-drafts')
          const candidates = yield* FormulaCandidates
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const created = yield* library.createFunction(f.t, { name: '认定分值' }, as)
          yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: 1,
              draftSourceTs: IDENTITY,
              draftTests: [{ name: '三分', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          const unpublished = yield* candidates.readDraft(created.id, as)
          yield* library.publish(
            f.t,
            created.id,
            { expectedDraftRevision: 2, releaseName: '初版' },
            as,
          )
          const published = yield* candidates.readDraft(created.id, as)
          const strangerRead = yield* Effect.flip(
            candidates.readDraft(created.id, f.principal(f.authorB)),
          )
          return { unpublished, published, strangerRead }
        }),
      ),
    )
    expect(outcome.unpublished).toMatchObject({
      name: '认定分值',
      archived: false,
      draftRevision: 2,
      draftSourceTs: IDENTITY,
      draftTests: [{ name: '三分', input: { value: '3.00' }, expected: '3' }],
      latestVersion: null,
    })
    expect(outcome.published.latestVersion).toMatchObject({
      versionNo: 1,
      inputSchema: { properties: { value: expect.objectContaining({ title: '分值' }) } },
    })
    expect(outcome.strangerRead._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
  }, 180_000)

  it("draws on the allowance a person's own runs draw on, and no one else's", async () => {
    const gate: Gate = {
      held: Ref.makeUnsafe(0),
      bothHeld: Deferred.makeUnsafe<void>(),
      open: Deferred.makeUnsafe<void>(),
    }
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-allowance')
          const candidates = yield* FormulaCandidates
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const created = yield* library.createFunction(f.t, { name: '认定分值' }, as)
          // A holds both of their runs - one from the editor, one candidate -
          // inside the compiler, and they stay there until the gate opens
          const held = yield* Effect.forkChild(
            Effect.all(
              [
                library.evaluateDraft(f.t, created.id, `${GATED}${IDENTITY}`, CASES, as),
                candidates.evaluate(`${GATED}${IDENTITY}`, CASES, as),
              ],
              { concurrency: 'unbounded' },
            ),
          )
          yield* Deferred.await(gate.bothHeld)
          // a third from A is refused, whichever door it comes through
          const third = yield* Effect.flip(candidates.evaluate(IDENTITY, CASES, as))
          // while A is full, B takes a seat of their own and finishes
          const other = yield* candidates.evaluate(IDENTITY, CASES, f.principal(f.authorB))
          yield* Deferred.succeed(gate.open, undefined)
          const [draft, candidate] = yield* Fiber.join(held)
          return { third, other, draft, candidate }
        }),
        gate,
      ),
    )
    expect(outcome.third._tag).toBe('ASSESSMENT_FORMULA_AUTHORING_BUSY')
    expect(outcome.other.results[0]!.actual).toBe('3')
    // A's held runs were only waiting, and finish once let through
    expect(outcome.draft.results[0]!.actual).toBe('3')
    expect(outcome.candidate.results[0]!.actual).toBe('3')
  }, 180_000)
})
