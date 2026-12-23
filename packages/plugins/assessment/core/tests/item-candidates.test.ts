import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { Effect, Layer } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { transaction } from '@qualy/plugin-database/server'
import { AssessmentItemCandidates, type CreateItemInput } from '../src/plugin.ts'
import { itemCandidatesLayer } from '../src/server/item-candidates.ts'
import { catalogLayers } from './support/catalogs.ts'
import { ok, one, refusalOf, run, runningBatch, seed, type Seeded } from './support/round.ts'

// The face through which a question somebody else composed becomes one of
// the round's: judged by the editor's own checks, saved by the editor's own
// save, and only ever for the person it is done for.

const draft = (scoreGroupId: string, f: Seeded, value = '1.00'): CreateItemInput => ({
  itemType: 'evidence',
  title: 'Blood donation',
  scoreGroupId,
  maxEntries: 1,
  config: {
    entryChannels: ['participant'],
    formConfig: { files: {} },
    scoringConfig: {
      calculator: { ref: 'fixed@1', config: { value } },
      aggregator: { ref: 'sum@1', config: {} },
    },
    reviewPolicy: {
      normal: {
        stages: [
          {
            id: 'class',
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
            quorum: { type: 'any' },
          },
        ],
      },
      escalation: { stages: [] },
    },
  },
})

const face = itemCandidatesLayer.pipe(Layer.provide(catalogLayers))
const withFace = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provide(effect, face)

const titlesOf = (batchId: string) =>
  Effect.map(
    runSql<{ title: string }>(
      sql`select title from assessment_items where batch_id = ${batchId} order by title`,
    ),
    ({ rows }) => rows.map((row) => row.title),
  )

describe.runIf(postgresAvailable)('questions composed outside the editor', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-candidates')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('says what one may be placed on, and whether this person may place it', async () => {
    const { frame, stranger, itemId } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-frame')
            const { batch, item } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const frame = yield* candidates.frame(f.t, batch.id, f.principal(f.admin))
            const stranger = yield* Effect.exit(
              candidates.frame(f.t, batch.id, f.principal(f.recorder)),
            )
            return { frame, stranger, itemId: item.id }
          }),
        ),
      ),
    )
    expect(frame.manageable).toBe(true)
    expect(frame.groups.map((group) => group.name)).toEqual(['文体'])
    // the questions come with their review routes, the only ones a new one may take
    expect(frame.items).toMatchObject([
      { id: itemId, currentRevision: { reviewPolicy: { normal: { stages: [{ id: 'class' }] } } } },
    ])
    expect(frame.itemTypes).toContain('evidence')
    // somebody who works on the round without managing it cannot place anything
    expect(ok(stranger).manageable).toBe(false)
  })

  it('checks one by the rules of a save, and writes nothing', async () => {
    const { sound, unsound, before, after } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-check')
            const { batch, item } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const before = yield* titlesOf(batch.id)
            const input = draft(item.scoreGroupId, f)
            const ask = (over: Partial<CreateItemInput['config']>) =>
              candidates.check(
                f.t,
                batch.id,
                { ...input, config: { ...input.config, ...over } },
                f.principal(f.admin),
              )
            const sound = yield* ask({})
            const unsound = yield* ask({
              scoringConfig: {
                calculator: { ref: 'nothing@1', config: {} },
                aggregator: { ref: 'sum@1', config: {} },
              },
            })
            return { sound, unsound, before, after: yield* titlesOf(batch.id) }
          }),
        ),
      ),
    )
    expect(sound.issues).toEqual([])
    expect(unsound.issues).not.toEqual([])
    expect(after).toEqual(before)
  })

  it('creates one as a draft with its first revision, for somebody who manages the round', async () => {
    const { made, row, refused, titles, missing } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-create')
            const { batch, item } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const input = draft(item.scoreGroupId, f)
            const refused = yield* Effect.exit(
              candidates.create(f.t, batch.id, input, f.principal(f.recorder)),
            )
            const made = yield* candidates.create(f.t, batch.id, input, f.principal(f.admin))
            const row = one<{ status: string; revision: string }>(
              yield* runSql(sql`
                select i.status, r.id as revision from assessment_items i
                join assessment_item_revisions r on r.item_id = i.id
                where i.id = ${made.itemId}`),
            )
            const missing = yield* Effect.exit(
              candidates.create(f.t, randomUUID(), input, f.principal(f.admin)),
            )
            return { made, row, refused, titles: yield* titlesOf(batch.id), missing }
          }),
        ),
      ),
    )
    expect(refusalOf(refused)?._tag).toBe('ACCESS_DENIED')
    expect(refusalOf(missing)?._tag).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(row).toEqual({ status: 'draft', revision: made.revisionId })
    expect(titles).toEqual(['Blood donation', '退役复学'])
  })

  it('leaves nothing when the transaction of whoever asked does not go through', async () => {
    const { failed, titles } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-joined')
            const { batch, item } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const failed = yield* Effect.flip(
              transaction(
                Effect.gen(function* () {
                  yield* candidates.create(
                    f.t,
                    batch.id,
                    draft(item.scoreGroupId, f),
                    f.principal(f.admin),
                  )
                  return yield* Effect.fail('its own record could not be kept' as const)
                }),
              ),
            )
            return { failed, titles: yield* titlesOf(batch.id) }
          }),
        ),
      ),
    )
    expect(failed).toBe('its own record could not be kept')
    expect(titles).toEqual(['退役复学'])
  })
})
