import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import type { ListedDictionary, PendingDictionary } from '../src/client/api.ts'
import DictionariesPage from '../src/client/DictionariesPage.tsx'
import { idOf } from './support/charter.tsx'
import { DICTIONARY, fileServer, listed, OTHER_UNIT, UNIT } from './support/dictionary.tsx'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// The dictionaries that come to somebody, and how one is begun.

afterEach(() => page.viewport(1280, 800))

type Query = Partial<Record<'unit' | 'offered' | 'search' | 'page' | 'order', string>>

const waits = (at: number, more: Partial<PendingDictionary> = {}): PendingDictionary => ({
  id: idOf('d100', at),
  name: `新名录 ${String(at)}`,
  unit: UNIT,
  reading: null,
  rows: 129,
  repeated: 0,
  broughtAt: '2026-01-09T02:00:00.000Z',
  ...more,
})

const open = async (
  all: readonly ListedDictionary[],
  {
    search = '',
    units = [{ ...UNIT, parentId: null, depth: 0 }],
    offered = [],
    pending = [],
    more = {},
  }: {
    search?: string
    units?: readonly object[]
    /** the ids of those another unit offers */
    offered?: readonly string[]
    pending?: readonly PendingDictionary[]
    more?: object
  } = {},
) => {
  const asked: Query[] = []
  const made: unknown[] = []
  await renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment-basis/dictionaries', path: '/library/dictionaries', layout: 'a' },
              {
                id: 'assessment-basis/dictionary',
                path: '/library/dictionaries/:dictionaryId',
                layout: 'a',
              },
            ],
          }),
      },
      assessmentBasis: {
        dictionaryOverview: () => {
          const own = all.filter(({ id }) => !offered.includes(id))
          return Effect.succeed({
            all: all.length,
            units: [UNIT, OTHER_UNIT].flatMap((unit) => {
              const many = own.filter((one) => one.unit.id === unit.id).length
              return many === 0 ? [] : [{ ...unit, depth: 0, many }]
            }),
            offered: all.length - own.length,
            pending: { all: pending.length, due: pending.length },
          })
        },
        listDictionaries: ({ query }: { query: Query }) => {
          asked.push(query)
          const items = all.filter(
            ({ id, name, unit }) =>
              (query.unit === undefined || (unit.id === query.unit && !offered.includes(id))) &&
              (query.offered === undefined || offered.includes(id)) &&
              name.includes(query.search ?? ''),
          )
          return Effect.succeed({ items, total: items.length, page: 1, pageSize: 50 })
        },
        listPendingDictionaries: ({ query }: { query: Query }) => {
          asked.push(query)
          return Effect.succeed({
            items: pending,
            total: pending.length,
            page: 1,
            pageSize: 50,
          })
        },
        listCharterUnits: () => Effect.succeed({ units }),
        createDictionary: ({ payload }: { payload: unknown }) => {
          made.push(payload)
          return Effect.succeed({ dictionaryId: DICTIONARY })
        },
        createDictionariesFromFiles: ({
          payload,
        }: {
          payload: { together: boolean; files: readonly { tables: readonly number[] }[] }
        }) => {
          made.push(payload)
          const many = payload.together ? 1 : payload.files.flatMap(({ tables }) => tables).length
          return Effect.succeed({ dictionaryIds: Array.from({ length: many }, () => DICTIONARY) })
        },
        ...more,
      },
    }),
    route: `/library/dictionaries${search}`,
    routes: [
      {
        path: '/library/dictionaries',
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <DictionariesPage />
          </div>
        ),
      },
      { path: '/library/dictionaries/:dictionaryId', element: <div data-testid="one-of-them" /> },
    ],
  })
  return { asked, made }
}

/** what an element says by now, for as long as it takes to say it */
const says = (what: { readonly element: () => Element }) =>
  expect.poll(() => what.element().textContent ?? '')
const lines = () => page.getByTestId('dictionary')
const names = () =>
  lines()
    .elements()
    .map((one) => /名录 \d/u.exec(one.textContent)?.[0])

describe('the dictionaries that come to somebody', () => {
  it('say what is in each of them, and how one stands that is not simply in force', async () => {
    await page.viewport(1600, 900)
    await open([
      listed(1, { uses: 2 }),
      listed(2, { revising: true }),
      listed(3, { withdrawn: true, revising: true, unit: OTHER_UNIT }),
    ])
    await expect.poll(() => lines().elements().length).toBe(3)
    const said = lines()
      .elements()
      .map((one) => one.textContent)
    expect(said[0]).toContain('远江技术中心')
    expect(said[0]).toContain(['名称', '简称'].join(m.words_and()))
    expect(said[0]).not.toContain(m.dictionary_changedSince())
    expect(said[1]).toContain(m.dictionary_changedSince())
    expect(said[2]).toContain(m.dictionaries_withdrawn())
    expect(said[2]).not.toContain(m.dictionary_changedSince())
    await expect.element(page.getByText(m.dictionaries_count({ count: 3 }))).toBeVisible()
  })

  it('are listed by the unit that keeps them, by what others offer, and by their words', async () => {
    const { asked } = await open(
      [listed(1), listed(2, { unit: OTHER_UNIT }), listed(3, { unit: OTHER_UNIT })],
      { offered: [listed(3).id] },
    )
    await expect.poll(names).toEqual(['名录 1', '名录 2', '名录 3'])
    await page.getByRole('button', { name: new RegExp(`^${OTHER_UNIT.name}`) }).click()
    await expect.poll(names).toEqual(['名录 2'])
    expect(addressNow()).toContain(`at=${OTHER_UNIT.id}`)
    await page.getByRole('button', { name: new RegExp(`^${m.library_offered()}`) }).click()
    await expect.poll(names).toEqual(['名录 3'])
    await page.getByRole('button', { name: new RegExp(`^${m.dictionaries_all()}`) }).click()
    await page.getByRole('searchbox').fill('录 2')
    await expect.poll(names).toEqual(['名录 2'])
    expect(asked.at(-1)).toEqual({ page: '1', limit: '50', search: '录 2' })
    // the address has it, and a page opened by it has it as well
    expect(decodeURIComponent(addressNow())).toContain('search=录')
  })

  it('open with a press', async () => {
    await open([listed(1)])
    await lines().first().click()
    await expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()
  })
})

describe('the dictionaries nobody has published', () => {
  const rows = () => page.getByTestId('pending-dictionary')

  it('are counted over the list, and wait on a page of their own', async () => {
    await open([listed(1)], {
      pending: [waits(1), waits(2, { repeated: 3 }), waits(3, { rows: 0 })],
    })
    const notice = page.getByTestId('pending-notice')
    await says(notice).toContain(m.dictionaries_waits({ count: 3 }))
    await notice.getByRole('button').click()
    await expect.poll(() => rows().elements().length).toBe(3)
    const said = rows()
      .elements()
      .map((one) => one.textContent)
    expect(said[0]).toContain(m.pending_rows({ count: 129 }))
    expect(said[0]).toContain(m.act_lookPublish())
    // what is in it twice comes before that somebody has to publish it
    expect(said[1]).toContain(m.pending_repeated({ count: 3 }))
    expect(said[1]).not.toContain(m.act_lookPublish())
    expect(said[2]).toContain(m.pending_blank())
    await rows().first().getByRole('button', { name: m.act_lookPublish() }).click()
    await expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()
  })

  it('are files as well, for as long as they are being read', async () => {
    const asked: [string, unknown][] = []
    const told =
      (what: string) =>
      ({ params }: { params: { importId: string } }) => {
        asked.push([what, params.importId])
        return Effect.succeed(undefined)
      }
    const reads = (state: 'waiting' | 'reading' | 'unreadable', reason: string | null = null) => ({
      rows: 0,
      reading: { state, reason, pagesRead: 1, pagesTotal: 5 },
    })
    await open([listed(1)], {
      search: '?at=pending',
      pending: [
        waits(1, { name: '名录甲.pdf', ...reads('reading') }),
        waits(2, { name: '名录乙.pdf', ...reads('unreadable', 'gave-up') }),
        waits(3, { name: '名录丙.pdf', ...reads('unreadable', 'no-table') }),
      ],
      more: {
        readDictionaryImportAgain: told('again'),
        dropDictionaryImport: told('drop'),
      },
    })
    await expect.poll(() => rows().elements().length).toBe(3)
    // it goes on by itself: there is nothing to press
    await says(rows().first()).toContain(m.pending_reading({ done: 2, of: 5 }))
    expect(rows().first().getByRole('button').elements()).toHaveLength(0)
    await rows().nth(1).getByRole('button', { name: m.act_readAgain() }).click()
    await expect.poll(() => asked).toEqual([['again', idOf('d100', 2)]])
    // reading it once more finds no table either
    await says(rows().nth(2)).toContain(m.bring_noTable())
    expect(rows().nth(2).getByRole('button', { name: m.act_readAgain() }).elements()).toHaveLength(
      0,
    )
    await rows().nth(2).getByRole('button', { name: m.act_drop() }).click()
    await expect.poll(() => asked.at(-1)).toEqual(['drop', idOf('d100', 3)])
  })

  it('are none, and that is well', async () => {
    await open([listed(1)], { search: '?at=pending' })
    await expect.element(page.getByText(m.dictionaries_pendingNone())).toBeVisible()
  })
})

describe('a dictionary that is begun', () => {
  it('is called something, and opens at once', async () => {
    const { made } = await open([listed(1)])
    await page.getByTestId('dictionary-new').click()
    const make = page.getByTestId('dictionary-make')
    await expect.element(make).toBeDisabled()
    await page.getByRole('dialog').getByRole('textbox').first().fill(' 合作机构名录 ')
    await make.click()
    await expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()
    expect(made).toEqual([
      {
        orgNodeId: UNIT.id,
        name: '合作机构名录',
        columns: [1, 2, 3].map((number) => m.fields_new({ number })),
      },
    ])
  })

  it('is offered where there is none yet, and a file before that', async () => {
    await open([])
    const keys = page.getByTestId('dictionaries-empty').getByRole('button')
    await expect
      .poll(() => keys.elements().map((one) => one.textContent))
      .toEqual([m.dictionaries_import(), m.dictionaries_new()])
    await keys.nth(1).click()
    await expect.element(page.getByTestId('dictionary-make')).toBeVisible()
  })

  it('is not offered to somebody who keeps nothing anywhere', async () => {
    await open([listed(1)], { units: [], offered: [listed(1).id] })
    await expect.poll(() => lines().elements().length).toBe(1)
    expect(page.getByTestId('dictionary-new').elements()).toHaveLength(0)
    expect(page.getByTestId('dictionaries-import').elements()).toHaveLength(0)
  })
})

describe('files that are to be dictionaries', () => {
  let unregister = () => {}
  beforeEach(() => {
    unregister = registerUploadDriver({ driver: 'browser-suite', upload: () => Promise.resolve() })
  })
  afterEach(() => unregister())

  const table = (name: string, columns: readonly string[], pages: readonly [number, number]) => ({
    name,
    pages,
    rows: 16,
    columns: [...columns],
    chosen: true,
  })
  const bring = async (...names: readonly string[]) => {
    await page.getByTestId('dictionaries-import').click()
    const dialog = page.getByRole('dialog', { name: m.import_dictionary() })
    await expect.element(dialog).toBeVisible()
    const input = dialog.element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(
      input,
      names.map((name) => new File(['x'], name)),
    )
    return dialog
  }
  const make = () => page.getByTestId('dictionary-import-make')

  it('are one where their tables have the same columns, and open at once', async () => {
    const { made } = await open([listed(1)], {
      more: fileServer({
        together: true,
        tables: [
          table('A 类目录', ['名称', '等级'], [3, 3]),
          table('B 类目录', ['名称', '等级'], [4, 9]),
        ],
      }),
    })
    const dialog = await bring('认定结果.pdf')
    await expect.element(dialog.getByText('B 类目录')).toBeVisible()
    await expect.element(dialog.getByText(m.import_pages({ from: 4, to: 9 }))).toBeVisible()
    await expect.element(dialog.getByRole('checkbox', { name: m.import_together() })).toBeChecked()
    await make().click()
    await expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()
    expect(made).toEqual([
      {
        orgNodeId: UNIT.id,
        together: true,
        files: [{ importId: '01920000-0000-7000-f000-000000000001', tables: [0, 1] }],
      },
    ])
  })

  it('are read first where they are pictures, and wait meanwhile', async () => {
    const { made } = await open([listed(1)], {
      more: {
        ...fileServer({ fileName: '名录.pdf', scanned: true, unread: 3, tables: [] }),
        createDictionariesFromFiles: ({ payload }: { payload: unknown }) => {
          made.push(payload)
          return Effect.succeed({ dictionaryIds: [], reading: 1 })
        },
      },
    })
    const dialog = await bring('名录.pdf')
    await expect.element(dialog.getByText(m.bring_scanned())).toBeVisible()
    await make().click()
    await expect.poll(() => made).toMatchObject([{ files: [{ tables: [] }] }])
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.poll(addressNow).toContain('at=pending')
  })

  it('are as many as there are tables where somebody says so, or leaves one out', async () => {
    const { made } = await open([listed(1)], {
      more: fileServer({
        together: true,
        tables: [
          table('A 类目录', ['名称', '等级'], [3, 3]),
          table('B 类目录', ['名称', '等级'], [4, 9]),
          table('联系人', ['姓名', '电话'], [10, 10]),
        ],
      }),
    })
    const dialog = await bring('认定结果.pdf')
    await dialog.getByRole('checkbox').nth(2).click()
    await dialog.getByRole('checkbox', { name: m.import_together() }).click()
    await make().click()
    await expect.element(page.getByText(m.import_made({ count: 2 }))).toBeVisible()
    expect(made).toMatchObject([{ together: false, files: [{ tables: [0, 1] }] }])
    // the list is still there, with the two on it
    expect(page.getByTestId('one-of-them').elements()).toHaveLength(0)
  })
})

describe('the dictionaries in the hand', () => {
  it('are lines that lead to each of them', async () => {
    await page.viewport(393, 852)
    await open([listed(1), listed(2, { revising: true })], { pending: [waits(1)] })
    await expect.poll(() => lines().elements().length).toBe(2)
    expect(lines().first().element().textContent).toContain(m.rows_many({ count: 12 }))
    expect(lines().nth(1).element().textContent).toContain(m.dictionary_changedSince())
    await expect.element(page.getByTestId('pending-notice')).toBeVisible()
    await lines().nth(1).getByRole('link').click()
    await expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()
  })

  it('are begun behind one key, from a file or with nothing in them', async () => {
    await page.viewport(393, 852)
    await open([listed(1)])
    await page.getByTestId('dictionaries-add').click()
    await expect
      .element(page.getByRole('menuitem', { name: m.dictionaries_import() }))
      .toBeVisible()
    await page.getByRole('menuitem', { name: m.dictionaries_new() }).click()
    await expect.element(page.getByTestId('dictionary-make')).toBeVisible()
  })
})
