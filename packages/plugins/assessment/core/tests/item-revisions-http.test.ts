import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { serveAssessment, signIn } from './support/http.ts'
import { ok, run, runningBatch, seed } from './support/round.ts'

// What a question has been, as whoever composes the round reads it: newest
// first, a page at a time, each step with the person who took it.

interface Revision {
  readonly revisionNo: number
  readonly reason: string | null
  readonly authorName: string | null
  readonly displayConfig: { readonly description?: string }
}

let db: Awaited<ReturnType<typeof createTestContext>>
let web: ReturnType<typeof serveAssessment>
let fixture: { itemId: string; otherId: string }

describe.runIf(postgresAvailable)("a question's history, as served", () => {
  beforeAll(async () => {
    db = await createTestContext('assessment-item-revisions')
    fixture = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-revisions')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f)
          const config = {
            entryChannels: g.item.currentRevision!.entryChannels,
            formConfig: g.item.currentRevision!.formConfig,
            scoringConfig: g.item.currentRevision!.scoringConfig,
            reviewPolicy: g.item.currentRevision!.reviewPolicy,
          }
          for (const words of ['second', 'third']) {
            yield* assessment.updateItem(
              f.t,
              g.item.id,
              { config: { ...config, displayConfig: { description: words } }, reason: words },
              admin,
            )
          }
          const other = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '志愿服务',
              scoreGroupId: g.item.scoreGroupId,
              maxEntries: 1,
              config,
            },
            admin,
          )
          yield* signIn(f.t, { composer: f.admin, participant: f.s1 })
          return { itemId: g.item.id, otherId: other.id }
        }),
      ),
    )
    web = serveAssessment(db.url, 'item-revisions')
  }, 120_000)

  afterAll(async () => {
    await web?.dispose()
    await db?.dispose()
  })

  const read = async (query = '', itemId = fixture.itemId, token = 'composer') => {
    const answer = await web.ask(token, `/assessment/items/${itemId}/revisions${query}`)
    return {
      status: answer.status,
      code: answer.body['_tag'],
      revisions: (answer.body['revisions'] ?? []) as readonly Revision[],
      next: (answer.body['nextCursor'] ?? null) as string | null,
    }
  }

  it('lists every revision, newest first, with who saved it and why', async () => {
    const all = await read()
    expect(all.revisions.map((one) => [one.revisionNo, one.reason])).toEqual([
      [3, 'third'],
      [2, 'second'],
      [1, null],
    ])
    expect(all.revisions[0]!.displayConfig.description).toBe('third')
    expect(all.revisions[2]!.displayConfig.description).toBeUndefined()
    expect(all.revisions.every((one) => (one.authorName ?? '') !== '')).toBe(true)
    expect(all.next).toBeNull()
  })

  it('goes on from where a page ended, and only for the question it was drawn from', async () => {
    const first = await read('?limit=2')
    expect(first.revisions.map((one) => one.revisionNo)).toEqual([3, 2])
    const rest = await read(`?limit=2&cursor=${encodeURIComponent(first.next!)}`)
    expect(rest.revisions.map((one) => one.revisionNo)).toEqual([1])
    expect(rest.next).toBeNull()
    const elsewhere = await read(`?cursor=${encodeURIComponent(first.next!)}`, fixture.otherId)
    expect([elsewhere.status, elsewhere.code]).toEqual([400, 'BAD_REQUEST'])
  })

  it('is for whoever composes the round, not for those who file on it', async () => {
    const refused = await read('', fixture.itemId, 'participant')
    expect([refused.status, refused.code]).toEqual([403, 'ACCESS_DENIED'])
    const nowhere = await read('', '00000000-0000-7000-8000-000000000001')
    expect(nowhere.code).toBe('ASSESSMENT_ITEM_NOT_FOUND')
  })
})
