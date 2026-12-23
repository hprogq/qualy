import { inspect } from 'node:util'
import { Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Orm } from '@qualy/plugin-database/server'
import { sandboxLocalLayer } from '@qualy/plugin-sandbox/engine/testkit'
import { formulaAuthoringLocalLayer } from '@qualy/plugin-assessment-formula/testkit'
import type { Rbac } from '@qualy/rbac-contract/effect'
import { FormulaAuthoring } from '../src/server/authoring.ts'
import { FormulaLibrary, layer as formulaLayer } from '../src/server/library.ts'
import { FormulaRuntimeStore, runtimeStoreLayer } from '../src/server/runtime-store.ts'
import { one, seedFormulaFixture, servicesFor } from './support/stack.ts'
import { scoringBudgetLayer } from '../src/scoring/budget.ts'

// The library end to end on a real database: authoring, optimistic
// concurrency, the whole publish pipeline (typecheck, bundle, sandbox
// contract, examples) and the frozen version row it produces. What the
// pipeline's stages each refuse is pinned by the bundler and artifact
// suites; here it is the service's own composition and records.

const stack = (url: string) =>
  Layer.mergeAll(
    formulaLayer.pipe(
      Layer.provide(sandboxLocalLayer({ size: 1, variant: 'release' })),
      Layer.provide(formulaAuthoringLocalLayer),
    ),
    runtimeStoreLayer,
  ).pipe(Layer.provideMerge(servicesFor(url)), Layer.provideMerge(scoringBudgetLayer))

const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, FormulaLibrary | FormulaRuntimeStore | Rbac | Orm>,
) => Effect.runPromiseExit(Effect.provide(effect, stack(url) as never) as Effect.Effect<A, E>)

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

/** the refusal an exit carries, or undefined where it succeeded */
const errorOf = <E>(exit: Exit.Exit<unknown, unknown>): E | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  for (const reason of exit.cause.reasons) if (reason._tag === 'Fail') return reason.error as E
  return undefined
}

const seed = seedFormulaFixture

const IDENTITY = `import { Schema, defineFormula } from '@qualy/formula'

export default defineFormula({
  input: Schema.input({
    value: Schema.decimal({ minimum: '0.00', maximum: '10.00', maxScale: 2, title: '分值' }),
  }),
  output: Schema.scoreAmount({ maxScale: 2 }),
  run: (input) => input.value,
})
`

describe.runIf(postgresAvailable)('the formula library', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-formula')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('authors, publishes and freezes an identity formula end to end', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-publish')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* library.createFunction(
            f.t,
            { name: '认定分值', description: '直接采用认定分值' },
            as,
          )
          const drafted = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: created.draftRevision,
              draftSourceTs: IDENTITY,
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          const version = yield* library.publish(
            f.t,
            created.id,
            {
              expectedDraftRevision: drafted.draftRevision,
              releaseName: `release ${drafted.draftRevision}`,
            },
            as,
          )
          const detail = {
            ...(yield* library.getFunction(f.t, created.id, as)),
            versions: (yield* library.listVersions(f.t, created.id, {}, as)).items,
          }
          const listed = yield* library.listFunctions(f.t, {}, as)
          return { created, version, detail, listed }
        }),
      ),
    )
    expect(outcome.version.versionNo).toBe(1)
    for (const hash of [
      outcome.version.sourceSha256,
      outcome.version.runtimeSha256,
      outcome.version.contractSha256,
      outcome.version.formulaRuntimeSha256,
    ])
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(outcome.version.formulaAbiVersion).toBe(1)
    expect(outcome.version.typescriptVersion).toContain('7.')
    expect(outcome.version.esbuildVersion).toMatch(/^\d+\./)
    expect(outcome.version.quickjsEngineVersion).toContain('quickjs')
    expect(outcome.version.testReport).toEqual([
      { name: 'three', passed: true, expected: '3', actual: '3' },
    ])
    expect(outcome.detail.versions.map((row) => row.versionNo)).toEqual([1])
    expect(outcome.listed.items.map((row) => row.latestVersionNo)).toEqual([1])
  }, 120_000)

  // The column is microsecond and an ISO string of a Date is millisecond, so
  // a page boundary landing inside a millisecond used to exclude every row
  // written in it - and rows written together share one.
  it('walks a page boundary that falls inside one millisecond', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-cursor')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          for (const name of ['One', 'Two', 'Three']) {
            yield* library.createFunction(f.t, { name }, as)
          }
          // what a write in one transaction leaves behind, to the microsecond
          yield* runSql(sql`
            update assessment_formula_functions
               set updated_at = '2026-03-01 10:00:00.123456+00'
             where tenant_id = ${f.t}`)
          const walked: string[] = []
          for (let page = 1; page <= 5; page++) {
            const listed: {
              items: readonly { name: string }[]
              page: number
              pageSize: number
              total: number
            } = yield* library.listFunctions(f.t, { limit: '1', page: String(page) }, as)
            for (const item of listed.items) walked.push(item.name)
            if (listed.page * listed.pageSize >= listed.total) break
          }
          const last = yield* library.listFunctions(f.t, { limit: '2', page: '999' }, as)
          const searched = yield* library.listFunctions(
            f.t,
            { limit: '1', page: '999', search: 'Two' },
            as,
          )
          const literal = yield* library.listFunctions(f.t, { search: '%' }, as)
          return { walked, last, searched, literal }
        }),
      ),
    )
    expect([...outcome.walked].sort()).toEqual(['One', 'Three', 'Two'])
    expect(outcome.last).toMatchObject({ total: 3, page: 2, pageSize: 2 })
    expect(outcome.last.items).toHaveLength(1)
    expect(outcome.searched).toMatchObject({ total: 1, page: 1, pageSize: 1 })
    expect(outcome.searched.items.map((row) => row.name)).toEqual(['Two'])
    expect(outcome.literal).toMatchObject({ total: 0, page: 1, items: [] })
  }, 120_000)

  it('refuses to publish while a parameter has no words a reader could go by', async () => {
    const refused = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-untitled')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* library.createFunction(f.t, { name: '无题' }, as)
          const drafted = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: created.draftRevision,
              // the same arithmetic, with the parameter's title left off
              draftSourceTs: IDENTITY.replace(", title: '分值'", ''),
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          return yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              { expectedDraftRevision: drafted.draftRevision, releaseName: 'first' },
              as,
            ),
          )
        }),
      ),
    )
    // a version people configure questions by, without ever seeing the
    // source, has to name its parameters for them
    expect(refused._tag).toBe('ASSESSMENT_FORMULA_CONTRACT_INVALID')
    expect(
      ((refused as { issues?: readonly { reason: string }[] }).issues ?? []).map(
        (one) => one.reason,
      ),
    ).toEqual(['parameter-title-missing'])
  }, 120_000)

  it('deletes a draft nobody published, and refuses once one exists', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-delete')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          // one the author thought better of: a draft and its revisions, and
          // nothing anybody could have been scored by
          const draftOnly = yield* library.createFunction(f.t, { name: '试一下' }, as)
          yield* library.updateDraft(
            f.t,
            draftOnly.id,
            { expectedDraftRevision: draftOnly.draftRevision, draftSourceTs: IDENTITY },
            as,
          )
          const revisionsBefore = yield* library.listDraftRevisions(f.t, draftOnly.id, {}, as)
          // the revision this caller was looking at, like every other write
          const stale = yield* Effect.flip(
            library.deleteFunction(f.t, draftOnly.id, draftOnly.draftRevision, as),
          )
          const current = yield* library.getFunction(f.t, draftOnly.id, as)
          const removed = yield* library.deleteFunction(
            f.t,
            draftOnly.id,
            current.function.draftRevision,
            as,
          )
          const gone = yield* Effect.flip(library.getFunction(f.t, draftOnly.id, as))
          const revisionRows = yield* runSql<{ left: number }>(sql`
            select count(*)::int as left
            from assessment_formula_draft_revisions
            where function_id = ${draftOnly.id}
          `)

          // and one that has been published: archiving is what stops it
          const published = yield* library.createFunction(f.t, { name: '已发布' }, as)
          const drafted = yield* library.updateDraft(
            f.t,
            published.id,
            {
              expectedDraftRevision: published.draftRevision,
              draftSourceTs: IDENTITY,
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          yield* library.publish(
            f.t,
            published.id,
            { expectedDraftRevision: drafted.draftRevision, releaseName: 'first' },
            as,
          )
          const refused = yield* Effect.flip(
            library.deleteFunction(f.t, published.id, drafted.draftRevision, as),
          )
          const stands = yield* library.getFunction(f.t, published.id, as)
          return {
            revisionsBefore: revisionsBefore.items.length,
            stale,
            removed,
            gone: gone._tag,
            revisionRows: revisionRows.rows,
            refused: refused._tag,
            stands: stands.function.latestVersionNo,
          }
        }),
      ),
    )
    expect(outcome.revisionsBefore).toBeGreaterThan(0)
    // a tab that had not seen the save cannot take it away: deleting is the
    // one act that ends the draft AND its whole history
    expect(outcome.stale).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
      draftRevision: 2,
    })
    expect(outcome.removed).toEqual({ deleted: true })
    expect(outcome.gone).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
    // the draft's own history went with it
    expect(outcome.revisionRows).toEqual([{ left: 0 }])
    expect(outcome.refused).toBe('ASSESSMENT_FORMULA_FUNCTION_PUBLISHED')
    expect(outcome.stands).toBe(1)
  }, 120_000)

  it('makes deleting and publishing take turns, whichever arrives first', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-delete-race')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const made = yield* library.createFunction(f.t, { name: '同时' }, as)
          const drafted = yield* library.updateDraft(
            f.t,
            made.id,
            {
              expectedDraftRevision: made.draftRevision,
              draftSourceTs: IDENTITY,
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          // Both at once, on the row that protects published versions. The
          // delete used to read "no publication yet" without holding the
          // function, so a publish committing in between turned the foreign
          // key into a defect instead of the refusal it exists to produce.
          const [published, deleted] = yield* Effect.all(
            [
              Effect.exit(
                library.publish(
                  f.t,
                  made.id,
                  { expectedDraftRevision: drafted.draftRevision, releaseName: 'first' },
                  as,
                ),
              ),
              Effect.exit(library.deleteFunction(f.t, made.id, drafted.draftRevision, as)),
            ],
            { concurrency: 2 },
          )
          const left = yield* runSql<{ left: number }>(sql`
            select count(*)::int as left
            from assessment_formula_functions where id = ${made.id}
          `)
          const versions = yield* runSql<{ left: number }>(sql`
            select count(*)::int as left
            from assessment_formula_versions where function_id = ${made.id}
          `)
          return { published, deleted, left: left.rows, versions: versions.rows }
        }),
      ),
    )
    const publishedOk = Exit.isSuccess(outcome.published)
    const deletedOk = Exit.isSuccess(outcome.deleted)
    // exactly one of them happened, and the world agrees with whichever it was
    expect(publishedOk !== deletedOk).toBe(true)
    if (publishedOk) {
      // the delete lost: it is told the formula is published, never a defect
      expect(errorOf<{ _tag: string }>(outcome.deleted)?._tag).toBe(
        'ASSESSMENT_FORMULA_FUNCTION_PUBLISHED',
      )
      expect(outcome.left).toEqual([{ left: 1 }])
      expect(outcome.versions).toEqual([{ left: 1 }])
    } else {
      // the publish lost: the formula it would have published is gone
      expect(errorOf<{ _tag: string }>(outcome.published)?._tag).toBe(
        'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
      )
      expect(outcome.left).toEqual([{ left: 0 }])
      expect(outcome.versions).toEqual([{ left: 0 }])
    }
  }, 180_000)

  it('refuses to publish what does not hold: types, examples, stale drafts', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-refusals')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* library.createFunction(f.t, { name: 'Broken' }, as)

          // a draft that compiles and carries no examples: publishing has
          // nothing proven
          const exampleless = yield* library.updateDraft(
            f.t,
            created.id,
            { expectedDraftRevision: created.draftRevision, draftSourceTs: IDENTITY },
            as,
          )
          const untested = yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              {
                expectedDraftRevision: exampleless.draftRevision,
                releaseName: `release ${exampleless.draftRevision}`,
              },
              as,
            ),
          )

          const badTyped = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: exampleless.draftRevision,
              draftSourceTs: IDENTITY.replace('(input) => input.value', '(input) => true'),
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          const misTyped = yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              {
                expectedDraftRevision: badTyped.draftRevision,
                releaseName: `release ${badTyped.draftRevision}`,
              },
              as,
            ),
          )

          const wrongAnswer = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: badTyped.draftRevision,
              draftSourceTs: IDENTITY,
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '4' }],
            },
            as,
          )
          const failing = yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              {
                expectedDraftRevision: wrongAnswer.draftRevision,
                releaseName: `release ${wrongAnswer.draftRevision}`,
              },
              as,
            ),
          )

          const smuggling = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: wrongAnswer.draftRevision,
              draftSourceTs: `import fs from 'node:fs'\n${IDENTITY}`,
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            as,
          )
          const smuggled = yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              {
                expectedDraftRevision: smuggling.draftRevision,
                releaseName: `release ${smuggling.draftRevision}`,
              },
              as,
            ),
          )

          const stale = yield* Effect.flip(
            library.updateDraft(
              f.t,
              created.id,
              { expectedDraftRevision: 1, draftSourceTs: IDENTITY },
              as,
            ),
          )
          return { untested, misTyped, failing, smuggled, stale }
        }),
      ),
    )
    expect(outcome.untested._tag).toBe('ASSESSMENT_FORMULA_TEST_FAILED')
    expect(outcome.misTyped._tag).toBe('ASSESSMENT_FORMULA_TYPECHECK_FAILED')
    expect(
      (outcome.misTyped as { diagnostics: readonly { code: string }[] }).diagnostics.length,
    ).toBeGreaterThan(0)
    expect(outcome.smuggled._tag).toBe('ASSESSMENT_FORMULA_SOURCE_REFUSED')
    expect(outcome.smuggled).toMatchObject({ reason: 'import', specifier: 'node:fs' })
    expect(outcome.failing._tag).toBe('ASSESSMENT_FORMULA_TEST_FAILED')
    expect(
      (outcome.failing as { report: readonly { passed: boolean; actual?: string }[] }).report,
    ).toEqual([{ name: 'three', passed: false, expected: '4', actual: '3' }])
    expect(outcome.stale._tag).toBe('ASSESSMENT_FORMULA_DRAFT_CONFLICT')
  }, 120_000)

  it('answers a forged contract with a refusal, never a host-side defect', async () => {
    // the type system is not a trust boundary: an assertion can hand the
    // extractor input: undefined, and every validator on the host must
    // fail closed into a 422 instead of throwing
    const forged = `import { Schema, defineFormula } from '@qualy/formula'

const definition = defineFormula({
  input: Schema.input({}),
  output: Schema.scoreAmount({ maxScale: 2 }),
  run: (_input, q) => q.decimal.fromInteger(0),
})

export default { ...definition, input: undefined } as unknown as typeof definition
`
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-forged')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* library.createFunction(f.t, { name: 'Forged' }, as)
          const drafted = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: created.draftRevision,
              draftSourceTs: forged,
              draftTests: [{ name: 'zero', input: {}, expected: '0' }],
            },
            as,
          )
          return yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              {
                expectedDraftRevision: drafted.draftRevision,
                releaseName: `release ${drafted.draftRevision}`,
              },
              as,
            ),
          )
        }),
      ),
    )
    expect(outcome._tag).toBe('ASSESSMENT_FORMULA_CONTRACT_INVALID')
    expect((outcome as { issues: readonly { path: string; reason: string }[] }).issues).toEqual([
      { path: 'input', reason: 'not-an-object' },
    ])
  }, 120_000)

  it('refuses a contract whose patterns weigh megabytes, before it compiles them all', async () => {
    // a few bytes each, inside the dialect and its instruction ceiling: every
    // repetition of a letter class copies the whole Unicode letter table
    const parameters = Array.from(
      { length: 8 },
      (_, index) =>
        `    p${String(index)}: Schema.text({ pattern: '^\\\\pL{200}${String(index)}', title: '参数${String(index)}' }),`,
    ).join('\n')
    const heavy = `import { Schema, defineFormula } from '@qualy/formula'

export default defineFormula({
  input: Schema.input({
${parameters}
  }),
  output: Schema.scoreAmount({ maxScale: 2 }),
  run: (_input, q) => q.decimal.fromInteger(0),
})
`
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-heavy-patterns')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* library.createFunction(f.t, { name: 'Heavy' }, as)
          return yield* Effect.flip(library.previewDraft(f.t, created.id, heavy, as))
        }),
      ),
    )
    expect(outcome._tag).toBe('ASSESSMENT_FORMULA_CONTRACT_INVALID')
    const issues = (outcome as { issues: readonly { path: string; reason: string }[] }).issues
    expect(issues).toHaveLength(1)
    expect(issues[0]!.reason).toBe('pattern-too-complex')
    expect(issues[0]!.path).toMatch(/^input\.properties\.p\d\.pattern$/)
  }, 120_000)

  it('judges what came back against the output contract, and types each failure', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-output-contract')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* library.createFunction(
            f.t,
            { name: '越界公式', description: '' },
            as,
          )
          // the contract admits at most 5.00; the body answers 7 for a large
          // enough input - schema-legal everywhere, broken only at runtime
          const source = `import { Schema, defineFormula } from '@qualy/formula'

export default defineFormula({
  input: Schema.input({
    ordinal: Schema.integer({ minimum: 1, maximum: 10, title: '序位' }),
  }),
  output: Schema.decimal({ minimum: '0.00', maximum: '5.00', maxScale: 2 }),
  run: (input, q) => {
    if (input.ordinal > 9) q.fail('x'.repeat(100000))
    if (input.ordinal > 8) q.decimal.quantize(q.decimal.fromInteger(1), -1)
    return q.decimal.fromInteger(input.ordinal)
  },
})
`
          const evaluated = yield* library.evaluateDraft(
            f.t,
            created.id,
            source,
            [
              { input: { ordinal: 3 } },
              { input: { ordinal: 7 } },
              { input: { ordinal: 10 } },
              { input: { ordinal: 9 } },
            ],
            as,
          )
          return evaluated.results
        }),
      ),
    )
    const [fine, violating, refused, misused] = outcome
    // a legal answer flows through untouched
    expect(fine!.actual).toBe('3')
    // an answer past the contract is an output problem, never a normal actual
    expect(violating!.actual).toBeUndefined()
    expect(violating!.problems).toEqual([
      { at: 'output', reason: 'x-qualy-maximum', constraint: '5' },
    ])
    // a business refusal arrives as one, its words capped at the source
    expect(refused!.refusal).toHaveLength(2048)
    expect(refused!.defect).toBeUndefined()
    // misusing the SDK is the formula crashing, never a polite refusal
    expect(misused!.defect).toBeDefined()
    expect(misused!.refusal).toBeUndefined()
  }, 120_000)

  it('refuses an artifact whose formula abi this host does not speak', async () => {
    const outcome = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const f = yield* seed('fx-abi-drift')
        const library = yield* FormulaLibrary
        const as = f.principal(f.admin)
        const created = yield* library.createFunction(
          f.t,
          { name: '旧编译器', description: '' },
          as,
        )
        return yield* Effect.exit(library.previewDraft(f.t, created.id, IDENTITY, as))
      }).pipe(
        Effect.provide(
          formulaLayer.pipe(
            Layer.provide(sandboxLocalLayer({ size: 1, variant: 'release' })),
            // an authoring sidecar from before this host's ABI: the artifact
            // it hands back is real, its identity is not one we may record
            Layer.provide(
              Layer.effect(
                FormulaAuthoring,
                Effect.gen(function* () {
                  const real = yield* Effect.provide(
                    FormulaAuthoring as Effect.Effect<
                      typeof FormulaAuthoring.Service,
                      never,
                      FormulaAuthoring
                    >,
                    formulaAuthoringLocalLayer,
                  )
                  return {
                    compile: (source: string) =>
                      Effect.map(real.compile(source), (compiled) => ({
                        ...compiled,
                        formulaAbiVersion: compiled.formulaAbiVersion + 1,
                      })),
                  }
                }),
              ),
            ),
            Layer.provideMerge(servicesFor(db.url)),
            Layer.provideMerge(scoringBudgetLayer),
          ),
        ),
      ),
    )
    const preview = ok(outcome)
    expect(Exit.isFailure(preview)).toBe(true)
    if (Exit.isFailure(preview)) {
      const failure = preview.cause as { reasons?: readonly { error?: { _tag?: string } }[] }
      expect(failure.reasons?.[0]?.error?._tag).toBe('ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE')
    }
  }, 120_000)

  it("keeps one author out of another author's work, capability or no", async () => {
    // Two people who hold the SAME capability: what separates them is
    // authorship alone, and to somebody who did not write it a formula is
    // not forbidden, it is absent.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-ownership')
          const library = yield* FormulaLibrary
          const a = f.principal(f.authorA)
          const b = f.principal(f.authorB)
          const mine = yield* library.createFunction(f.t, { name: 'Private' }, a)
          const theirs = yield* library.createFunction(f.t, { name: 'Theirs' }, b)

          const listedByA = yield* library.listFunctions(f.t, {}, a)
          const listedByB = yield* library.listFunctions(f.t, {}, b)
          const read = yield* Effect.flip(library.getFunction(f.t, mine.id, b))
          const edited = yield* Effect.flip(
            library.updateDraft(
              f.t,
              mine.id,
              { expectedDraftRevision: mine.draftRevision, draftSourceTs: IDENTITY },
              b,
            ),
          )
          const archived = yield* Effect.flip(library.setStatus(f.t, mine.id, 'archived', b))
          const published = yield* Effect.flip(
            library.publish(
              f.t,
              mine.id,
              {
                expectedDraftRevision: mine.draftRevision,
                releaseName: `release ${mine.draftRevision}`,
              },
              b,
            ),
          )
          // and somebody with no capability at all
          const outsider = yield* Effect.flip(
            library.listFunctions(f.t, {}, f.principal(f.bystander)),
          )
          return {
            mine: mine.id,
            theirs: theirs.id,
            listedByA: listedByA.items.map((row) => row.id),
            listedByB: listedByB.items.map((row) => row.id),
            read: read._tag,
            edited: edited._tag,
            archived: archived._tag,
            published: published._tag,
            outsider: outsider._tag,
          }
        }),
      ),
    )

    // each author's list is their own work
    expect(outcome.listedByA).toEqual([outcome.mine])
    expect(outcome.listedByB).toEqual([outcome.theirs])
    // and every road to somebody else's formula reads as absence, not as a
    // refusal that would confirm it exists
    for (const tag of [outcome.read, outcome.edited, outcome.archived, outcome.published]) {
      expect(tag).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
    }
    // holding no capability is a different answer: there is nothing to be
    // absent from
    expect(outcome.outsider).toBe('ACCESS_DENIED')
  }, 120_000)

  it('closes the whole authoring plane when the capability goes, and touches nothing published', async () => {
    // Revoking "may write formulas" must not leave every URL still working.
    // It also must not reach into what was already published: a version is
    // an immutable record that questions may be running, and the person's
    // authority to write more of them has nothing to do with it.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('fx-capability')
          const library = yield* FormulaLibrary
          const store = yield* FormulaRuntimeStore
          const a = f.principal(f.authorA)
          const created = yield* library.createFunction(f.t, { name: 'Mine' }, a)
          const drafted = yield* library.updateDraft(
            f.t,
            created.id,
            {
              expectedDraftRevision: created.draftRevision,
              draftSourceTs: IDENTITY,
              draftTests: [{ name: 'three', input: { value: '3.00' }, expected: '3' }],
            },
            a,
          )
          const version = yield* library.publish(
            f.t,
            created.id,
            {
              expectedDraftRevision: drafted.draftRevision,
              releaseName: `release ${drafted.draftRevision}`,
            },
            a,
          )
          const versionId = one<{ id: string }>(
            yield* runSql(sql`
              select id from assessment_formula_versions
              where tenant_id = ${f.t} and function_id = ${created.id}`),
          ).id

          yield* f.revokeAuthoring(f.authorA)

          const listed = yield* Effect.flip(library.listFunctions(f.t, {}, a))
          const read = yield* Effect.flip(library.getFunction(f.t, created.id, a))
          const edited = yield* Effect.flip(
            library.updateDraft(
              f.t,
              created.id,
              { expectedDraftRevision: drafted.draftRevision, draftSourceTs: IDENTITY },
              a,
            ),
          )
          const archived = yield* Effect.flip(library.setStatus(f.t, created.id, 'archived', a))
          const republished = yield* Effect.flip(
            library.publish(
              f.t,
              created.id,
              {
                expectedDraftRevision: drafted.draftRevision,
                releaseName: `release ${drafted.draftRevision}`,
              },
              a,
            ),
          )
          const createdAgain = yield* Effect.flip(library.createFunction(f.t, { name: 'Next' }, a))
          // the published fact itself, read the way a scorer reads it
          const resolved = yield* store.resolve({ tenantId: f.t, versionId })

          return {
            tags: [listed, read, edited, archived, republished, createdAgain].map(
              (error) => (error as { _tag: string })._tag,
            ),
            contract: resolved.contractSha256,
            published: version.contractSha256,
          }
        }),
      ),
    )

    // every road through the authoring plane, closed by the same answer
    expect(outcome.tags).toEqual(Array(6).fill('ACCESS_DENIED'))
    // and the version they published before is exactly as it was
    expect(outcome.contract).toBe(outcome.published)
  }, 120_000)
})
