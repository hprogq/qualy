import { inspect } from 'node:util'
import { Deferred, Effect, Exit, Fiber, Layer, Ref } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { sandboxLocalLayer } from '@qualy/plugin-sandbox/engine/testkit'
import { formulaAuthoringLocalLayer } from '@qualy/plugin-assessment-formula/testkit'
import { SOURCE_LIMIT } from '@qualy/sandbox-rpc'
import type { Rbac } from '@qualy/rbac-contract/effect'
import { FormulaCandidates, MAX_EVALUATION_CASES } from '../src/plugin.ts'
import { FormulaAuthoring } from '../src/server/authoring.ts'
import { bindingCatalogLayer } from '../src/server/binding-catalog.ts'
import { candidatesLayer } from '../src/server/candidates.ts'
import { FormulaSettings } from '../src/server/config.ts'
import { FormulaLibrary, layer as formulaLayer } from '../src/server/library.ts'
import { TESTS_LIMIT } from '../src/server/library/limits.ts'
import { one, seedFormulaFixture, servicesFor } from './support/stack.ts'
import { scoringBudgetLayer } from '../src/scoring/budget.ts'

// A candidate is a source in nobody's library: another plugin proposes it,
// and the narrow face tries it. What is held here is that the face is the
// editor's own try-run and nothing beside it - the same capability, the same
// compiler and evaluator, the same allowance - and that trying keeps nothing.
// A publication and a binding go the same way: worked out by the library,
// for its author alone, and written only when it is said to be.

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

const stack = (url: string, gate?: Gate, authoring = true) =>
  candidatesLayer.pipe(
    Layer.provideMerge(
      formulaLayer.pipe(
        Layer.provide(sandboxLocalLayer({ size: 1, variant: 'release' })),
        Layer.provide(gatedAuthoring(gate)),
      ),
    ),
    Layer.provideMerge(bindingCatalogLayer),
    Layer.provideMerge(Layer.succeed(FormulaSettings, FormulaSettings.of({ authoring }))),
    Layer.provideMerge(servicesFor(url)),
    Layer.provideMerge(scoringBudgetLayer),
  )

const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, FormulaCandidates | FormulaLibrary | Rbac | Orm>,
  gate?: Gate,
  authoring?: boolean,
) =>
  Effect.runPromiseExit(
    Effect.provide(effect, stack(url, gate, authoring) as never) as Effect.Effect<A, E>,
  )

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

  it('works a publication out without writing it, and writes it when it is said to', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fc-publication')
          const candidates = yield* FormulaCandidates
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const tests = [{ name: '三分', input: { value: '3.00' }, expected: '3' }]
          const { functionId, draftRevision } = yield* candidates.createDraft(
            { name: '认定分值', source: IDENTITY, tests },
            as,
          )
          const versions = Effect.map(library.listVersions(f.t, functionId, {}, as), ({ items }) =>
            items.map(({ versionNo, releaseName }) => [versionNo, releaseName]),
          )
          const ask = (name: string, revision = draftRevision, who = as) =>
            candidates.publication({ functionId, revision, name, notes: null }, who)
          const { write, ...worked } = yield* ask('初版')
          const before = yield* versions
          // whoever asked keeps their own side of it in the same transaction
          const undone = yield* Effect.flip(
            transaction(Effect.andThen(write, Effect.fail('not kept' as const))),
          )
          const undoneLeft = yield* versions
          const written = yield* write
          const again = yield* ask('初版')
          const renamed = yield* Effect.flip(ask('二版'))
          const stranger = yield* Effect.flip(ask('初版', draftRevision, f.principal(f.authorB)))

          // another draft over it: the name is taken, and one that moves
          // while somebody makes up their mind is not what they agreed to
          const next = yield* library.updateDraft(
            f.t,
            functionId,
            {
              expectedDraftRevision: draftRevision,
              draftSourceTs: IDENTITY.replace("'10.00'", "'20.00'"),
            },
            as,
          )
          const taken = yield* Effect.flip(ask('初版', next.draftRevision))
          const second = yield* ask('二版', next.draftRevision)
          yield* library.updateDraft(
            f.t,
            functionId,
            {
              expectedDraftRevision: next.draftRevision,
              draftSourceTs: IDENTITY.replace("'10.00'", "'30.00'"),
            },
            as,
          )
          const moved = yield* Effect.flip(second.write)
          return {
            worked,
            before,
            undone,
            undoneLeft,
            written,
            again: { versionNo: again.versionNo, made: again.made },
            renamed,
            stranger,
            taken,
            second: { versionNo: second.versionNo, made: second.made },
            moved,
            left: yield* versions,
          }
        }),
      ),
    )
    expect(outcome.worked).toMatchObject({
      name: '认定分值',
      releaseName: '初版',
      releaseNotes: null,
      versionNo: 1,
      made: false,
      examples: 1,
    })
    expect(Object.keys(outcome.worked.inputSchema.properties)).toEqual(['value'])
    expect(outcome.before).toEqual([])
    expect(outcome.undone).toBe('not kept')
    expect(outcome.undoneLeft).toEqual([])
    expect(outcome.written.versionNo).toBe(1)
    expect(outcome.again).toEqual({ versionNo: 1, made: true })
    expect(outcome.renamed._tag).toBe('ASSESSMENT_FORMULA_VERSION_UNCHANGED')
    expect(outcome.stranger._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
    expect(outcome.taken._tag).toBe('ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN')
    expect(outcome.second).toEqual({ versionNo: 2, made: false })
    expect(outcome.moved._tag).toBe('ASSESSMENT_FORMULA_DRAFT_CONFLICT')
    expect(outcome.left).toEqual([[1, '初版']])
  }, 180_000)

  it('offers an author what they published, and says what a question is scored by', async () => {
    const work = Effect.fn('test.binding')(function* (slug: string) {
      const f = yield* seedFormulaFixture(slug)
      const candidates = yield* FormulaCandidates
      const library = yield* FormulaLibrary
      const as = f.principal(f.authorA)
      const tests = [{ name: '三分', input: { value: '3.00' }, expected: '3' }]
      const { functionId } = yield* candidates.createDraft(
        { name: '认定分值', source: IDENTITY, tests },
        as,
      )
      const publish = (revision: number, name: string) =>
        Effect.flatMap(
          candidates.publication({ functionId, revision, name, notes: null }, as),
          ({ write }) => write,
        )
      const offered = (versionNo?: number, who = as) =>
        candidates.bindable(functionId, versionNo, who)
      return { f, candidates, library, as, functionId, publish, offered }
    })
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, candidates, library, as, functionId, publish, offered } =
            yield* work('fc-binding')
          const unpublished = yield* Effect.flip(offered())
          yield* publish(1, '初版')
          yield* library.updateDraft(
            f.t,
            functionId,
            {
              expectedDraftRevision: 1,
              draftSourceTs: IDENTITY.replace("'10.00'", "'20.00'"),
            },
            as,
          )
          yield* publish(2, '二版')
          const newest = yield* offered()
          const first = yield* offered(1)
          const missing = yield* Effect.flip(offered(3))
          const stranger = yield* Effect.flip(offered(undefined, f.principal(f.authorB)))
          const bound = {
            mine: yield* candidates.bound(first.calculator, as),
            theirs: yield* candidates.bound(first.calculator, f.principal(f.authorB)),
            fixed: yield* candidates.bound({ ref: 'fixed@1', config: { value: '3' } }, as),
            unreadable: yield* candidates.bound({ ref: 'formula@1', config: {} }, as),
          }
          // who may write formulas is one thing, who may use their own another
          yield* f.revokeAuthoring(f.authorA)
          const afterwards = yield* offered()
          yield* runSql(
            sql`update assessment_formula_functions set archived_at = now() where id = ${functionId}`,
          )
          const archived = yield* Effect.flip(offered())
          const kept = yield* candidates.bound(first.calculator, as)
          return {
            unpublished,
            newest,
            first,
            missing,
            stranger,
            bound,
            afterwards,
            archived,
            kept,
            functionId,
          }
        }),
      ),
    )
    expect(outcome.unpublished.reason).toBe('never-published')
    expect(outcome.newest).toMatchObject({
      functionId: outcome.functionId,
      name: '认定分值',
      versionNo: 2,
      inputSchema: { properties: { value: { title: '分值' } } },
      calculator: { ref: 'formula@1' },
    })
    expect(outcome.first.versionNo).toBe(1)
    expect(outcome.missing.reason).toBe('version-not-found')
    expect(outcome.stranger.reason).toBe('function-not-found')
    expect(outcome.bound).toMatchObject({
      mine: { name: '认定分值', versionNo: 1, own: true, calculator: outcome.first.calculator },
      theirs: { name: '认定分值', versionNo: 1, own: false },
      fixed: null,
      unreadable: null,
    })
    expect(outcome.afterwards.versionNo).toBe(2)
    expect(outcome.archived.reason).toBe('function-archived')
    // a question that runs it goes on saying so
    expect(outcome.kept).toMatchObject({ name: '认定分值', own: false })

    const closed = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { publish, offered } = yield* work('fc-binding-closed')
          yield* publish(1, '初版')
          return yield* Effect.flip(offered())
        }),
        undefined,
        false,
      ),
    )
    expect(closed.reason).toBe('binding-closed')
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
