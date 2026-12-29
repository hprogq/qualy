import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { words } from './support/files.ts'
import { served } from './support/http.ts'
import { ok, refusalOf, run, world } from './support/world.ts'

// Every address of the dictionaries once, as the pages ask it.

const LIST = `活动,简称,级别,截止
春季义诊,义诊,一级,2027.4.30
社区讲座,,二级,2027.5.31
社区讲座,讲座,二级,2027.5.31`

describe.runIf(postgresAvailable)('dictionaries over the wire', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-dictionaries-http')
  })
  afterAll(() => db?.dispose())

  it('answer whoever keeps them, and whoever runs a round', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('bk-http')
          const clientOf = yield* served
          const client = yield* clientOf(w.admin)
          const north = { orgNodeId: w.units.north }
          const begun = yield* client.createDictionary({
            payload: { ...north, name: '活动目录', columns: ['列 1', '列 2'] },
          })
          const ticket = yield* client.prepareDictionaryUpload({
            payload: { fileName: 'a.csv', declaredMime: 'text/csv', size: '10' },
          })
          const { importId } = yield* w.listed(words(LIST), '活动.csv')
          const listed = yield* client.listDictionaryImportRows({
            params: { importId },
            query: { tables: '0', from: '1' },
          })
          const { dictionaryIds } = yield* client.createDictionariesFromFiles({
            payload: { ...north, files: [{ importId, tables: [0] }], together: true },
          })
          const dictionaryId = dictionaryIds[0]!
          const params = { dictionaryId }
          const gone = yield* refusalOf(
            client.openDictionaryImport({
              payload: { reservationId: '00000000-0000-7000-8000-000000000001' },
            }),
          )
          const sheet = yield* client.getDictionarySheet({ params, query: {} })
          const [name, short, level] = sheet.columns.map(({ key }) => key) as [
            string,
            string,
            string,
          ]
          const of = { rows: [], removed: [], imports: [] }
          const saved = yield* client.putDictionarySheet({
            params,
            payload: {
              ...of,
              editionId: sheet.edition.id,
              revision: sheet.edition.revision,
              columns: [
                ...sheet.columns.map((column) =>
                  column.key === level
                    ? { ...column, kind: 'choice' as const, options: ['一级', '二级'] }
                    : column,
                ),
                { key: 'closed00', name: '停办', kind: 'flag', prime: false },
              ],
              rows: [
                { key: randomUUID(), position: 9, cells: { [name]: '秋季义诊', [short]: '秋诊' } },
              ],
              removed: [sheet.rows[1]!.key],
            },
          })
          const at = { editionId: saved.editionId, revision: saved.revision }
          const { number } = yield* client.publishDictionary({
            params,
            payload: { label: '首次发布', ...at },
          })
          const copy = yield* client.copyDictionary({
            params,
            payload: { ...north, name: '活动目录（副本）', editionId: at.editionId },
          })
          yield* client.renameDictionary({ params, payload: { name: '公益活动目录' } })

          const sharing = yield* client.getDictionarySharing({ params })
          const offered = yield* client.putDictionarySharing({
            params,
            payload: { token: sharing.token, unitIds: [w.units.south] },
          })
          const round = { batchId: w.batchId }
          const question = { ...round, itemId: w.items.training }
          const { dictionaries: choices } = yield* client.listRoundDictionaries({ params: round })
          const bound = yield* client.putQuestionDictionaries({
            params: question,
            payload: { token: null, dictionaryIds: [dictionaryId] },
          })
          const found = yield* client.findDictionaryRows({
            params: question,
            query: { q: '参加社区讲座三次' },
          })
          const page = yield* client.getDictionarySheet({
            params,
            query: { edition: at.editionId, from: '0' },
          })
          const less = yield* client.putDictionarySheet({
            params,
            payload: { ...of, ...at, removed: [page.rows[0]!.key] },
          })
          yield* client.publishDictionary({
            params,
            payload: { label: '更正', editionId: less.editionId, revision: less.revision },
          })
          const { questions } = yield* client.listQuestionDictionaries({ params: round })
          const { editions } = yield* client.getDictionary({ params })
          const compared = yield* client.compareDictionaryEditions({
            params,
            query: { from: editions[1]!.id, to: editions[0]!.id },
          })
          const followed = yield* client.followDictionaryEdition({
            params: question,
            payload: { follow: [], keep: [dictionaryId] },
          })
          const { uses } = yield* client.listDictionaryUses({ params })
          yield* client.withdrawDictionary({ params, payload: { withdrawn: true } })
          const list = yield* client.listDictionaries({ query: { search: '公益' } })
          const kept = yield* refusalOf(client.discardDictionaryDraft({ params }))
          const stranger = yield* clientOf(w.principal(w.users.luo))
          const refused = [
            yield* refusalOf(stranger.listDictionaries({ query: {} })),
            yield* refusalOf(stranger.getDictionary({ params })),
            yield* refusalOf(
              stranger.findDictionaryRows({ params: question, query: { q: '义诊' } }),
            ),
          ]
          return {
            begun,
            ticket,
            listed,
            gone,
            sheet,
            saved,
            copy,
            page,
            number,
            offered,
            choices,
            bound,
            found,
            questions,
            compared,
            followed,
            uses,
            list,
            kept,
            refused,
          }
        }),
      ),
    )
    expect(result.ticket.grant.driver).not.toBe('')
    expect(result.listed).toMatchObject({ total: 3, from: 1 })
    expect(result.listed.columns.map(({ name, kind }) => [name, kind])).toEqual([
      ['活动', 'text'],
      ['简称', 'text'],
      ['级别', 'text'],
      ['截止', 'date'],
    ])
    expect(result.listed.rows[0]).toEqual(['社区讲座', '', '二级', '2027.5.31'])
    expect(result.gone).toBe('ASSESSMENT_DICTIONARY_IMPORT_REFUSED')
    expect(result.sheet).toMatchObject({ total: 3, removed: 0, edition: { number: 1 } })
    expect(result.saved).toMatchObject({ rows: 3, repeated: 0, revision: 2 })
    expect(result.copy.dictionaryId).not.toBe(result.begun.dictionaryId)
    expect(result.copy).toMatchObject({ rows: 3, revision: 1 })
    expect(result.page.columns).toHaveLength(5)
    expect(result.number).toBe(1)
    expect(result.offered.units).toMatchObject([{ name: '南区' }])
    expect(result.choices).toMatchObject([{ name: '公益活动目录', rows: 3 }])
    expect(result.bound.dictionaries).toMatchObject([{ number: 1, later: null }])
    expect(result.found.rows[0]).toMatchObject({ why: { name: '社区讲座', how: 'inside' } })
    expect(result.questions[0]!.dictionaries).toMatchObject([
      { later: { number: 2, removed: 1, added: 0, changed: 0, columns: 0 } },
    ])
    expect(result.compared).toMatchObject({ removed: 1, total: 1, items: [{ now: null }] })
    // somebody said to keep to the edition there is, and is not asked about this one again
    expect(result.followed.dictionaries).toMatchObject([{ number: 1, later: null }])
    expect(result.uses).toMatchObject([
      { number: 1, label: '首次发布', current: false, boundAt: expect.stringMatching(/Z$/) },
    ])
    expect(result.list.items).toMatchObject([
      { name: '公益活动目录', withdrawn: true, published: true, uses: 1, changes: 0 },
    ])
    expect(result.kept).toBe('ASSESSMENT_DICTIONARY_REFUSED')
    expect(result.refused).toEqual([
      'ACCESS_DENIED',
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
      'ACCESS_DENIED',
    ])
  })
})
