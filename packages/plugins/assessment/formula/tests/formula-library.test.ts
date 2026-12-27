import { Deferred, Effect, Exit, Fiber } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { SandboxUnavailable } from '@qualy/plugin-sandbox/service'
import { inspectProgram } from '@qualy/program'
import { FormulaLibrary } from '../src/server/library.ts'
import { FormulaRuntimeStore } from '../src/server/runtime-store.ts'
import {
  createFormula,
  DOUBLED,
  type Draft,
  draftedFormula,
  IDENTITY,
  plainOver,
  ok,
  PARAMETERS,
  refusalOf,
  restore,
  run,
  save,
  publish,
  publishedFormula,
  written,
} from './support/library.ts'
import { seedFormulaFixture } from './support/stack.ts'

// A person's formulas end to end on a real database: written, tried,
// published and frozen, and who may do which. What is written over time is
// formula-history.test.ts.

describe.runIf(postgresAvailable)('the formula library', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-formula')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('publishes a draft as a version that holds everything it was proved with', async () => {
    const { version, detail, versions, listed } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-publish')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const drafted = yield* draftedFormula(as, '认定分值')
          const version = yield* publish(as, drafted.id, drafted.draftRevision, '春季规则')
          return {
            version,
            detail: yield* library.getFunction(drafted.id, as),
            versions: yield* library.listVersions(drafted.id, {}, as),
            listed: yield* library.listFunctions({}, as),
          }
        }),
      ),
    )
    expect(version).toMatchObject({
      versionNo: 1,
      language: 'plain',
      source: IDENTITY.source,
      examples: IDENTITY.examples,
      exampleReport: [{ name: 'three', expected: '3', outcome: 'amount', amount: '3' }],
      // what compiled it, in the language's own words
      toolchain: { plain: '1' },
    })
    expect(version.parameters).toMatchObject(PARAMETERS)
    expect(version.contentSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(version.programSha256).toMatch(/^[0-9a-f]{64}$/)
    // the program itself, for a page to try the version with
    expect(inspectProgram(Buffer.from(version.program, 'base64'))).toEqual([])
    expect(detail).toMatchObject({ versionCount: 1, copiedFrom: null })
    expect(versions.items.map((row) => row.versionNo)).toEqual([1])
    expect(listed.items.map((row) => [row.latestVersionNo, row.latestReleaseName])).toEqual([
      [1, '春季规则'],
    ])
  })

  // The column is microsecond and an ISO string of a Date is millisecond, so
  // a page boundary landing inside a millisecond used to exclude every row
  // written in it - and rows written together share one.
  it('walks a page boundary that falls inside one millisecond', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-cursor')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          for (const name of ['One', 'Two', 'Three']) yield* createFormula(as, name)
          // what a write in one transaction leaves behind, to the microsecond
          yield* runSql(sql`
            update assessment_formula_functions
               set updated_at = '2026-03-01 10:00:00.123456+00'
             where tenant_id = ${f.t}`)
          const walked: string[] = []
          for (const page of ['1', '2', '3']) {
            const { items } = yield* library.listFunctions({ limit: '1', page }, as)
            walked.push(...items.map((item) => item.name))
          }
          return {
            walked,
            last: yield* library.listFunctions({ limit: '2', page: '999' }, as),
            searched: yield* library.listFunctions({ limit: '1', page: '999', search: 'Two' }, as),
            literal: yield* library.listFunctions({ search: '%' }, as),
          }
        }),
      ),
    )
    expect(outcome.walked.toSorted()).toEqual(['One', 'Three', 'Two'])
    expect(outcome.last).toMatchObject({ total: 3, page: 2, pageSize: 2 })
    expect(outcome.last.items).toHaveLength(1)
    expect(outcome.searched).toMatchObject({ total: 1, page: 1, pageSize: 1 })
    expect(outcome.searched.items.map((row) => row.name)).toEqual(['Two'])
    expect(outcome.literal).toMatchObject({ total: 0, page: 1, items: [] })
  })

  it('says how each draft stands, and finds one by what it is told', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-standing')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          yield* createFormula(as, 'empty', { description: '按次数给分' })
          const { functionId: same } = yield* publishedFormula(as, 'same')
          const { functionId: ahead } = yield* publishedFormula(as, 'ahead')
          yield* save(as, ahead, 2, DOUBLED)
          const { functionId: back } = yield* publishedFormula(as, 'back')
          yield* save(as, back, 2, DOUBLED)
          yield* restore(as, back, 3, { kind: 'published-version', versionNo: 1 })
          yield* library.setStatus(same, 'archived', as)
          const names = (given: { search?: string; status?: 'active' | 'archived' }) =>
            Effect.map(library.listFunctions(given, as), ({ items }) =>
              items.map(({ name }) => name).toSorted(),
            )
          return {
            all: (yield* library.listFunctions({}, as)).items,
            active: yield* names({ status: 'active' }),
            archived: yield* names({ status: 'archived' }),
            // a parameter by what people call it, and by its name in the source
            titled: yield* names({ search: '分值' }),
            named: yield* names({ search: 'VALUE', status: 'active' }),
            described: yield* names({ search: '按次' }),
            // what a schema is written in is nobody's to search
            inside: yield* names({ search: 'properties' }),
          }
        }),
      ),
    )
    expect(Object.fromEntries(outcome.all.map((row) => [row.name, row.standing]))).toEqual({
      empty: 'unpublished',
      same: 'same',
      ahead: 'ahead',
      // another revision, and it says what was published
      back: 'same',
    })
    expect(outcome.all.every(({ uses }) => uses.count === 0 && uses.names.length === 0)).toBe(true)
    expect(outcome.active).toEqual(['ahead', 'back', 'empty'])
    expect(outcome.archived).toEqual(['same'])
    expect(outcome.titled).toEqual(['ahead', 'back', 'same'])
    expect(outcome.named).toEqual(['ahead', 'back'])
    expect(outcome.described).toEqual(['empty'])
    expect(outcome.inside).toEqual([])
  })

  it('begins no formula in a language that is not here', async () => {
    const refused = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-language')
          const library = yield* FormulaLibrary
          return yield* Effect.flip(
            library.createFunction(
              { name: 'x', content: { ...written(''), language: 'fortran' } as never },
              f.principal(f.admin),
            ),
          )
        }),
      ),
    )
    expect(refused).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING',
      language: 'fortran',
    })
  })

  it('keeps no draft whose parameters are not what a formula can be told', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-parameters')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* createFormula(as, 'Parameters')
          const given = (parameters: unknown) =>
            Effect.flip(save(as, id, 1, { ...IDENTITY, parameters }))
          const of = (properties: Record<string, unknown>) => ({
            type: 'object',
            properties,
            required: Object.keys(properties),
            additionalProperties: false,
          })
          return {
            refusals: [
              yield* given(null),
              yield* given(of({ 'not a name': { type: 'boolean' } })),
              // an unbounded integer is exactly what the profile refuses
              yield* given(of({ count: { type: 'integer' } })),
              // outside the dialect both sides read a pattern in
              yield* given(of({ code: { type: 'string', maxLength: 8, pattern: '(?<=a)b' } })),
            ],
            // a few bytes each, inside the dialect and its instruction ceiling:
            // every repetition of a letter class copies the whole Unicode
            // letter table
            heavy: yield* given(
              of(
                Object.fromEntries(
                  Array.from({ length: 8 }, (_, index) => [
                    `p${String(index)}`,
                    { type: 'string', maxLength: 400, pattern: `^\\pL{200}${String(index)}` },
                  ]),
                ),
              ),
            ),
            draft: (yield* library.getFunction(id, as)).function,
          }
        }),
      ),
    )
    const issues = outcome.refusals.map((refused) =>
      refused._tag === 'ASSESSMENT_FORMULA_PARAMETERS_INVALID' ? refused.issues : refused,
    )
    expect(issues).toEqual([
      [{ path: '', reason: 'not-an-object' }],
      [{ path: 'properties.not a name', reason: 'formula-name-invalid' }],
      ['minimum', 'maximum'].map((bound) => ({
        path: `properties.count.${bound}`,
        reason: 'integer-bound-missing',
      })),
      [{ path: 'properties.code.pattern', reason: 'pattern-invalid' }],
    ])
    expect(outcome.heavy).toMatchObject({
      issues: [
        {
          path: expect.stringMatching(/^properties\.p\d\.pattern$/),
          reason: 'pattern-too-complex',
        },
      ],
    })
    expect(outcome.draft).toMatchObject({ draftRevision: 1, draft: { source: '' } })
  })

  it('refuses to publish while a parameter has no words a reader could go by', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-untitled')
          const as = f.principal(f.admin)
          const { title: _, ...untitled } = PARAMETERS.properties['value']!
          // the same rule, with the parameter's title left off: kept as a draft
          const drafted = yield* draftedFormula(as, '无题', {
            ...IDENTITY,
            parameters: { ...PARAMETERS, properties: { value: untitled } },
          })
          return yield* Effect.flip(publish(as, drafted.id, 2, 'first'))
        }),
      ),
    )
    // people set up questions by a version without ever seeing its source: it
    // has to name its parameters for them
    expect(outcome).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_PARAMETERS_INVALID',
      issues: [{ path: 'properties.value.title', reason: 'parameter-title-missing' }],
    })
  })

  it('refuses to publish what does not hold: a faulty source, examples, a stale draft', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-refusals')
          const as = f.principal(f.admin)
          const { id } = yield* createFormula(as, 'Broken')
          const refusal = (revision: number, draft: Draft) =>
            save(as, id, revision, draft).pipe(
              Effect.andThen(Effect.flip(publish(as, id, revision + 1, 'first'))),
            )
          const three = IDENTITY.examples[0]!
          return {
            // it compiles, and nothing says what it has to come to
            untried: yield* refusal(1, { ...IDENTITY, examples: [] }),
            faulty: yield* refusal(2, { ...IDENTITY, source: 'give size' }),
            wrong: yield* refusal(3, {
              ...IDENTITY,
              examples: [
                three,
                { ...three, name: 'four', expected: '4' },
                { ...three, name: 'beyond', input: { value: '11' } },
              ],
            }),
            refusing: yield* refusal(4, { ...IDENTITY, source: 'refuse no such prize' }),
            stale: yield* Effect.flip(publish(as, id, 1, 'first')),
          }
        }),
      ),
    )
    expect(outcome.untried).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_EXAMPLES_FAILED',
      report: [],
    })
    expect(outcome.faulty).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_SOURCE_FAULTY',
      problems: [{ code: 'no-parameter', at: { line: 1, column: 6 } }],
    })
    expect(outcome.wrong).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_EXAMPLES_FAILED',
      report: [
        { name: 'three', expected: '3', outcome: 'amount', amount: '3' },
        { name: 'four', expected: '4', outcome: 'amount', amount: '3' },
        {
          name: 'beyond',
          outcome: 'invalid',
          problems: [
            { at: 'input', parameter: 'value', reason: 'x-qualy-maximum', constraint: '10' },
          ],
        },
      ],
    })
    // a refusal is a business answer, and no amount
    expect(outcome.refusing).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_EXAMPLES_FAILED',
      report: [{ outcome: 'refused', reason: 'no such prize' }],
    })
    expect(outcome.stale).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
      draftRevision: 5,
    })
  })

  it('tries a formula nobody has kept, and writes nothing', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-evaluate')
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const given = { ...IDENTITY, language: 'plain' }
          const tried = yield* library.evaluate(
            {
              ...given,
              source: 'when value is 8: trap\ngive value',
              // one nobody has said the amount of, one that comes to another
              // amount, one that falls over, and one that cannot be asked
              examples: [
                { input: { value: '1.50' } },
                { input: { value: '2' }, expected: '5' },
                { input: { value: '8' }, expected: '8' },
                { input: { value: 'many' }, expected: '1' },
              ],
            },
            as,
          )
          const outsider = yield* Effect.flip(library.evaluate(given, f.principal(f.bystander)))
          return { tried, outsider, listed: yield* library.listFunctions({}, as) }
        }),
      ),
    )
    expect(outcome.tried.outcomes).toMatchObject([
      { outcome: 'amount', amount: '1.5' },
      { outcome: 'amount', amount: '2' },
      { outcome: 'failed', failure: { kind: 'broke' } },
      { outcome: 'invalid', problems: [{ at: 'input', parameter: 'value' }] },
    ])
    expect(outcome.outsider._tag).toBe('ACCESS_DENIED')
    expect(outcome.listed.items).toEqual([])
  })

  it('deletes a draft nobody published, and refuses once one exists', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-delete')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          // one the author thought better of: a draft and its revisions, and
          // nothing anybody could have been scored by
          const { id } = yield* draftedFormula(as, '试一下')
          const revisions = yield* library.listHistory(id, {}, as)
          // the revision this caller was looking at, like every other write
          const stale = yield* Effect.flip(library.deleteFunction(id, 1, as))
          const removed = yield* library.deleteFunction(id, 2, as)
          const gone = yield* Effect.flip(library.getFunction(id, as))
          const left = yield* runSql<{ left: number }>(sql`
            select count(*)::int as left
            from assessment_formula_draft_revisions
            where function_id = ${id}`)

          // and one that has been published: archiving is what stops it
          const published = yield* draftedFormula(as, '已发布')
          yield* publish(as, published.id, 2, 'first')
          const refused = yield* Effect.flip(library.deleteFunction(published.id, 2, as))
          const stands = yield* library.getFunction(published.id, as)
          return { revisions, stale, removed, gone, left: left.rows, refused, stands }
        }),
      ),
    )
    expect(outcome.revisions.items).toHaveLength(2)
    // a tab that had not seen the save cannot take it away: deleting is the
    // one act that ends the draft AND its whole history
    expect(outcome.stale).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
      draftRevision: 2,
    })
    expect(outcome.removed).toEqual({ deleted: true })
    expect(outcome.gone._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
    // the draft's own history went with it
    expect(outcome.left).toEqual([{ left: 0 }])
    expect(outcome.refused._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_PUBLISHED')
    expect(outcome.stands.function.latestVersionNo).toBe(1)
  })

  it('makes deleting and publishing take turns, whichever arrives first', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-delete-race')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* draftedFormula(as, '同时')
          // Both at once, on the row that protects published versions. The
          // delete used to read "no publication yet" without holding the
          // function, so a publish committing in between turned the foreign
          // key into a defect instead of the refusal it exists to produce.
          const [published, deleted] = yield* Effect.all(
            [
              Effect.exit(publish(as, id, 2, 'first')),
              Effect.exit(library.deleteFunction(id, 2, as)),
            ],
            { concurrency: 2 },
          )
          const { rows } = yield* runSql<{ functions: number; versions: number }>(sql`
            select
              (select count(*) from assessment_formula_functions where id = ${id})::int
                as functions,
              (select count(*) from assessment_formula_versions where function_id = ${id})::int
                as versions`)
          return { published, deleted, left: rows[0] }
        }),
      ),
    )
    // exactly one of them happened, and the world agrees with whichever it was
    expect(Exit.isSuccess(outcome.published)).toBe(!Exit.isSuccess(outcome.deleted))
    if (Exit.isSuccess(outcome.published)) {
      // the delete lost: it is told the formula is published, never a defect
      expect(refusalOf(outcome.deleted)?._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_PUBLISHED')
      expect(outcome.left).toEqual({ functions: 1, versions: 1 })
    } else {
      // the publish lost: the formula it would have published is gone
      expect(refusalOf(outcome.published)?._tag).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
      expect(outcome.left).toEqual({ functions: 0, versions: 0 })
    }
  })

  it("keeps one author out of another author's work, capability or no", async () => {
    // Two people who hold the SAME capability: what separates them is
    // authorship alone, and to somebody who did not write it a formula is
    // not forbidden, it is absent.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-ownership')
          const library = yield* FormulaLibrary
          const a = f.principal(f.authorA)
          const b = f.principal(f.authorB)
          const mine = yield* createFormula(a, 'Private')
          const theirs = yield* createFormula(b, 'Theirs')
          const from = { kind: 'draft-revision', revisionNo: 1 } as const
          return {
            mine: mine.id,
            theirs: theirs.id,
            listed: [
              (yield* library.listFunctions({}, a)).items.map((row) => row.id),
              (yield* library.listFunctions({}, b)).items.map((row) => row.id),
            ],
            refusals: [
              yield* Effect.flip(library.getFunction(mine.id, b)),
              yield* Effect.flip(save(b, mine.id, 1, IDENTITY)),
              yield* Effect.flip(library.setStatus(mine.id, 'archived', b)),
              yield* Effect.flip(library.deleteFunction(mine.id, 1, b)),
              yield* Effect.flip(publish(b, mine.id, 1, 'first')),
              yield* Effect.flip(library.listVersions(mine.id, {}, b)),
              yield* Effect.flip(library.getVersion(mine.id, 1, b)),
              yield* Effect.flip(library.listHistory(mine.id, {}, b)),
              yield* Effect.flip(library.listUses(mine.id, {}, b)),
              yield* Effect.flip(library.getDraftRevision(mine.id, 1, b)),
              yield* Effect.flip(
                library.restoreDraft(mine.id, { expectedDraftRevision: 1, from }, b),
              ),
            ].map(({ _tag }) => _tag),
            // and somebody with no capability at all
            outsider: (yield* Effect.flip(library.listFunctions({}, f.principal(f.bystander))))
              ._tag,
          }
        }),
      ),
    )
    // each author's list is their own work
    expect(outcome.listed).toEqual([[outcome.mine], [outcome.theirs]])
    // and every road to somebody else's formula reads as absence, not as a
    // refusal that would confirm it exists
    expect(new Set(outcome.refusals)).toEqual(new Set(['ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND']))
    // holding no capability is a different answer: there is nothing to be
    // absent from
    expect(outcome.outsider).toBe('ACCESS_DENIED')
  })

  it('closes the whole authoring plane when the capability goes, and touches nothing published', async () => {
    // Revoking "may write formulas" must not leave every URL still working.
    // It also must not reach into what was already published: a version is
    // an immutable record that questions may be running, and the person's
    // authority to write more of them has nothing to do with it.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fx-capability')
          const library = yield* FormulaLibrary
          const store = yield* FormulaRuntimeStore
          const a = f.principal(f.authorA)
          const { id } = yield* draftedFormula(a, 'Mine')
          const version = yield* publish(a, id, 2, 'first')

          yield* f.revokeAuthoring(f.authorA)

          const refusals = [
            yield* Effect.flip(library.listFunctions({}, a)),
            yield* Effect.flip(library.getFunction(id, a)),
            yield* Effect.flip(save(a, id, 2, written('give 1'))),
            yield* Effect.flip(library.setStatus(id, 'archived', a)),
            yield* Effect.flip(publish(a, id, 2, 'second')),
            yield* Effect.flip(library.getVersion(id, 1, a)),
            yield* Effect.flip(createFormula(a, 'Next')),
          ]
          // the published fact itself, read the way a scorer reads it
          const resolved = yield* store.resolve({ tenantId: f.t, versionId: version.versionId })
          return { refusals, resolved: resolved.programSha256, published: version.programSha256 }
        }),
      ),
    )
    // every road through the authoring plane, closed by the same answer
    expect(new Set(outcome.refusals.map(({ _tag }) => _tag))).toEqual(new Set(['ACCESS_DENIED']))
    // and the version they published before is exactly as it was
    expect(outcome.resolved).toBe(outcome.published)
  })
})

describe.runIf(postgresAvailable)('what the library makes of the sandbox', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-formula-proving')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('publishes nothing that would hold up whoever it scores', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fp-slow')
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const { id } = yield* draftedFormula(as, '慢')
          return {
            tried: yield* library.evaluate({ ...IDENTITY, language: 'plain' }, as),
            refused: yield* Effect.flip(publish(as, id, 2, 'first')),
          }
        }),
        plainOver(() => ({
          run: (_program, calls) =>
            Effect.succeed(calls.map(() => ({ status: 0, text: '3', cpuMs: 50.1 }))),
        })),
      ),
    )
    expect(outcome.tried.outcomes).toEqual([{ outcome: 'failed', failure: { kind: 'too-slow' } }])
    expect(outcome.refused).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_EXAMPLES_FAILED',
      report: [{ name: 'three', outcome: 'failed', failure: { kind: 'too-slow' } }],
    })
  })

  it.each([
    ['compiles', 'use'],
    ['runs', 'run'],
  ] as const)('says that it is out of order when nothing %s', async (_, missing) => {
    const refusals = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture(`fp-gone-${missing}`)
          const library = yield* FormulaLibrary
          const as = f.principal(f.authorA)
          const { id } = yield* draftedFormula(as, '志愿服务')
          const refused = [
            yield* Effect.flip(library.evaluate({ ...IDENTITY, language: 'plain' }, as)),
            yield* Effect.flip(publish(as, id, 2, 'first')),
          ]
          // it is nothing about the formula, and nothing was made of it
          expect((yield* library.listVersions(id, {}, as)).items).toEqual([])
          return refused.map(({ _tag }) => _tag)
        }),
        plainOver(() => ({
          [missing]: () => Effect.fail(new SandboxUnavailable({ reason: 'unreachable' })),
        })),
      ),
    )
    expect(refusals).toEqual([
      'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE',
      'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE',
    ])
  })

  it('compiles two formulas of a person at a time, and holds up nobody else', async () => {
    const going = Deferred.makeUnsafe<void>()
    const arrived = [1, 2, 3].map(() => Deferred.makeUnsafe<void>())
    let compiling = 0
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fp-busy')
          const library = yield* FormulaLibrary
          const tried = (who: string) =>
            library.evaluate({ ...IDENTITY, language: 'plain' }, f.principal(who))
          const one = yield* Effect.forkChild(tried(f.authorA))
          const two = yield* Effect.forkChild(tried(f.authorA))
          yield* Deferred.await(arrived[1]!)
          // not queued: it is refused while the other two are going
          const third = yield* Effect.flip(tried(f.authorA))
          const other = yield* Effect.forkChild(tried(f.authorB))
          yield* Deferred.await(arrived[2]!)
          yield* Deferred.succeed(going, undefined)
          const done = yield* Effect.all([one, two, other].map((fiber) => Fiber.join(fiber)))
          return { third: third._tag, done: done.length, again: yield* tried(f.authorA) }
        }),
        plainOver(({ use }) => ({
          use: (plugin, request) =>
            Effect.gen(function* () {
              const seat = arrived[compiling++]
              if (seat !== undefined) yield* Deferred.succeed(seat, undefined)
              yield* Deferred.await(going)
              return yield* use(plugin, request)
            }),
        })),
      ),
    )
    expect(outcome).toMatchObject({
      third: 'ASSESSMENT_FORMULA_AUTHORING_BUSY',
      done: 3,
      // and what was going gave its place back
      again: { outcomes: [{ outcome: 'amount', amount: '3' }] },
    })
  })
})
