import { randomUUID } from 'node:crypto'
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
  publish,
  publishedFormula,
  run,
  save,
  withdraw,
} from './support/library.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

// What one author may discover of what another offered.
//
// An audience is a place: a share row names a unit, and it reaches everybody
// standing at that unit or under it. The reader's own work is never a
// template to them - it is already in their library - and standing nowhere
// reaches nothing rather than everything.
//
// The same predicate answers the listing and the detail, on purpose. A
// version somebody can name but not discover is not a template to them, and
// telling them apart from one that does not exist would let anybody holding
// a uuid learn whether it does.

/** the first thing these formulas have to be told */
const PARAMETER = Object.keys(IDENTITY.parameters.properties)[0]!

describe.runIf(postgresAvailable)('discovering a shared formula', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-template-discovery')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('reaches everybody under the unit it was offered to, and nobody beside it', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('tpl-audience')
          const templates = yield* FormulaTemplateLibrary
          const author = f.principal(f.authorA)
          // a sibling college
          const collegeB = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
              select ${f.t}, org_type_id, id, 'College B', path || 'b', 1
              from org_nodes where tenant_id = ${f.t} and parent_id is null
              returning id`),
          ).id
          const { functionId, versionId } = yield* publishedFormula(author, '共享公式')
          yield* save(author, functionId, 2, DOUBLED)
          yield* publish(author, functionId, 3, 'second')
          yield* offer(author, versionId, f.collegeA)
          const seen = (userId: string, nodeId: string | null) =>
            templates
              .listTemplates(f.t, { userId, nodeId })
              .pipe(Effect.map(({ items }) => items.map((row) => row.versionId)))
          return {
            versionId,
            insider: yield* seen(f.bystander, f.collegeA),
            sibling: yield* seen(f.authorB, collegeB),
            author: yield* seen(f.authorA, f.collegeA),
            nowhere: yield* seen(f.bystander, null),
          }
        }),
      ),
    )
    expect(outcome).toEqual({
      versionId: outcome.versionId,
      // exactly the version that was offered - the one published beside it is
      // a different fact and was never offered
      insider: [outcome.versionId],
      // a sibling unit is not under the one named
      sibling: [],
      // their own work is not a template to them
      author: [],
      // standing nowhere reaches nothing, not everything
      nowhere: [],
    })
  })

  it('reaches the whole tenant when the offer names its root', async () => {
    const { deep, versionId } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('tpl-root')
          const templates = yield* FormulaTemplateLibrary
          const author = f.principal(f.authorA)
          const { versionId } = yield* publishedFormula(author, '全机构公式')
          yield* offer(author, versionId, f.root)
          const viewer = { userId: f.authorB, nodeId: f.collegeA }
          return { deep: (yield* templates.listTemplates(f.t, viewer)).items, versionId }
        }),
      ),
    )
    expect(deep.map((row) => row.versionId)).toEqual([versionId])
    // what it has to be told is there before anybody opens it
    expect(deep[0]).toMatchObject({
      functionName: '全机构公式',
      releaseName: 'first',
      parameters: IDENTITY.parameters,
    })
  })

  it('is one line to a formula, by the newest version offered, with the others behind it', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('tpl-versions')
          const templates = yield* FormulaTemplateLibrary
          const author = f.principal(f.authorA)
          const { functionId, versionId: first } = yield* publishedFormula(author, '竞赛加分')
          yield* save(author, functionId, 2, DOUBLED)
          const second = yield* publish(author, functionId, 3, 'second')
          yield* save(author, functionId, 3, {
            ...DOUBLED,
            examples: DOUBLED.examples.map((one) => ({ ...one, name: `${one.name} again` })),
          })
          // published last, and offered to nobody
          yield* publish(author, functionId, 4, 'third')
          yield* offer(author, first, f.root)
          yield* offer(author, second.versionId, f.root)
          const reader = { userId: f.authorB, nodeId: f.collegeA }
          const copy = (versionId: string, name: string) =>
            templates.copyTemplate(f.t, versionId, f.principal(f.authorB), { name })
          yield* copy(first, '早先的副本')
          yield* copy(second.versionId, '后来的副本')
          const before = {
            listed: yield* templates.listTemplates(f.t, reader),
            opened: yield* templates.getTemplate(f.t, first, reader),
            versions: yield* templates.listVersions(f.t, first, reader),
            copies: yield* templates.listCopies(f.t, second.versionId, reader),
            page: yield* templates.listVersions(f.t, first, reader, { limit: 1, page: 2 }),
            // what one reader started from it is nothing to another
            others: yield* templates.listCopies(f.t, first, {
              userId: f.bystander,
              nodeId: f.collegeA,
            }),
          }
          // a version taken back is no version of it any more, and what was
          // started from it still says where it came from
          yield* withdraw(second.versionId)
          return {
            first,
            second: second.versionId,
            ...before,
            after: yield* templates.listTemplates(f.t, reader),
            left: yield* templates.listVersions(f.t, first, reader),
            kept: yield* templates.listCopies(f.t, first, reader),
            refused: yield* Effect.flip(templates.listVersions(f.t, second.versionId, reader)),
          }
        }),
      ),
    )
    expect(outcome.listed.total).toBe(1)
    expect(outcome.listed.items.map((row) => row.versionId)).toEqual([outcome.second])
    expect(outcome.opened).toMatchObject({
      versionId: outcome.first,
      releaseName: 'first',
      newestVersionNo: 2,
      versionCount: 2,
      copyCount: 2,
    })
    expect(outcome.versions.items.map((row) => row.releaseName)).toEqual(['second', 'first'])
    expect(outcome.copies.items.map((row) => [row.name, row.versionNo])).toEqual([
      ['后来的副本', 2],
      ['早先的副本', 1],
    ])
    expect(outcome.others).toMatchObject({ total: 0, items: [] })
    expect(outcome.page).toMatchObject({ total: 2, page: 2, pageSize: 1 })
    expect(outcome.page.items.map((row) => row.versionId)).toEqual([outcome.first])
    expect(outcome.after.items.map((row) => row.versionId)).toEqual([outcome.first])
    expect(outcome.left.total).toBe(1)
    expect(outcome.kept.items.map((row) => row.releaseName)).toEqual(['second', 'first'])
    expect(outcome.refused._tag).toBe('ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND')
  })

  it('keeps offering what an archived function published, and says so', async () => {
    // archival stops a function being offered for NEW configuration of its
    // author's own questions; it says nothing about the audience its
    // published versions already carry. Withdrawing that is a separate act.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('tpl-archived')
          const library = yield* FormulaLibrary
          const templates = yield* FormulaTemplateLibrary
          const author = f.principal(f.authorA)
          const { functionId, versionId } = yield* publishedFormula(author, '归档来源')
          yield* offer(author, versionId, f.root)
          const viewer = { userId: f.authorB, nodeId: f.collegeA }
          const listed = templates
            .listTemplates(f.t, viewer)
            .pipe(Effect.map(({ items }) => items.map((row) => row.sourceStatus)))
          const live = yield* listed
          yield* library.setStatus(functionId, 'archived', author)
          const archived = yield* listed
          const detail = yield* templates.getTemplate(f.t, versionId, viewer)
          // and taking the offer back removes it from both reads
          yield* withdraw(versionId)
          return {
            live,
            archived,
            detail,
            withdrawn: yield* listed,
            gone: yield* Effect.flip(templates.getTemplate(f.t, versionId, viewer)),
          }
        }),
      ),
    )
    expect(outcome.live).toEqual(['active'])
    expect(outcome.archived).toEqual(['archived'])
    // the detail carries what a reader has to see to decide whether to copy
    expect(outcome.detail).toMatchObject({
      sourceStatus: 'archived',
      language: 'plain',
      ...IDENTITY,
    })
    expect(outcome.withdrawn).toEqual([])
    expect(outcome.gone._tag).toBe('ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND')
  })

  it('answers a version nobody offered exactly as it answers one nobody has', async () => {
    const refusals = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('tpl-absent')
          const templates = yield* FormulaTemplateLibrary
          const { versionId } = yield* publishedFormula(f.principal(f.authorA), '没共享的')
          const opened = (id: string, nodeId: string | null) =>
            Effect.flip(templates.getTemplate(f.t, id, { userId: f.authorB, nodeId }))
          return [
            yield* opened(versionId, f.collegeA),
            yield* opened(randomUUID(), f.collegeA),
            yield* opened(versionId, null),
          ].map(({ _tag }) => _tag)
        }),
      ),
    )
    // one answer for every way of not being a template here: telling them
    // apart would let anybody holding a uuid learn whether it exists
    expect(new Set(refusals)).toEqual(new Set(['ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND']))
  })

  it('lists a template whose author is gone, and walks every page once', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('tpl-paging')
          const templates = yield* FormulaTemplateLibrary
          const author = f.principal(f.authorA)
          const planted = yield* Effect.forEach([1, 2, 3, 4, 5], (no) =>
            Effect.gen(function* () {
              const { versionId } = yield* publishedFormula(author, `公式 ${String(no)}`)
              yield* offer(author, versionId, f.root)
              return versionId
            }),
          )
          // the author's row goes; authorship carries no foreign key, and a
          // template must not vanish because the row naming it did
          yield* runSql(sql`delete from role_grants where user_id = ${f.authorA}`)
          yield* runSql(sql`delete from users where id = ${f.authorA}`)

          const listed = (page: Parameters<typeof templates.listTemplates>[2]) =>
            templates.listTemplates(f.t, { userId: f.authorB, nodeId: f.collegeA }, page)
          return {
            planted,
            author,
            pages: yield* Effect.forEach([1, 2, 3], (page) => listed({ limit: 2, page })),
            whole: yield* listed({ limit: 100 }),
            last: yield* listed({ limit: 2, page: 999 }),
            searched: yield* listed({ search: '公式 4', page: 999 }),
            literal: yield* listed({ search: '%' }),
            parameter: yield* listed({ search: PARAMETER }),
          }
        }),
      ),
    )
    expect(outcome.pages.flatMap(({ items }) => items.map((row) => row.versionId))).toEqual(
      outcome.planted.toReversed(),
    )
    expect(outcome.last).toMatchObject({ total: 5, page: 3, pageSize: 2 })
    expect(outcome.last.items).toHaveLength(1)
    expect(outcome.searched).toMatchObject({
      total: 1,
      page: 1,
      items: [{ functionName: '公式 4' }],
    })
    expect(outcome.literal).toMatchObject({ total: 0, page: 1, items: [] })
    // by what it has to be told as well
    expect(outcome.parameter.total).toBe(5)
    // the template stands; the name it cannot resolve is simply absent
    expect(outcome.whole.items.map((row) => [row.authorUserId, row.authorName])).toEqual(
      outcome.planted.map(() => [outcome.author.userId, null]),
    )
  })
})
