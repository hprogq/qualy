import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { ReviewPoints } from '../src/points/service.ts'
import { ok, refusalOf, run, world } from './support/world.ts'

// The two lists claims are judged by: one for a whole round, one for each of
// its questions.

const NEW = { token: null }

describe.runIf(postgresAvailable)('the points a round is judged by', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-points')
  })
  afterAll(() => db?.dispose())

  it('are kept as they are written, for the round and for a question apart', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('bp-lists')
          const points = yield* ReviewPoints
          const at = (itemId: string | null) => (list: { readonly token: string | null }) =>
            points.replace(w.admin, w.batchId, itemId, {
              token: list.token,
              points: [
                { kind: 'condition', text: ' 证明盖有签发单位的印章。 ' },
                { kind: 'method', text: '一天按八学时计。' },
              ],
            })
          const { round: nothing } = yield* points.list(w.admin, w.batchId)
          const round = yield* at(null)(nothing)
          const own = yield* points.replace(w.admin, w.batchId, w.items.training, {
            token: nothing.token,
            points: [{ kind: 'condition', text: '培训在材料时间内完成。' }],
          })
          const all = yield* points.list(w.admin, w.batchId)
          return { w, nothing, round, own, all, changed: w.changed() }
        }),
      ),
    )
    expect(result.nothing.points).toEqual([])
    expect(result.round.points.map(({ kind, text }) => [kind, text])).toEqual([
      ['condition', '证明盖有签发单位的印章。'],
      ['method', '一天按八学时计。'],
    ])
    expect(result.all.round).toEqual(result.round)
    expect(result.all.questions).toEqual([{ itemId: result.w.items.training, ...result.own }])
    expect(result.changed.map(({ itemId }) => itemId)).toEqual([null, result.w.items.training])
  })

  it('keep what they said before, whatever is changed, moved or taken off', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('bp-versions')
          const points = yield* ReviewPoints
          const { round: nothing } = yield* points.list(w.admin, w.batchId)
          const write = (
            token: string | null,
            list: readonly { id?: string; kind: 'condition' | 'method'; text: string }[],
          ) => points.replace(w.admin, w.batchId, null, { token, points: list })
          const first = yield* write(nothing.token, [
            { kind: 'condition', text: '甲' },
            { kind: 'condition', text: '乙' },
            { kind: 'condition', text: '丙' },
          ])
          const [a, b, c] = first.points
          const second = yield* write(first.token, [
            { ...c!, text: '丙' },
            { ...a!, text: '甲，且须签字' },
          ])
          // the same list once more is no change, and says nothing to anybody
          const told = w.changed().length
          const same = yield* write(second.token, [...second.points])
          const quiet = w.changed().length === told
          const late = yield* refusalOf(write(first.token, []))
          const foreign = yield* refusalOf(
            points.replace(w.admin, w.batchId, w.items.training, {
              token: nothing.token,
              points: [{ ...a!, text: '甲' }],
            }),
          )
          const { rows } = yield* runSql<{ text: string; revision: number }>(sql`
            select text, revision from review_point_versions
            where tenant_id = ${w.t} order by id`)
          const { rows: gone } = yield* runSql<{ id: string }>(sql`
            select id from review_points where tenant_id = ${w.t} and removed_at is not null`)
          return { first, second, same, quiet, late, foreign, rows, gone, b }
        }),
      ),
    )
    expect(result.second.points.map(({ text }) => text)).toEqual(['丙', '甲，且须签字'])
    // moving one changes nothing it says; saying something else does
    expect(result.rows).toEqual([
      { text: '甲', revision: 1 },
      { text: '乙', revision: 1 },
      { text: '丙', revision: 1 },
      { text: '甲，且须签字', revision: 2 },
    ])
    expect(result.gone.map(({ id }) => id)).toEqual([result.b!.id])
    expect(result.same).toEqual(result.second)
    expect(result.quiet).toBe(true)
    expect(result.late).toBe('ASSESSMENT_REVIEW_POINTS_CHANGED')
    expect(result.foreign).toBe('BAD_REQUEST')
  })

  it('are written by whoever runs the round, and read by whoever judges it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('bp-readers')
          const points = yield* ReviewPoints
          const { round } = yield* points.list(w.admin, w.batchId)
          yield* points.replace(w.admin, w.batchId, null, {
            token: round.token,
            points: [{ kind: 'condition', text: '证明盖有印章。' }],
          })
          yield* points.replace(w.admin, w.batchId, w.items.training, {
            token: round.token,
            points: [{ kind: 'method', text: '按学时计。' }],
          })
          yield* points.replace(w.admin, w.batchId, w.items.contest, {
            token: round.token,
            points: [{ kind: 'method', text: '按名次计。' }],
          })
          const instanceId = yield* w.filed
          const read = (userId: string) => w.reading.ofClaim(w.principal(userId), instanceId)
          const write = (userId: string) =>
            points.replace(w.principal(userId), w.batchId, null, { ...NEW, points: [] })
          return {
            seen: yield* read(w.users.reviewer),
            hidden: yield* refusalOf(read(w.users.luo)),
            unknown: yield* refusalOf(read(w.users.stranger)),
            refused: yield* refusalOf(write(w.users.reviewer)),
            unread: yield* refusalOf(points.list(w.principal(w.users.reviewer), w.batchId)),
            nowhere: yield* refusalOf(
              points.replace(w.admin, w.batchId, crypto.randomUUID(), { ...NEW, points: [] }),
            ),
          }
        }),
      ),
    )
    // those of the round and its own, and none of another question
    const { round, question } = result.seen.points
    expect(round.points.map(({ kind, text }) => [kind, text])).toEqual([
      ['condition', '证明盖有印章。'],
    ])
    expect(question.points.map(({ kind, text }) => [kind, text])).toEqual([
      ['method', '按学时计。'],
    ])
    expect(result.seen.manages).toBe(false)
    // whoever files a claim would file to them
    expect(result.hidden).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    expect(result.unknown).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    expect(result.refused).toBe('ACCESS_DENIED')
    expect(result.unread).toBe('ACCESS_DENIED')
    expect(result.nowhere).toBe('ASSESSMENT_ITEM_NOT_FOUND')
  })
})
