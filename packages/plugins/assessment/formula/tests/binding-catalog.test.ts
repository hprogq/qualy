import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { BindableFormulaCatalog, type BindableKey } from '../src/server/binding-catalog.ts'
import { FormulaRuntimeStore } from '../src/server/runtime-store.ts'
import {
  createFormula,
  DOUBLED,
  IDENTITY,
  ok,
  PARAMETERS,
  publish,
  publishedFormula,
  refusalOf,
  run,
  save,
} from './support/library.ts'
import { holding, untilWaiting } from './support/locks.ts'
import { seedFormulaFixture } from './support/stack.ts'

// What a question may be scored by, as a read model of FACTS - no principal
// in any signature. Who may create a binding is an authoring question with
// an actor, answered beside the compiler; this service is asked only what
// exists and what state it is in, and the author id it takes is a column to
// filter on rather than an identity to authorize.
//
// One thing it must keep apart. A version's function may be archived, and
// then it is no longer offered for new configuration - while the runtime
// store goes on resolving it, because a question already bound to it must
// keep running. The two services parting ways on one fixture is the
// continuation/new-binding split made flesh.

const archive = (functionId: string) =>
  runSql(sql`
    update assessment_formula_functions set archived_at = now() where id = ${functionId}`)

describe.runIf(postgresAvailable)('the bindable formula catalog', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-binding-catalog')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('offers one author their own published versions, and nobody else theirs', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('bind-cat')
          const catalog = yield* BindableFormulaCatalog
          const store = yield* FormulaRuntimeStore
          const mine = yield* publishedFormula(f.principal(f.authorA), 'A 的公式')
          const theirs = yield* publishedFormula(f.principal(f.authorB), 'B 的公式')
          const offered = (author: string) =>
            catalog
              .listForBatch(f.t, author)
              .pipe(Effect.map(({ items }) => items.map(({ versionId }) => versionId)))
          const refused = (versionId: string) =>
            Effect.flip(catalog.requireBindable(f.t, versionId)).pipe(
              Effect.map(({ reason }) => reason),
            )

          const forA = yield* offered(f.authorA)
          const forB = yield* offered(f.authorB)
          // archive A's function: replay keeps answering, new binding stops
          // - the same row, two different rights
          yield* archive(mine.functionId)
          return {
            forA,
            forB,
            afterArchive: yield* offered(f.authorA),
            archivedResolve: yield* store.resolve({ tenantId: f.t, versionId: mine.versionId }),
            archivedBind: yield* refused(mine.versionId),
            unknownVersion: yield* refused(randomUUID()),
            mine: mine.versionId,
            theirs: theirs.versionId,
          }
        }),
      ),
    )
    // each author is offered what they wrote, and only that
    expect(outcome.forA).toEqual([outcome.mine])
    expect(outcome.forB).toEqual([outcome.theirs])
    // archived: gone from the offer, still resolvable for whoever runs it
    expect(outcome.afterArchive).toEqual([])
    expect(outcome.archivedResolve.versionId).toBe(outcome.mine)
    expect(outcome.archivedBind).toBe('function-archived')
    expect(outcome.unknownVersion).toBe('version-not-found')
  })

  it('answers for one formula of theirs with the version of that number, or the newest', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('bind-one')
          const catalog = yield* BindableFormulaCatalog
          const as = f.principal(f.authorA)
          const { functionId } = yield* publishedFormula(as, '两版公式')
          yield* save(as, functionId, 2, DOUBLED)
          yield* publish(as, functionId, 3, 'second')
          const unpublished = yield* createFormula(as, '还没发布')
          const versionNo = (id: string, no?: number) =>
            catalog.offeredOf(f.t, f.authorA, id, no).pipe(Effect.map((one) => one.versionNo))
          const refused = (author: string, id: string, no?: number) =>
            Effect.flip(catalog.offeredOf(f.t, author, id, no)).pipe(
              Effect.map(({ reason }) => reason),
            )
          return {
            newest: yield* versionNo(functionId),
            first: yield* versionNo(functionId, 1),
            whole: yield* catalog.offeredOf(f.t, f.authorA, functionId),
            noSuchVersion: yield* refused(f.authorA, functionId, 3),
            unpublished: yield* refused(f.authorA, unpublished.id),
            // somebody else's reads as absent, and so does one nobody has
            theirs: yield* refused(f.authorB, functionId),
            invented: yield* refused(f.authorA, randomUUID()),
            archived: yield* archive(functionId).pipe(
              Effect.andThen(refused(f.authorA, functionId)),
            ),
          }
        }),
      ),
    )
    expect(outcome).toMatchObject({
      newest: 2,
      first: 1,
      whole: { functionName: '两版公式', releaseName: 'second', parameters: PARAMETERS },
      noSuchVersion: 'version-not-found',
      unpublished: 'never-published',
      theirs: 'function-not-found',
      invented: 'function-not-found',
      archived: 'function-archived',
    })
  })

  it('makes an archive wait for the item revision, not race it', async () => {
    // The writer's transaction reads the fact its yes depends on under FOR
    // SHARE, so a concurrent archive queues behind the commit.
    const { f, published } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('bc-locks')
          return { f, published: yield* publishedFormula(f.principal(f.authorA), '锁下公式') }
        }),
      ),
    )
    const bindable = Effect.gen(function* () {
      const catalog = yield* BindableFormulaCatalog
      yield* catalog.requireBindable(f.t, published.versionId)
    })
    // the save's own transaction: prove the binding, hold, commit
    const commit = await holding(db, bindable)
    const archiving = db.query(
      `update assessment_formula_functions set archived_at = now() where id = $1`,
      [published.functionId],
    )
    await untilWaiting(db, 'update assessment_formula_functions')
    await commit()
    await archiving
    // and once it landed, the same version is no longer offered anew
    expect(refusalOf(await run(db.url, bindable))).toMatchObject({ reason: 'function-archived' })
  })

  it('walks every version once across pages, however the names collide', async () => {
    // The ordering runs in two directions - names up, versions down - and
    // two functions may share a name, so the page boundary is only sound
    // with the version id closing it. Two same-named functions carrying the
    // same version numbers is exactly the shape that drops or repeats rows
    // when it is not.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('bc-paging')
          const catalog = yield* BindableFormulaCatalog
          const as = f.principal(f.authorA)
          const publishThree = Effect.gen(function* () {
            const { functionId, versionId } = yield* publishedFormula(as, '同名公式')
            const ids = [versionId]
            for (const [revision, releaseName] of [
              [2, 'second'],
              [3, 'third'],
            ] as const) {
              const source = `# ${releaseName}\n${IDENTITY.source}`
              yield* save(as, functionId, revision, { ...IDENTITY, source })
              ids.push((yield* publish(as, functionId, revision + 1, releaseName)).versionId)
            }
            return ids
          })
          // the same name twice, three versions each
          const planted = [...(yield* publishThree), ...(yield* publishThree)]

          // one at a time: the two functions share a name AND their version
          // numbers, so every page boundary falls between two rows that
          // differ only by id - which is the whole point of the last key
          const walked: string[] = []
          let after: BindableKey | undefined
          for (;;) {
            const page = yield* catalog.listForBatch(f.t, f.authorA, { limit: 1, after })
            walked.push(...page.items.map(({ versionId }) => versionId))
            if (!page.more || page.last === null || walked.length > planted.length) break
            after = page.last
          }
          const all = yield* catalog.listForBatch(f.t, f.authorA, { limit: 100 })
          return { walked, whole: all.items.map(({ versionId }) => versionId), planted }
        }),
      ),
    )
    // every planted version, exactly once, and in the order the single page
    // returns - no drops at the boundary, no repeats
    expect(outcome.walked.toSorted()).toEqual(outcome.planted.toSorted())
    expect(outcome.walked).toEqual(outcome.whole)
  })

  it('shows a bound version as history, whatever became of its function', async () => {
    // A question already bound keeps showing what it runs. The offer and the
    // history are separate reads for exactly this reason: an archived
    // function leaves the list, and the question that runs one of its
    // versions still names it - with `bindableForNew` saying, for THIS
    // viewer, whether the same choice could be made afresh today.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('bc-current')
          const catalog = yield* BindableFormulaCatalog
          const { functionId, versionId } = yield* publishedFormula(
            f.principal(f.authorA),
            '仍在跑的公式',
          )
          const read = (viewer: string) =>
            catalog
              .currentBinding(f.t, versionId, viewer)
              .pipe(Effect.map((found) => [found?.version.versionId, found?.bindableForNew]))
          const live = yield* read(f.authorA)
          // somebody else looking at the same question: it is history to
          // them too, but not a choice they could make
          const asOther = yield* read(f.authorB)
          yield* archive(functionId)
          return {
            versionId,
            live,
            asOther,
            archived: yield* read(f.authorA),
            offered: (yield* catalog.listForBatch(f.t, f.authorA)).items,
            missing: yield* catalog.currentBinding(f.t, randomUUID(), f.authorA),
          }
        }),
      ),
    )
    expect(outcome.live).toEqual([outcome.versionId, true])
    expect(outcome.asOther).toEqual([outcome.versionId, false])
    // archived: still shown, no longer a choice
    expect(outcome.archived).toEqual([outcome.versionId, false])
    expect(outcome.offered).toEqual([])
    // and a version nobody has is not a history to invent
    expect(outcome.missing).toBeNull()
  })
})
