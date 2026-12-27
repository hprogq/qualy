import { Deferred, Effect, Exit, Fiber, Ref } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { transaction } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { EXAMPLES_LIMIT_BYTES, SOURCE_LIMIT } from '../src/limits.ts'
import { EXAMPLES_LIMIT, FormulaCandidates, type TriedExample } from '../src/plugin.ts'
import { FormulaLibrary } from '../src/server/library.ts'
import { PLAIN } from '../src/testkit/index.ts'
import {
  IDENTITY,
  ok,
  PARAMETERS,
  plainOver,
  run,
  save,
  written,
  type Draft,
} from './support/library.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

// A formula another plugin proposes, in nobody's library yet. What is held
// here is that this narrow face is the library's own work and nothing beside
// it - the same capability, the same compiler and examples, the same
// allowance - and that trying keeps nothing. A publication and a binding go
// the same way: worked out by the library, for its author alone, and written
// only when it is said to be.

const language = PLAIN.id

/** another rule, as far as the library is concerned */
const noted = (note: string, draft: Draft = IDENTITY): Draft => ({
  ...draft,
  source: `# ${note}\n${draft.source}`,
})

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

describe.runIf(postgresAvailable)('a formula another plugin proposes', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-candidates')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** an author, and what a neighbour does for them */
  const world = Effect.fnUntraced(function* (slug: string) {
    const f = yield* seedFormulaFixture(slug)
    const candidates = yield* FormulaCandidates
    const library = yield* FormulaLibrary
    const as = f.principal(f.authorA)
    const create = (draft: Draft = IDENTITY, name = '认定分值') =>
      candidates.createDraft({ name, language, ...draft }, as)
    const evaluate = (
      draft: Partial<Omit<Draft, 'examples'>> & {
        readonly examples?: readonly TriedExample[]
      } = {},
      who = as,
    ) => candidates.evaluate({ language, ...IDENTITY, ...draft }, who)
    return { f, candidates, library, as, other: f.principal(f.authorB), create, evaluate }
  })

  it('becomes one private formula of its author, examples and all', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, candidates, library, as, other, create } = yield* world('fc-new')
          const created = yield* create()
          return {
            created,
            languages: candidates.languages,
            draft: yield* candidates.readDraft(created.functionId, as),
            first: yield* library.getDraftRevision(created.functionId, 1, as),
            found: (yield* candidates.search('认定', 1, as)).total,
            foundByOther: (yield* candidates.search('认定', 1, other)).total,
            // the formula and its first revision
            rows: yield* kept(f.t),
          }
        }),
      ),
    )
    expect(outcome.languages).toEqual([PLAIN])
    expect(outcome.draft).toEqual({
      ...outcome.created,
      archived: false,
      language,
      ...IDENTITY,
      parameters: expect.objectContaining({ required: ['value'] }),
      latestVersion: null,
    })
    expect(outcome.first).toMatchObject({ origin: 'created', examples: IDENTITY.examples })
    expect(outcome).toMatchObject({ found: 1, foundByOther: 0, rows: 2 })
  })

  it('is tried as a draft is, with no formula to hold it and nothing kept', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, evaluate } = yield* world('fc-tried')
          const tried = yield* evaluate({
            source: 'when value is 4: refuse four is not counted\ngive value',
            // one that expects nothing is only tried, and one that expects
            // something else is no less run: whoever asks tells them apart
            examples: [
              { input: { value: '3.00' } },
              { input: { value: '2' }, expected: '5' },
              { input: { value: '4' }, expected: '4' },
              { input: { value: '11' }, expected: '11' },
            ],
          })
          return { tried, rows: yield* kept(f.t) }
        }),
      ),
    )
    expect(outcome.tried).toMatchObject({
      parameters: PARAMETERS,
      problems: [],
      outcomes: [
        { outcome: 'amount', amount: '3' },
        { outcome: 'amount', amount: '2' },
        { outcome: 'refused', reason: 'four is not counted' },
        { outcome: 'invalid', problems: [{ at: 'input', parameter: 'value' }] },
      ],
    })
    expect(outcome.rows).toBe(0)
  })

  it('asks the capability of the person it is tried for', async () => {
    const refused = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, as, evaluate } = yield* world('fc-capability')
          const stranger = yield* Effect.flip(evaluate({}, f.principal(f.bystander)))
          yield* f.revokeAuthoring(f.authorA)
          return [stranger._tag, (yield* Effect.flip(evaluate({}, as)))._tag]
        }),
      ),
    )
    expect(refused).toEqual(['ACCESS_DENIED', 'ACCESS_DENIED'])
  })

  it('is held to what the door of the api holds a page to', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { evaluate, create } = yield* world('fc-ceilings')
          const refused = (draft: Partial<Draft>) => Effect.flip(evaluate(draft))
          const example = IDENTITY.examples[0]!
          const many = (count: number) => Array.from({ length: count }, () => example)
          return {
            faulty: yield* refused(written('give nothing')),
            unread: yield* refused({ parameters: { ...PARAMETERS, required: [] } }),
            long: yield* refused(written('#'.repeat(SOURCE_LIMIT + 1))),
            heavy: yield* refused({
              examples: [{ ...example, name: 'x'.repeat(EXAMPLES_LIMIT_BYTES) }],
            }),
            crowded: yield* refused({ examples: many(EXAMPLES_LIMIT + 1) }),
            full: (yield* evaluate({ examples: many(EXAMPLES_LIMIT) })).outcomes.length,
            // no database keeps a text with a zero in it, however it arrives
            unstorable: yield* refused(written('give value\u0000')),
            unstorableName: yield* Effect.flip(create(IDENTITY, '认定\u0000')),
          }
        }),
      ),
    )
    const tooManyExamples = {
      _tag: 'ASSESSMENT_FORMULA_EXAMPLES_TOO_LARGE',
      limit: EXAMPLES_LIMIT_BYTES,
    }
    expect(outcome).toMatchObject({
      // what a repair would be written from: where, which rule, in what words
      faulty: {
        _tag: 'ASSESSMENT_FORMULA_SOURCE_FAULTY',
        problems: [{ code: 'no-parameter', at: { line: 1 }, message: expect.any(String) }],
      },
      unread: { _tag: 'ASSESSMENT_FORMULA_PARAMETERS_INVALID' },
      long: { _tag: 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE', limit: SOURCE_LIMIT },
      heavy: tooManyExamples,
      crowded: tooManyExamples,
      full: EXAMPLES_LIMIT,
      unstorable: { _tag: 'BAD_REQUEST' },
      unstorableName: { _tag: 'BAD_REQUEST' },
    })
  })

  it('is saved over the revision it was made from, once, and can be told by what it holds', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { candidates, library, as, other, create } = yield* world('fc-save')
          const { functionId } = yield* create()
          // what its author did since does not stand in the way: only the
          // revision counts
          yield* save(as, functionId, 1, noted('by hand'))
          const next = {
            ...noted('next'),
            examples: [
              ...IDENTITY.examples,
              { name: 'four', input: { value: '4' }, expected: '4' },
            ],
          }
          const change = { functionId, baseRevision: 2, ...next }
          const theirs = yield* Effect.flip(candidates.saveDraft(change, other))
          const stale = yield* Effect.flip(candidates.saveDraft({ ...change, baseRevision: 1 }, as))
          const twice = yield* Effect.all(
            [change, change].map((once) => Effect.exit(candidates.saveDraft(once, as))),
            { concurrency: 2 },
          )
          const third = yield* library.getDraftRevision(functionId, 3, as)

          const over = (
            text: { source: string; parameters?: unknown },
            { base = 2, who = as } = {},
          ) =>
            Effect.map(
              candidates.savedOver(functionId, base, text, who),
              (saved) =>
                saved && {
                  examples: saved.examples.map(({ name }) => name),
                  before: saved.before && {
                    same: saved.before.same,
                    examples: saved.before.examples.map(({ name }) => name),
                  },
                },
            )
          const recognized = {
            whole: yield* over(next),
            // said without its parameters it is looked at for its source,
            // and said in another order it is still the same
            sourceAlone: yield* over({ source: next.source }),
            reordered: yield* over({
              source: next.source,
              parameters: Object.fromEntries(Object.entries(PARAMETERS).toReversed()),
            }),
            otherSource: yield* over(IDENTITY),
            otherParameters: yield* over({
              source: next.source,
              parameters: { ...PARAMETERS, properties: {}, required: [] },
            }),
            otherPerson: yield* over(next, { who: other }),
            otherRevision: yield* over(next, { base: 8 }),
          }

          // the same text, with examples of the author's own
          yield* save(as, functionId, 3, { ...next, examples: IDENTITY.examples })
          const settled = yield* over(next, { base: 3 })
          yield* library.setStatus(functionId, 'archived', as)
          const archived = yield* Effect.flip(
            candidates.saveDraft({ ...change, baseRevision: 4 }, as),
          )
          return {
            functionId,
            next,
            refused: [theirs._tag, stale._tag, archived._tag],
            saved: twice.flatMap((exit) => (Exit.isSuccess(exit) ? [exit.value] : [])),
            third,
            recognized,
            settled,
          }
        }),
      ),
    )
    expect(outcome.refused).toEqual([
      'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
      'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
      'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED',
    ])
    const { functionId, next } = outcome
    expect(outcome.saved).toEqual([{ functionId, draftRevision: 3, name: '认定分值' }])
    expect(outcome.third).toMatchObject({
      source: next.source,
      examples: next.examples,
    })
    const asIs = { examples: ['three', 'four'], before: { same: false, examples: ['three'] } }
    expect(outcome.recognized).toEqual({
      whole: asIs,
      sourceAlone: asIs,
      reordered: asIs,
      otherSource: null,
      otherParameters: null,
      otherPerson: null,
      otherRevision: null,
    })
    expect(outcome.settled).toEqual({
      examples: ['three'],
      before: { same: true, examples: ['three', 'four'] },
    })
  })

  it('is worked out as it would be published, and written when it is said to be', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { candidates, library, as, other, create } = yield* world('fc-publication')
          const { functionId } = yield* create()
          const versions = library
            .listVersions(functionId, {}, as)
            .pipe(
              Effect.map(({ items }) =>
                items.map(({ versionNo, releaseName }) => [versionNo, releaseName]),
              ),
            )
          const ask = (name: string, revision = 1, who = as) =>
            candidates.publication({ functionId, revision, name, notes: null }, who)
          const { write, ...worked } = yield* ask('初版')
          const before = yield* versions
          // whoever asked keeps their own side of it in the same transaction
          const undone = yield* Effect.flip(
            transaction(Effect.andThen(write, Effect.fail('not kept' as const))),
          )
          const afterUndone = yield* versions
          const written = yield* write
          const again = yield* ask('初版')
          const renamed = yield* Effect.flip(ask('二版'))
          const stranger = yield* Effect.flip(ask('初版', 1, other))
          // another draft over it: the name is taken, and one that moves
          // while somebody makes up their mind is not what they agreed to
          yield* save(as, functionId, 1, noted('second'))
          const taken = yield* Effect.flip(ask('初版', 2))
          const second = yield* ask('二版', 2)
          yield* save(as, functionId, 2, noted('third'))
          const moved = yield* Effect.flip(second.write)
          return {
            worked,
            listed: [before, afterUndone, yield* versions],
            undone,
            written: written.versionNo,
            again: [again.versionNo, again.made],
            second: [second.versionNo, second.made],
            refused: [renamed, stranger, taken, moved].map(({ _tag }) => _tag),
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
      parameters: PARAMETERS,
    })
    expect(outcome.undone).toBe('not kept')
    expect(outcome.listed).toEqual([[], [], [[1, '初版']]])
    expect(outcome.written).toBe(1)
    expect(outcome.again).toEqual([1, true])
    expect(outcome.second).toEqual([2, false])
    expect(outcome.refused).toEqual([
      'ASSESSMENT_FORMULA_VERSION_UNCHANGED',
      'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
      'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN',
      'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
    ])
  })

  it('is offered to its author once published, and says what a question is scored by', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, candidates, as, other, create } = yield* world('fc-binding')
          const { functionId } = yield* create()
          const publish = (revision: number, name: string) =>
            candidates
              .publication({ functionId, revision, name, notes: null }, as)
              .pipe(Effect.flatMap(({ write }) => write))
          const offered = (versionNo?: number, who = as) =>
            candidates.bindable(functionId, versionNo, who)
          const refused = (versionNo?: number, who = as) =>
            Effect.map(Effect.flip(offered(versionNo, who)), ({ reason }) => reason)

          const unpublished = yield* refused()
          yield* publish(1, '初版')
          yield* save(as, functionId, 1, noted('second'))
          yield* publish(2, '二版')
          const newest = yield* offered()
          const first = yield* offered(1)
          const bound = {
            mine: yield* candidates.bound(first.calculator, as),
            theirs: yield* candidates.bound(first.calculator, other),
            fixed: yield* candidates.bound({ ref: 'fixed@1', config: { value: '3' } }, as),
            unread: yield* candidates.bound({ ref: 'formula@1', config: {} }, as),
          }
          const refusals = [unpublished, yield* refused(3), yield* refused(undefined, other)]
          // who may write formulas is one thing, who may use their own another
          yield* f.revokeAuthoring(f.authorA)
          const afterwards = yield* offered()
          yield* runSql(sql`
            update assessment_formula_functions set archived_at = now() where id = ${functionId}`)
          return {
            functionId,
            newest,
            first,
            bound,
            refusals: [...refusals, yield* refused()],
            afterwards: afterwards.versionNo,
            archived: yield* candidates.bound(first.calculator, as),
          }
        }),
      ),
    )
    const { functionId, newest, first, bound } = outcome
    expect(newest).toMatchObject({
      functionId,
      name: '认定分值',
      versionNo: 2,
      parameters: PARAMETERS,
      calculator: { ref: 'formula@1' },
    })
    expect(first.versionNo).toBe(1)
    expect(bound).toEqual({
      mine: { ...first, own: true },
      theirs: { ...first, own: false },
      fixed: null,
      unread: null,
    })
    expect(outcome.refusals).toEqual([
      'never-published',
      'version-not-found',
      'function-not-found',
      'function-archived',
    ])
    expect(outcome.afterwards).toBe(2)
    // a question that runs it goes on saying so
    expect(outcome.archived).toEqual({ ...first, own: false })
  })

  it("draws on the allowance of its author's own runs, and on no one else's", async () => {
    // a run of these is held in its compiler until the gate opens, which
    // keeps its seat without keeping anybody else's from ending
    const held = Ref.makeUnsafe(0)
    const bothHeld = Deferred.makeUnsafe<void>()
    const open = Deferred.makeUnsafe<void>()
    const GATED = written('# gated\ngive value')
    const languages = plainOver((sandbox) => ({
      use: (plugin, request) =>
        JSON.stringify(request).includes('# gated')
          ? Ref.updateAndGet(held, (count) => count + 1).pipe(
              Effect.tap((count) =>
                count === 2 ? Deferred.succeed(bothHeld, undefined) : Effect.void,
              ),
              Effect.andThen(Deferred.await(open)),
              Effect.andThen(sandbox.use(plugin, request)),
            )
          : sandbox.use(plugin, request),
    }))
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { library, as, other, evaluate } = yield* world('fc-allowance')
          // A holds both of their runs, whichever door they came through
          const both = yield* Effect.forkChild(
            Effect.all([library.evaluate({ language, ...GATED }, as), evaluate(GATED)], {
              concurrency: 'unbounded',
            }),
          )
          yield* Deferred.await(bothHeld)
          const third = yield* Effect.flip(evaluate())
          // while A is full, B takes a seat of their own and finishes
          const theirs = yield* evaluate({}, other)
          yield* Deferred.succeed(open, undefined)
          return {
            third: third._tag,
            theirs: theirs.outcomes,
            ended: (yield* Fiber.join(both)).length,
          }
        }),
        languages,
      ),
    )
    expect(outcome).toEqual({
      third: 'ASSESSMENT_FORMULA_AUTHORING_BUSY',
      theirs: [{ outcome: 'amount', amount: '3' }],
      ended: 2,
    })
  })
})
