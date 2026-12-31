import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { sql } from 'kysely'
import { transaction } from '@qualy/plugin-database/server'
import type { ItemConfigInvalid } from '../src/errors.ts'
import { questionPartsChanged } from '../src/plugin.ts'
import { Assessment } from '../src/server/index.ts'
import { notesOf, ok, run, runningBatch, seed } from './support/round.ts'

// What another plugin keeps of a question: it is saved with the question, a
// version of the question says what it was, and what changes it anywhere else
// is a version as well.

describe.runIf(postgresAvailable)('what others keep of a question', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-item-parts')
  })
  afterAll(() => db?.dispose())

  it('is taken with it, and every version says what it was', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-parts')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f)
          const { entryChannels, formConfig, scoringConfig, reviewPolicy } = g.item.currentRevision!
          const config = { entryChannels, formConfig, scoringConfig, reviewPolicy }
          const save = (parts?: Record<string, unknown>, words = '') =>
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  ...config,
                  ...(words === '' ? {} : { displayConfig: { description: words } }),
                  ...(parts === undefined ? {} : { parts }),
                },
              },
              admin,
            )
          const refused = (parts: Record<string, unknown>) =>
            Effect.map(Effect.flip(save(parts)), (error) => (error as ItemConfigInvalid).issues)
          const made = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '志愿服务',
              scoreGroupId: g.item.scoreGroupId,
              maxEntries: 1,
              config: { ...config, parts: { notes: 'from the start' } },
            },
            admin,
          )
          const noted = yield* save({ notes: 'first' })
          const same = yield* save({ notes: 'first' })
          const alone = yield* save(undefined, 'words of its own')
          const strange = yield* refused({ nobodys: 'x' })
          const wrong = yield* refused({ notes: 7 })
          // and somebody changes it where it is kept
          notesOf.set(g.item.id, 'elsewhere')
          yield* transaction(
            questionPartsChanged(
              { tenantId: f.t, batchId: g.batch.id, itemId: g.item.id },
              f.recorder,
            ),
          )
          const alike = (like: string) =>
            assessment.createItem(
              f.t,
              g.batch.id,
              {
                itemType: 'evidence',
                title: '志愿服务（二）',
                scoreGroupId: g.item.scoreGroupId,
                maxEntries: 1,
                like,
                config,
              },
              admin,
            )
          const copy = yield* alike(g.item.id)
          const stray = yield* Effect.flip(alike(g.batch.id))
          const history = (itemId: string) =>
            Effect.map(assessment.listItemRevisions(f.t, itemId, { limit: 20 }, admin), (all) =>
              all.map(({ revisionNo, parts }) => [revisionNo, parts['notes'] ?? null]),
            )
          const authors = yield* runSql<{ created_by: string }>(
            sql`select created_by from assessment_item_revisions
                where item_id = ${g.item.id} order by revision_no desc limit 1`,
          )
          return {
            made: yield* history(made.id),
            copy: yield* history(copy.id),
            stray: (stray as ItemConfigInvalid).issues,
            versions: yield* history(g.item.id),
            same: same.currentRevision?.id === noted.currentRevision?.id,
            alone: alone.currentRevision?.revisionNo,
            strange,
            wrong,
            by: authors.rows[0]!.created_by === f.recorder,
          }
        }),
      ),
    )
    expect(result.made).toEqual([[1, 'from the start']])
    // another one made from a question has what is kept of that
    expect(result.copy).toEqual([[1, 'elsewhere']])
    expect(result.stray).toEqual([{ path: 'like', reason: 'item-not-in-batch' }])
    expect(result.versions).toEqual([
      [4, 'elsewhere'],
      [3, 'first'],
      [2, 'first'],
      [1, null],
    ])
    expect([result.same, result.alone, result.by]).toEqual([true, 3, true])
    expect(result.strange).toEqual([{ path: 'parts.nobodys', reason: 'part-unknown' }])
    expect(result.wrong).toEqual([{ path: 'parts.notes.text', reason: 'not-words' }])
  })
})
