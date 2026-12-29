import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import type { ListedDictionary } from '../src/client/api.ts'
import DictionariesPage from '../src/client/DictionariesPage.tsx'
import { DICTIONARY, fileServer, listed, OTHER_UNIT, UNIT } from './support/dictionary.tsx'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// The dictionaries that come to somebody, and how one is begun.

afterEach(() => page.viewport(1280, 800))

type Query = Partial<Record<'unit' | 'offered' | 'search' | 'page', string>>

const open = async (
  all: readonly ListedDictionary[],
  {
    search = '',
    units = [{ ...UNIT, parentId: null, depth: 0 }],
    more = {},
  }: { search?: string; units?: readonly object[]; more?: object } = {},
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
          const own = all.filter(({ offered }) => !offered)
          return Effect.succeed({
            all: all.length,
            units: [UNIT, OTHER_UNIT].flatMap((unit) => {
              const many = own.filter((one) => one.unit.id === unit.id).length
              return many === 0 ? [] : [{ ...unit, many }]
            }),
            offered: all.length - own.length,
          })
        },
        listDictionaries: ({ query }: { query: Query }) => {
          asked.push(query)
          const items = all.filter(
            ({ name, unit, offered }) =>
              (query.unit === undefined || (unit.id === query.unit && !offered)) &&
              (query.offered === undefined || offered) &&
              name.includes(query.search ?? ''),
          )
          return Effect.succeed({ items, total: items.length, page: 1, pageSize: 50 })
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

const lines = () => page.getByTestId('dictionary')
const names = () =>
  lines()
    .elements()
    .map((one) => /名录 \d/u.exec(one.textContent)?.[0])

describe('the dictionaries that come to somebody', () => {
  it('say what has to be done about them first', async () => {
    await open([
      listed(1),
      listed(2, { published: false, repeated: 3 }),
      listed(3, { repeated: 3, changes: 5 }),
      listed(4, { changes: 5 }),
      listed(5, { withdrawn: true, changes: 5 }),
      listed(6, { offered: true, unit: OTHER_UNIT }),
    ])
    await expect.poll(() => lines().elements().length).toBe(6)
    const says = lines()
      .elements()
      .map((one) => one.textContent)
    expect(says[1]).toContain(m.dictionaries_unpublished())
    // names that stand twice are looked up twice: that comes before what is not sent out yet
    expect(says[2]).toContain(m.dictionaries_repeated({ count: 3 }))
    expect(says[2]).not.toContain(m.dictionaries_changed({ count: 5 }))
    expect(says[3]).toContain(m.dictionaries_changed({ count: 5 }))
    expect(says[4]).toContain(m.dictionaries_withdrawn())
    expect(says[5]).toContain(m.charter_offered())
  })

  it('are listed by the unit that keeps them, by what others offer, and by their words', async () => {
    const { asked } = await open([
      listed(1),
      listed(2, { unit: OTHER_UNIT }),
      listed(3, { offered: true, unit: OTHER_UNIT }),
    ])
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
    await open([listed(1, { offered: true })], { units: [] })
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
    await open([listed(1), listed(2, { repeated: 2 })])
    await expect.poll(() => lines().elements().length).toBe(2)
    expect(lines().nth(1).element().textContent).toContain(m.dictionaries_repeated({ count: 2 }))
    await lines().nth(1).getByRole('link').click()
    await expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()
  })
})
