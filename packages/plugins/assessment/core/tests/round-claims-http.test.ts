import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { openWorkbook } from '@qualy/spreadsheet'
import { rewritableHistory } from './support/history.ts'
import { serveAssessment, signIn } from './support/http.ts'
import { filledRound, LEVEL } from './support/round-claims.ts'
import { ok, run } from './support/round.ts'

// The claims of a round as they are served: the shapes a page is built on,
// the addresses that stand beside one another, and a workbook that is one.

const ADMIN = 'claims-http-admin'
const STUDENT = 'claims-http-student'

let db: Awaited<ReturnType<typeof createTestContext>>
let web: ReturnType<typeof serveAssessment>
let fixture: { batchId: string; itemId: string; moved: string; refused: string; person: string }

describe.runIf(postgresAvailable)('the claims of a round, as served', () => {
  beforeAll(async () => {
    db = await createTestContext('assessment-claims-http')
    await rewritableHistory(db)
    fixture = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, claims } = yield* filledRound('claims-http')
          yield* signIn(f.t, { [ADMIN]: f.admin, [STUDENT]: f.s1 })
          return {
            batchId: g.batch.id,
            itemId: g.item.id,
            moved: claims.moved.entryId,
            refused: claims.refused.entryId,
            person: g.p1,
          }
        }),
      ),
    )
    web = serveAssessment(db.url, 'claims-http')
  }, 120_000)

  afterAll(async () => {
    await web?.dispose()
    await db?.dispose()
  })

  const at = (path: string) => `/assessment/batches/${fixture.batchId}/claims${path}`

  it('serves the table with its instants as text and nothing of where answers are kept', async () => {
    const { itemId, moved, person } = fixture
    const table = await web.ask(ADMIN, at(`?itemId=${itemId}&people=${person}&sort=filed&limit=2`))
    expect(table.status).toBe(200)
    expect(table.body).toMatchObject({ total: 3, page: 1, pageSize: 2, people: 1 })
    const [first] = table.body['items'] as Record<string, unknown>[]
    expect(first).toMatchObject({
      entryId: moved,
      filedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string,
      cells: { [LEVEL]: 'provincial' },
      was: { [LEVEL]: 'national' },
    })
    const [name, level] = table.body['fields'] as Record<string, unknown>[]
    expect(name).toEqual({
      key: 'field:name',
      name: 'Contest',
      kind: 'text',
      whole: false,
      options: [],
      staff: false,
      judged: false,
    })
    expect(level).toMatchObject({ judged: true })
    const bad = await web.ask(ADMIN, at(`?filter=${encodeURIComponent('[1]')}`))
    expect([bad.status, bad.body['_tag']]).toEqual([400, 'BAD_REQUEST'])
  })

  it('tells one claim from the lists that stand beside it in the address', async () => {
    const one = await web.ask(ADMIN, at(`/${fixture.moved}`))
    expect(one.body['claim']).toMatchObject({ entryId: fixture.moved, state: 'settled' })
    expect((await web.ask(ADMIN, at('/contents'))).body).toMatchObject({
      items: [{ all: 6, review: 2 }],
      acts: 4,
    })
    const acts = await web.ask(ADMIN, at('/acts?limit=1'))
    expect(acts.body).toMatchObject({ total: 4, fields: [], items: [{ verdict: 'ask' }] })
    const people = await web.ask(ADMIN, at('/people?search=zhang'))
    expect(people.body).toMatchObject({ found: 1, people: [{ name: 'Zhang San', many: 3 }] })
    // whoever only takes part has nothing to look for here
    for (const path of ['', '/contents', '/acts', '/findings', `/${fixture.moved}`])
      expect((await web.ask(STUDENT, at(path))).status, path).toBe(403)
  })

  it('notes a finding as looked at, and takes the note back', async () => {
    const { itemId } = fixture
    // laid together by two fields at once, with a comma between as the address has them
    const by = ['field:name', LEVEL]
    const found = async () => {
      const { body } = await web.ask(
        ADMIN,
        at(`/findings/${itemId}?by=${by.join(',')}&on=${LEVEL}&limit=1`),
      )
      expect(body['compared']).toMatchObject({ by, on: LEVEL })
      return (body['differ'] as { items: Record<string, unknown>[] }).items[0]!
    }
    const first = await found()
    expect(first).toMatchObject({ words: ['Alpha cup', 'national'], checked: null })
    const note = (over: object) =>
      web.ask(
        ADMIN,
        at('/findings'),
        {
          itemId,
          kind: 'differ',
          finding: first['key'],
          stamp: first['stamp'],
          by,
          on: LEVEL,
          checked: true,
          ...over,
        },
        'PUT',
      )
    expect((await note({ stamp: '0'.repeat(64) })).status).toBe(409)
    expect((await note({})).body).toEqual({ ok: true })
    expect((await found())['checked']).toMatchObject({ byName: 'Admin' })
    expect((await note({ checked: false })).status).toBe(200)
    expect((await found())['checked']).toBeNull()
  })

  it('hands a list over as a workbook', async () => {
    const response = await web.send(ADMIN, at('/exports'), {
      of: 'claims',
      itemId: fixture.itemId,
      course: false,
      sheets: 'one',
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('spreadsheetml')
    const book = await openWorkbook(new Uint8Array(await response.arrayBuffer()))
    // the product's own language, for a request that asks for none
    expect(book.worksheets[0]!.getCell('A1').value).toBe('姓名')
    expect(book.worksheets[0]!.rowCount).toBe(7)
  })
})
