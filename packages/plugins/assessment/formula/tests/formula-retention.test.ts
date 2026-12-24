import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { FormulaLibrary } from '../src/server/library.ts'
import { KEPT_DRAFT_REVISIONS, KEPT_DRAFT_REVISION_BYTES } from '../src/server/library/history.ts'
import {
  createFormula,
  IDENTITY,
  ok,
  publishedFormula,
  restore,
  run,
  save,
  written,
} from './support/library.ts'
import { seedFormulaFixture } from './support/stack.ts'

// How much draft history one formula keeps. Every save keeps a whole
// snapshot, so the history is bounded formula by formula: the current draft
// and the revision each publication came from always stay, the oldest of
// the rest go once a formula holds more than it keeps, and a write to one
// formula never takes anything from another.

/** a formula's revision numbers as they stand, oldest first */
const revisionsOf = (functionId: string) =>
  runSql<{ revision_no: number }>(sql`
    select revision_no from assessment_formula_draft_revisions
     where function_id = ${functionId}
     order by revision_no`).pipe(
    Effect.map(({ rows }) => rows.map(({ revision_no }) => revision_no)),
  )

/** its published versions, down to the last column */
const versionsOf = (functionId: string) =>
  runSql(sql`
    select to_jsonb(v) as version from assessment_formula_versions v
     where v.function_id = ${functionId}`).pipe(Effect.map(({ rows }) => rows))

/**
 * Saves nobody made through the service, standing in for months of work: the
 * formula's first state over and over, each with a source of its own.
 */
const earlierSaves = (input: {
  readonly functionId: string
  readonly from: number
  readonly to: number
  /** a revision number that is left out, for the caller to fill */
  readonly skip?: number
  /** how long each saved source is, in bytes; short by default */
  readonly bytes?: number
}) =>
  Effect.gen(function* () {
    const source =
      input.bytes === undefined
        ? sql<string>`'# ' || n::text`
        : sql<string>`lpad(n::text, ${input.bytes}::int, 'x')`
    yield* runSql(sql`
      insert into assessment_formula_draft_revisions
        (tenant_id, function_id, revision_no, language, source, parameters, examples,
         saved_by, origin)
      select r.tenant_id, r.function_id, n, r.language, ${source}, r.parameters, r.examples,
             r.saved_by, 'saved'
        from assessment_formula_draft_revisions r,
             generate_series(${input.from}::int, ${input.to}::int) as n
       where r.function_id = ${input.functionId} and r.revision_no = 1
         and n <> ${input.skip ?? -1}::int`)
    // the draft is where the last of them left it
    yield* runSql(sql`
      update assessment_formula_functions f
         set draft_revision = r.revision_no, draft_source = r.source,
             draft_parameters = r.parameters, draft_examples = r.examples
        from assessment_formula_draft_revisions r
       where r.function_id = f.id and r.revision_no = ${input.to}::int
         and f.id = ${input.functionId}`)
  })

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index)

describe.runIf(postgresAvailable)('how much draft history a formula keeps', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-formula-retention')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('keeps the current draft and what each version was published from, and lets the oldest of the rest go', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fr-count')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { functionId, versionId } = yield* publishedFormula(as, '写得多的公式')
          const versionsBefore = yield* versionsOf(functionId)
          // long after the publication: many more saves, one of them a
          // restore of the published version holding exactly what it holds
          yield* earlierSaves({ functionId, from: 3, to: 70, skip: 10 })
          yield* runSql(sql`
            insert into assessment_formula_draft_revisions
              (tenant_id, function_id, revision_no, language, source, parameters, examples,
               saved_by, origin, source_version_id)
            select tenant_id, function_id, 10, language, source, parameters, examples,
                   saved_by, 'restored-from-version', ${versionId}
              from assessment_formula_draft_revisions
             where function_id = ${functionId} and revision_no = 2`)

          // two other formulas of the same author: one holding only its
          // draft, one with a long history of its own
          const only = yield* createFormula(as, '只有草稿')
          const long = yield* createFormula(as, '历史很长')
          yield* earlierSaves({ functionId: long.id, from: 2, to: 80 })

          return {
            beforeSave: yield* revisionsOf(functionId),
            saved: yield* save(as, functionId, 70, written('# 71')),
            afterSave: yield* revisionsOf(functionId),
            // a restore is a write of its own, and weighs the history again
            restored: yield* restore(as, functionId, 71, {
              kind: 'published-version',
              versionNo: 1,
            }),
            afterRestore: yield* revisionsOf(functionId),
            publishedFrom: yield* library.getDraftRevision(functionId, 2, as),
            versionsBefore,
            versionsAfter: yield* versionsOf(functionId),
            only: yield* revisionsOf(only.id),
            long: yield* revisionsOf(long.id),
          }
        }),
      ),
    )
    expect(outcome.beforeSave).toEqual(range(1, 70))
    expect(outcome.saved.draftRevision).toBe(71)
    // the head and the revision the version came from, then the newest of
    // the rest up to the count - the copy the restore made at 10 is not
    // what was published, and goes with the other old ones
    expect(outcome.afterSave).toEqual([2, ...range(71 - KEPT_DRAFT_REVISIONS, 71)])
    expect(outcome.restored.draftRevision).toBe(72)
    expect(outcome.afterRestore).toEqual([2, ...range(72 - KEPT_DRAFT_REVISIONS, 72)])
    expect(outcome.publishedFrom).toMatchObject(IDENTITY)
    // the publication itself is exactly as it was
    expect(outcome.versionsAfter).toEqual(outcome.versionsBefore)
    expect(outcome.versionsAfter).toHaveLength(1)
    // and nothing was taken from the author's other formulas
    expect(outcome.only).toEqual([1])
    expect(outcome.long).toEqual(range(1, 80))
  })

  it('weighs the history in bytes as well as in revisions', async () => {
    const heavy = 250_000
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fr-bytes')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* createFormula(as, '源码很长')
          yield* earlierSaves({ functionId: id, from: 2, to: 31, bytes: heavy })
          return {
            saved: yield* save(as, id, 31, written('# 32')),
            draft: yield* library.getFunction(id, as),
            kept: yield* revisionsOf(id),
            // what each of them holds besides its source
            beside: (yield* runSql<{ bytes: number }>(sql`
              select octet_length(parameters::text) + octet_length(examples::text) as bytes
                from assessment_formula_draft_revisions
               where function_id = ${id} and revision_no = 31`)).rows[0]!.bytes,
          }
        }),
      ),
    )
    const fits = Math.floor(KEPT_DRAFT_REVISION_BYTES / (heavy + outcome.beside))
    // the bytes are what bite here, not the count
    expect(fits).toBeLessThan(KEPT_DRAFT_REVISIONS)
    expect(outcome.saved.draftRevision).toBe(32)
    expect(outcome.kept).toEqual(range(32 - fits, 32))
    expect(outcome.draft.function.draft.source).toBe('# 32')
  })
})
