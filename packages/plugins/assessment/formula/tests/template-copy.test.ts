import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { FormulaLibrary } from '../src/server/library.ts'
import { FormulaTemplateLibrary } from '../src/server/template-library.ts'
import {
  DOUBLED,
  IDENTITY,
  offer,
  ok,
  publishedFormula,
  refusalOf,
  run,
  save,
  withdraw,
} from './support/library.ts'
import { holding, queuedBehind, untilWaiting } from './support/locks.ts'
import { seedFormulaFixture } from './support/stack.ts'

// Forking a template into a draft of your own.
//
// A snapshot, and the whole point is what does NOT follow it. What comes
// back is a draft with no version of its own: its new author publishes it
// again, or it never runs. Nothing about the original reaches it afterwards -
// not a rename, not an archival, not a withdrawal, not the next version its
// author publishes.
//
// And the visibility it is judged by is the same one the listing uses, held
// under the version row: a copy of something already taken back would be a
// hole shaped exactly like the decision it contradicts.

describe.runIf(postgresAvailable)('forking a template', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-template-copy')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** a formula of A's, offered to everybody there is */
  const offered = (slug: string, name = '原公式') =>
    Effect.gen(function* () {
      const f = yield* seedFormulaFixture(slug)
      const author = f.principal(f.authorA)
      const published = yield* publishedFormula(author, name)
      yield* offer(author, published.versionId, f.root)
      return { f, author, reader: f.principal(f.authorB), ...published }
    })

  it('hands back a draft of my own, carrying the content and nothing else', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, reader, versionId } = yield* offered('copy-basic', '被复制的公式')
          const library = yield* FormulaLibrary
          const templates = yield* FormulaTemplateLibrary
          const { functionId } = yield* templates.copyTemplate(f.t, versionId, reader, {
            name: '我的副本',
            description: '试试',
          })
          return {
            reader,
            versionId,
            copy: yield* library.getFunction(functionId, reader),
            history: yield* library.listDraftRevisions(functionId, {}, reader),
          }
        }),
      ),
    )
    // it belongs to whoever forked it, from the first row, and starts from
    // exactly what was published
    expect(outcome.copy.function).toMatchObject({
      authorUserId: outcome.reader.userId,
      name: '我的副本',
      description: '试试',
      status: 'active',
      draftRevision: 1,
      draft: { language: 'plain', ...IDENTITY },
      // a draft, not a publication: nothing ran, nothing was minted
      latestVersionNo: null,
    })
    // and it says where it came from, exactly
    expect(outcome.copy.copiedFrom).toEqual({
      versionId: outcome.versionId,
      versionNo: 1,
      functionName: '被复制的公式',
      releaseName: 'first',
    })
    // its history starts at what it was copied from
    expect(outcome.history.items).toMatchObject([
      {
        revisionNo: 1,
        origin: 'copied-from-template',
        sourceVersion: { versionNo: 1, releaseName: 'first' },
        savedBy: outcome.reader.userId,
      },
    ])
  })

  it('leaves the two apart once the fork is made', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, author, reader, ...published } = yield* offered('copy-apart')
          const library = yield* FormulaLibrary
          const templates = yield* FormulaTemplateLibrary
          const copy = yield* templates.copyTemplate(f.t, published.versionId, reader, {
            name: '副本',
          })
          // the fork moves
          yield* save(reader, copy.functionId, 1, DOUBLED)
          const original = yield* library.getFunction(published.functionId, author)

          // and everything the original does afterwards
          yield* library.updateDraft(
            published.functionId,
            { expectedDraftRevision: 2, expectedDetailsRevision: 1, name: '改名的原公式' },
            author,
          )
          yield* library.setStatus(published.functionId, 'archived', author)
          yield* withdraw(published.versionId)
          return { original, copy: yield* library.getFunction(copy.functionId, reader) }
        }),
      ),
    )
    // editing the fork left the original alone
    expect(outcome.original.function).toMatchObject({ name: '原公式', draft: IDENTITY })
    // renaming, archiving and withdrawing the original left the fork alone,
    // and it still says where it came from
    expect(outcome.copy.function).toMatchObject({
      name: '副本',
      status: 'active',
      draft: DOUBLED,
    })
    expect(outcome.copy.copiedFrom).toMatchObject({ versionNo: 1, functionName: '改名的原公式' })
  })

  it('copies only what it could discover, by the very same rule', async () => {
    const refusals = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('copy-visible')
          const templates = yield* FormulaTemplateLibrary
          const author = f.principal(f.authorA)
          const reader = f.principal(f.authorB)
          const { versionId } = yield* publishedFormula(author, '公式')
          const copied = (as = reader) =>
            Effect.flip(templates.copyTemplate(f.t, versionId, as, { name: 'x' }))

          const unoffered = yield* copied()
          yield* offer(author, versionId, f.root)
          // their own work is not a template to them, even by id
          const own = yield* copied(author)
          // A detached account cannot copy. Live users must have a placement;
          // deletion detaches them and also removes their authoring authority.
          yield* runSql(sql`update users
            set primary_org_node_id = null, deleted_at = now(), enabled = false
            where id = ${f.authorB}`)
          return [unoffered, own, yield* copied()].map(({ _tag }) => _tag)
        }),
      ),
    )
    expect(refusals).toEqual([
      'ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND',
      'ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND',
      'ACCESS_DENIED',
    ])
  })

  it('linearizes against a withdrawal instead of racing it', async () => {
    // The version row is held FOR SHARE while the audience is read and the
    // draft written, so a concurrent withdrawal waits its turn rather than
    // landing between the two. Read committed would otherwise let a copy of
    // something already taken back go through.
    const { f, reader, versionId } = ok(await run(db.url, offered('copy-race')))
    const copied = (name: string) =>
      Effect.gen(function* () {
        const templates = yield* FormulaTemplateLibrary
        return yield* templates.copyTemplate(f.t, versionId, reader, { name })
      })
    const commit = await holding(db, copied('抢到的副本'))
    // a withdrawal takes the version row, the way the sharing writer does
    const withdrawing = db.query(
      `update assessment_formula_versions set published_at = published_at where id = $1`,
      [versionId],
    )
    await untilWaiting(db, 'update assessment_formula_versions')
    expect(await commit()).toMatchObject({ functionId: expect.any(String) })
    await withdrawing
    ok(await run(db.url, withdraw(versionId)))
    // and once the withdrawal lands, the same copy is refused
    expect(refusalOf(await run(db.url, copied('晚到的副本')))?._tag).toBe(
      'ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND',
    )
  })

  // The same race the other way round, which the lock alone does not settle.
  // A withdrawal holds the version row while it deletes the share rows, so a
  // copy queues behind it - and then goes on with the snapshot it began
  // with, where the audience is still there. The row was locked rather than
  // changed, so nothing makes the waiting statement look again; measured on
  // the dialect, and touching the version row does not help either, because
  // the re-check re-evaluates the locked row and leaves the subquery on the
  // old snapshot. Only a new statement sees the withdrawal.
  it('refuses a copy that queued behind the withdrawal it is racing', async () => {
    const { f, reader, versionId } = ok(await run(db.url, offered('copy-queued')))
    const queued = await queuedBehind(
      db,
      // the order the sharing writer takes: the version row, then the rows
      // that say who may see it
      runSql(sql`
        select id from assessment_formula_versions where id = ${versionId} for update`).pipe(
        Effect.andThen(withdraw(versionId)),
      ),
      Effect.void,
      Effect.gen(function* () {
        const templates = yield* FormulaTemplateLibrary
        return yield* templates.copyTemplate(f.t, versionId, reader, { name: '排队的副本' })
      }),
    )
    expect(refusalOf(queued)?._tag).toBe('ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND')
  })
})
