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
          const { dictionaryId } = yield* client.createDictionary({
            payload: { orgNodeId: w.units.north, name: '活动目录', nameColumn: '名称' },
          })
          const params = { dictionaryId }
          const ticket = yield* client.prepareDictionaryUpload({
            params,
            payload: { fileName: 'a.csv', declaredMime: 'text/csv', size: '10' },
          })
          const { importId } = yield* w.listed(dictionaryId, words(LIST), '活动.csv')
          const of = { ...params, importId }
          const preview = yield* client.previewDictionaryImport({
            params: of,
            payload: { table: 0, head: 0, existing: 'keep' },
          })
          const applied = yield* client.applyDictionaryImport({ params: of, payload: {} })
          const gone = yield* refusalOf(
            client.openDictionaryImport({
              params,
              payload: { reservationId: '00000000-0000-7000-8000-000000000001' },
            }),
          )
          const repeated = yield* client.listRepeatedNames({ params, query: {} })
          const [again] = repeated.items
          const merged = yield* client.mergeDictionaryRows({
            params,
            payload: { keys: again!.rows.map(({ key }) => key) },
          })
          const { draft } = yield* client.getDictionary({ params })
          const set = yield* client.putDictionaryColumns({
            params,
            payload: {
              revision: draft!.revision,
              columns: [
                ...draft!.columns.map((column) =>
                  column.name === '级别'
                    ? { ...column, kind: 'choice' as const, options: ['一级', '二级'] }
                    : column,
                ),
                { name: '停办', kind: 'flag', role: null },
              ],
            },
          })
          const [name, short] = set.columns.map(({ key }) => key) as [string, string]
          const added = yield* client.addDictionaryRows({
            params,
            payload: { rows: [{ [name]: '秋季义诊' }, { [name]: '图书漂流' }] },
          })
          const changed = yield* client.changeDictionaryRow({
            params: { ...params, key: added.keys[0]! },
            payload: { revision: 1, cells: { [short]: '秋诊' } },
          })
          yield* client.removeDictionaryRows({ params, payload: { keys: [added.keys[1]!] } })
          const { number } = yield* client.publishDictionary({ params })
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
          const { items } = yield* client.listDictionaryRows({ params, query: { search: '义诊' } })
          yield* client.removeDictionaryRows({ params, payload: { keys: [items[0]!.key] } })
          yield* client.publishDictionary({ params })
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
          const list = yield* client.listDictionaries({ query: { search: '讲座' } })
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
            ticket,
            preview,
            applied,
            gone,
            again: again!,
            merged,
            set,
            changed,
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
    expect(result.preview).toMatchObject({
      head: 0,
      existing: 'keep',
      counts: { rows: 3, fresh: 3, repeated: 1 },
    })
    expect(result.applied).toEqual({ fresh: 3, changed: 0, repeated: 1 })
    expect(result.gone).toBe('ASSESSMENT_DICTIONARY_IMPORT_REFUSED')
    expect(result.again).toMatchObject({ name: '社区讲座', same: false })
    expect(result.merged).toMatchObject({ rows: 2, repeated: 0 })
    expect(result.set.columns).toHaveLength(5)
    expect(result.changed).toMatchObject({ rows: 4, revision: 2 })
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
    expect(result.uses).toMatchObject([{ number: 1 }])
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
