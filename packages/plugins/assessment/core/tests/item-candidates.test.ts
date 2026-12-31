import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { Effect, Layer } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { transaction } from '@qualy/plugin-database/server'
import { AssessmentItemCandidates, type CreateItemInput } from '../src/plugin.ts'
import { Assessment } from '../src/server/index.ts'
import { itemCandidatesLayer } from '../src/server/item-candidates.ts'
import { catalogLayers } from './support/catalogs.ts'
import { ok, one, refusalOf, run, runningBatch, seed, type Seeded } from './support/round.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'

// The face through which a question somebody else composed becomes one of
// the round's, and a group one of its groups: judged by the editor's own
// checks, saved by the editor's own save, and only ever for the person it is
// done for.

const draft = (scoreGroupId: string, f: Seeded, value = '1.00'): CreateItemInput => ({
  itemType: 'evidence',
  title: 'Blood donation',
  scoreGroupId,
  maxEntries: 1,
  config: {
    entryChannels: ['participant'],
    formConfig: { files: {} },
    scoringConfig: fixedScoring(value),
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

/** a round nobody has set anything up in, not started */
const emptyRound = (f: Seeded) =>
  Effect.flatMap(Assessment, (assessment) =>
    assessment.createBatch(
      f.t,
      {
        name: 'Fresh round',
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
      },
      f.principal(f.admin),
    ),
  )

describe.runIf(postgresAvailable)('questions composed outside the editor', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-candidates')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('finds the rounds somebody can see by what they are called', async () => {
    const { all, fresh, none, strange } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-rounds')
            yield* runningBatch(f)
            yield* emptyRound(f)
            const candidates = yield* AssessmentItemCandidates
            const rounds = (who: string, q: string) =>
              candidates.rounds(f.t, { q, page: 1, limit: 10 }, f.principal(who))
            return {
              all: yield* rounds(f.admin, ''),
              fresh: yield* rounds(f.admin, 'fresh'),
              none: yield* rounds(f.admin, 'no such round'),
              strange: yield* rounds(f.recorder, ''),
            }
          }),
        ),
      ),
    )
    expect(all).toMatchObject({ total: 2, page: 1, pageSize: 10 })
    expect(all.items.every(({ manageable }) => manageable)).toBe(true)
    expect(fresh.items).toEqual([
      { id: expect.any(String), name: 'Fresh round', status: 'draft', manageable: true },
    ])
    expect(none).toMatchObject({ items: [], total: 0 })
    // whoever works on a round without preparing it is told so
    expect(strange.items.map(({ manageable }) => manageable)).toEqual([false, false])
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
    expect(frame.batch).toMatchObject({ name: 'Round', status: 'active' })
    // what a step of a route may be made of, by the names people know
    expect(frame.roles.map((role) => role.name)).toEqual(['Class reviewer', 'Recorder'])
    // from the whole down to its smallest units
    expect(frame.orgTypes.map((type) => type.name)).toEqual(['College', 'Class'])
    expect(frame.groups.map((group) => group.name)).toEqual(['文体'])
    // the questions come whole, their review routes with them
    expect(frame.items).toMatchObject([
      { id: itemId, currentRevision: { reviewPolicy: { normal: { stages: [{ id: 'class' }] } } } },
    ])
    expect(frame.itemTypes).toContain('evidence')
    // somebody who works on the round without managing it cannot place
    // anything, and is not told who could be asked to review
    expect(ok(stranger)).toMatchObject({ manageable: false, roles: [], orgTypes: [] })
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
                ...fixedScoring('1.00'),
                calculator: { ref: 'nothing@1', config: {} },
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

  it('finds one that is still a draft for whoever composes, and for nobody else', async () => {
    const { mine, theirs, published, missing } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-find')
            const { batch, item } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const { itemId } = yield* candidates.create(
              f.t,
              batch.id,
              draft(item.scoreGroupId, f),
              f.principal(f.admin),
            )
            const find = (id: string, who: string) =>
              Effect.exit(candidates.find(f.t, id, f.principal(who)))
            return {
              mine: yield* find(itemId, f.admin),
              theirs: yield* find(itemId, f.recorder),
              published: yield* find(item.id, f.recorder),
              missing: yield* find(randomUUID(), f.admin),
            }
          }),
        ),
      ),
    )
    expect(ok(mine)).toMatchObject({ title: 'Blood donation', status: 'draft', manageable: true })
    expect(refusalOf(theirs)?._tag).toBe('ASSESSMENT_ITEM_NOT_FOUND')
    expect(ok(published).manageable).toBe(false)
    expect(refusalOf(missing)?._tag).toBe('ASSESSMENT_ITEM_NOT_FOUND')
  })

  it('changes a draft as its editor would, on the state it was read in', async () => {
    const { changed, stale, refused } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('candidates-update')
            const { batch, item } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const input = draft(item.scoreGroupId, f)
            const made = yield* candidates.create(f.t, batch.id, input, f.principal(f.admin))
            const worth = (value: string) => ({
              title: 'Blood donation, whole blood',
              config: draft(item.scoreGroupId, f, value).config,
              ...(made.revisionId === null ? {} : { expectedRevisionId: made.revisionId }),
            })
            const refused = yield* Effect.exit(
              candidates.update(f.t, made.itemId, worth('2.00'), f.principal(f.recorder)),
            )
            const changed = yield* candidates.update(
              f.t,
              made.itemId,
              worth('2.00'),
              f.principal(f.admin),
            )
            const stale = yield* Effect.exit(
              candidates.update(f.t, made.itemId, worth('4.00'), f.principal(f.admin)),
            )
            return { changed, stale, refused }
          }),
        ),
      ),
    )
    expect(changed).toMatchObject({
      title: 'Blood donation, whole blood',
      status: 'draft',
      currentRevision: {
        revisionNo: 2,
        scoringConfig: { calculator: { config: { value: '2.00' } } },
      },
    })
    // somebody saved in between: what was put together no longer fits
    expect(refusalOf(stale)).toMatchObject({
      _tag: 'ASSESSMENT_ITEM_CONFIG_INVALID',
      issues: [{ path: 'expectedRevisionId', reason: 'item-revision-conflict' }],
    })
    expect(refusalOf(refused)?._tag).toBe('ACCESS_DENIED')
  })
})

describe.runIf(postgresAvailable)('groups composed outside the editor', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-group-candidates')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('builds the first tree of an empty round, parents before what is in them', async () => {
    const { result, stored, version } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('groups-first')
            const batch = yield* emptyRound(f)
            const candidates = yield* AssessmentItemCandidates
            const assessment = yield* Assessment
            const before = yield* assessment.listScoreGroups(f.t, batch.id, f.principal(f.admin))
            const result = yield* candidates.addGroups(
              f.t,
              batch.id,
              [
                { name: 'Whole', cap: '100', floor: null, into: null },
                { name: 'Conduct', cap: '15', floor: '0', into: { at: 0 } },
                { name: 'Volunteering', cap: '3', floor: null, into: { at: 1 } },
                { name: 'Sports', cap: null, floor: null, into: { at: 0 } },
              ],
              f.principal(f.admin),
            )
            const stored = yield* assessment.listScoreGroups(f.t, batch.id, f.principal(f.admin))
            return { result, stored, version: { before: before.version, after: stored.version } }
          }),
        ),
      ),
    )
    const named = (name: string) => stored.groups.find((group) => group.name === name)!
    expect(stored.groups.map((group) => group.name)).toEqual([
      'Whole',
      'Conduct',
      'Volunteering',
      'Sports',
    ])
    expect(result.added).toEqual(stored.groups.map((group) => group.id))
    expect(named('Whole')).toMatchObject({ parentGroupId: null, cap: '100.0000' })
    expect(named('Conduct')).toMatchObject({ parentGroupId: named('Whole').id, floor: '0.0000' })
    expect(named('Volunteering').parentGroupId).toBe(named('Conduct').id)
    expect(named('Sports')).toMatchObject({ parentGroupId: named('Whole').id, cap: null })
    expect(version.after).toBe(version.before + 1)
  })

  it('puts new ones beside those there are, whatever was saved meanwhile', async () => {
    const { before, after, history } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('groups-beside')
            const { batch } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const assessment = yield* Assessment
            const admin = f.principal(f.admin)
            const read = yield* assessment.listScoreGroups(f.t, batch.id, admin)
            const paper = read.groups[0]!
            // somebody renames the paper after it was read
            yield* assessment.replaceScoreGroups(
              f.t,
              batch.id,
              {
                groups: [{ ...paper, name: 'Renamed' }],
                expectedVersion: read.version,
              },
              admin,
            )
            const before = yield* assessment.listScoreGroups(f.t, batch.id, admin)
            yield* candidates.addGroups(
              f.t,
              batch.id,
              [{ name: 'Arts', cap: '5', floor: null, into: { id: paper.id } }],
              admin,
            )
            const after = yield* assessment.listScoreGroups(f.t, batch.id, admin)
            const history = one<{ diff: unknown; actor_id: string }>(
              yield* runSql(sql`
                select diff, actor_id from batch_config_revisions
                 where batch_id = ${batch.id} order by revision desc limit 1`),
            )
            return { before, after, history: { ...history, by: f.admin } }
          }),
        ),
      ),
    )
    expect(after.groups[0]).toEqual(before.groups[0])
    expect(after.groups[1]).toMatchObject({ name: 'Arts', parentGroupId: before.groups[0]!.id })
    expect(history.diff).toEqual({ scoreGroups: { added: ['Arts'] } })
    expect(history.actor_id).toBe(history.by)
  })

  it('refuses all of them for what is wrong with any', async () => {
    const { refusals, untouched, archived, stranger } = ok(
      await run(
        db.url,
        withFace(
          Effect.gen(function* () {
            const f = yield* seed('groups-refused')
            const { batch } = yield* runningBatch(f)
            const candidates = yield* AssessmentItemCandidates
            const assessment = yield* Assessment
            const admin = f.principal(f.admin)
            const paper = (yield* assessment.listScoreGroups(f.t, batch.id, admin)).groups[0]!
            const add = (
              groups: Parameters<typeof candidates.addGroups>[2],
              as = admin,
              to = batch.id,
            ) => Effect.exit(candidates.addGroups(f.t, to, groups, as))
            const refusals = yield* add([
              { name: 'Fine', cap: '5', floor: '0', into: { id: paper.id } },
              { name: 'A second whole', cap: null, floor: null, into: null },
              { name: 'Nowhere', cap: null, floor: null, into: { id: randomUUID() } },
              // only what stands before it can hold it
              { name: 'Ahead of itself', cap: null, floor: null, into: { at: 3 } },
              { name: 'Upside down', cap: '1', floor: '2', into: { at: 0 } },
            ])
            const untouched = yield* assessment.listScoreGroups(f.t, batch.id, admin)
            const stranger = yield* add(
              [{ name: 'Mine', cap: null, floor: null, into: { id: paper.id } }],
              f.principal(f.recorder),
            )
            yield* runSql(
              sql`update assessment_batches set status = 'archived' where id = ${batch.id}`,
            )
            const archived = yield* add([
              { name: 'Too late', cap: null, floor: null, into: { id: paper.id } },
            ])
            return { refusals, untouched, archived, stranger }
          }),
        ),
      ),
    )
    expect(refusalOf(refusals)).toMatchObject({
      _tag: 'ASSESSMENT_SCORE_GROUP_INVALID',
      refusals: [
        { reason: 'one-paper-only', index: 1 },
        { reason: 'parent-not-in-batch', index: 2 },
        { reason: 'parent-not-in-batch', index: 3 },
        { reason: 'floor-above-cap', index: 4 },
      ],
    })
    expect(untouched.groups).toHaveLength(1)
    expect(refusalOf(stranger)?._tag).toBe('ACCESS_DENIED')
    expect(refusalOf(archived)?._tag).toBe('ASSESSMENT_BATCH_READ_ONLY')
  })
})
