import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { serveAssessment, signIn } from './support/http.ts'
import { ok, run, runningBatch, seed } from './support/round.ts'

// Who a review route has nowhere to stand for, as the screens ask it: over
// the wire, with a session, one question's route or one composed set of
// unit kinds and never both. The service suite proves the answer; this one
// proves what a request that does not say which people it is about gets
// back, in the shape every other refusal on the api has.

const token = 'reach-http-token'

let db: Awaited<ReturnType<typeof createTestContext>>
let web: ReturnType<typeof serveAssessment>
let fixture: { batchId: string; itemId: string; classType: string }

describe.runIf(postgresAvailable)('routes with nowhere to stand, as served', () => {
  beforeAll(async () => {
    db = await createTestContext('assessment-reach-http')
    fixture = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('reach-http')
          const g = yield* runningBatch(f)
          yield* signIn(f.t, { [token]: f.admin })
          return { batchId: g.batch.id, itemId: g.item.id, classType: f.classType }
        }),
      ),
    )
    web = serveAssessment(db.url, 'reach-http')
  }, 120_000)

  afterAll(async () => {
    await web?.dispose()
    await db?.dispose()
  })

  const ask = (query: string) =>
    web.ask(token, `/assessment/batches/${fixture.batchId}/unreachable-participants${query}`)

  it('refuses a request that names both a question and unit kinds', async () => {
    const both = await ask(`?itemId=${fixture.itemId}&nodeTypeIds=${fixture.classType}`)
    expect(both.status).toBe(400)
    expect(both.body['_tag']).toBe('BAD_REQUEST')
  })

  it('refuses a request that names neither', async () => {
    const neither = await ask('')
    expect(neither.status).toBe(400)
    expect(neither.body['_tag']).toBe('BAD_REQUEST')
  })

  it('serves numbered reviewer pages with authorized counts and accepts repeated exclusions', async () => {
    const answer = await web.ask(
      token,
      `/assessment/review/inbox?batchId=${fixture.batchId}&view=person&page=99&limit=1&exclude=${fixture.itemId}&exclude=${fixture.classType}`,
    )
    expect(answer.status).toBe(200)
    expect(answer.body).toMatchObject({
      items: [],
      total: 0,
      page: 1,
      pageSize: 1,
      queueTotal: 0,
      groups: [],
      groupTotal: 0,
      previousId: null,
      nextId: null,
    })
  })

  // `route` picks one of a saved question's two routes; a route still being
  // composed is the unit kinds themselves, so there is nothing for it to pick
  it('answers unit kinds alone, whatever route is named beside them', async () => {
    const plain = await ask(`?nodeTypeIds=${fixture.classType}`)
    const routed = await ask(`?nodeTypeIds=${fixture.classType}&route=escalation`)
    expect(plain.status).toBe(200)
    expect(plain.body['total']).toBe(2)
    expect(routed).toEqual(plain)
  })
})
