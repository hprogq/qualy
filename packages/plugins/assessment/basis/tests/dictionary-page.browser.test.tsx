import { Effect, Stream } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import {
  COLUMNS,
  COPY,
  type DictionaryServer,
  dictionaryServer,
  fileServer,
  OTHER_UNIT,
  row,
} from './support/dictionary.tsx'
import {
  cell,
  choose,
  chosen,
  grid,
  kept,
  keys,
  lines,
  openDictionary as open,
  publish,
  rail,
  said,
  save,
} from './support/dictionary-page.tsx'
import { addressNow, apiError } from './support/screen.tsx'
import * as m from '#messages'

// One dictionary as whoever keeps it works on it: what is changed stays on
// the page until it is saved, and goes out under a name of its own.

afterEach(() => page.viewport(1280, 800))

const waysOf = (server: DictionaryServer) => server.sent.map(({ to }) => to)
/** something says these words among others */
const says = (locator: ReturnType<typeof page.getByRole>, words: string) =>
  expect.poll(() => locator.element().textContent).toContain(words)
const texts = (testId: string) =>
  page
    .getByTestId(testId)
    .elements()
    .map((one) => one.textContent)

describe('a list that is changed', () => {
  it('is saved when somebody says so, with what is otherwise and nothing else', async () => {
    const server = kept()
    await open(server)
    await choose(1, 'aka')
    await keys('远技{Enter}')
    await expect.element(save()).toBeEnabled()
    await says(page.getByTestId('dictionary-state'), m.dictionary_changedSince())
    expect(server.sent).toEqual([])
    await save().click()
    await expect.element(save()).toBeDisabled()
    expect(server.sent).toMatchObject([
      {
        to: 'putDictionarySheet',
        payload: {
          revision: 1,
          rows: [
            { cells: { name: '远江技术学校', aka: '远技', since: '约两千', until: '2027.12.31' } },
          ],
          removed: [],
          imports: [],
        },
      },
    ])
    // the next saving goes by what the first came back with, and ⌘S is as good as the key
    await choose(2, 'aka')
    await keys('哈职{Enter}')
    await expect.element(save()).toBeEnabled()
    await keys('{ControlOrMeta>}s{/ControlOrMeta}')
    await expect.poll(() => server.sent.length).toBe(2)
    expect(server.sent[1]).toMatchObject({ payload: { revision: 2 } })
    // what was put back is no change any more
    await expect.element(save()).toBeDisabled()
    await keys('{ControlOrMeta>}z{/ControlOrMeta}')
    await expect.element(save()).toBeEnabled()
    await keys('{ControlOrMeta>}y{/ControlOrMeta}')
    await expect.element(save()).toBeDisabled()
  })

  it('may be gone on with as a copy, or read anew, where somebody else was faster', async () => {
    const server = kept()
    server.instead.set('putDictionarySheet', Effect.fail(apiError('ASSESSMENT_DICTIONARY_CHANGED')))
    await open(server)
    await choose(0, 'aka')
    await keys('改名{Enter}')
    await save().click()
    const dialog = page.getByRole('alertdialog')
    await says(dialog, m.sheet_lateTitle())
    await dialog.getByRole('button', { name: m.copy_title() }).click()
    const copy = page.getByRole('dialog', { name: m.copy_title() })
    await expect
      .element(copy.getByRole('textbox'))
      .toHaveValue(m.copy_nameOf({ name: '合作机构名录' }))
    await page.getByTestId('dictionary-copy').click()
    await expect.poll(addressNow).toContain(COPY)
    // what was not saved went into the copy
    expect(server.sent.slice(-2)).toMatchObject([
      { to: 'copyDictionary', payload: { name: m.copy_nameOf({ name: '合作机构名录' }) } },
      { to: 'putDictionarySheet', payload: { rows: [{ cells: { aka: '改名' } }] } },
    ])
  })

  it('is read anew where that is asked for, without what was changed', async () => {
    const server = kept()
    server.instead.set('putDictionarySheet', Effect.fail(apiError('ASSESSMENT_DICTIONARY_CHANGED')))
    await open(server)
    await choose(0, 'aka')
    await keys('改名{Enter}')
    await save().click()
    await page.getByRole('button', { name: m.sheet_reload() }).click()
    await expect.poll(() => cell(0, 'aka')?.textContent).toBe('示培')
    await expect.element(save()).toBeDisabled()
  })

  it('asks before it is left with something unsaved', async () => {
    const server = kept()
    await open(server)
    await choose(0, 'aka')
    await keys('改名{Enter}')
    await page.getByRole('link', { name: m.dictionaries_title() }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog).toBeVisible()
    await dialog.getByRole('button').last().click()
    await expect.poll(() => server.sent.length).toBe(1)
    await expect.element(page.getByTestId('dictionaries-page')).toBeInTheDocument()
  })

  it('is read anew by whoever comes back to it, and not as it was before it was saved', async () => {
    const server = kept()
    await open(server)
    await choose(0, 'aka')
    await keys('示中{Enter}')
    await save().click()
    await expect.element(save()).toBeDisabled()
    await page.getByRole('link', { name: m.dictionaries_title() }).click()
    await page.getByRole('link', { name: 'back to it' }).click()
    await expect.poll(() => cell(0, 'aka')?.textContent).toBe('示中')
    await choose(1, 'aka')
    await keys('远技{Enter}')
    await save().click()
    await expect.poll(() => server.sent.length).toBe(2)
    expect(server.sent[1]).toMatchObject({ payload: { revision: 2 } })
  })

  it('goes in several parts where there is much of it', async () => {
    const server = dictionaryServer({
      published: [
        {
          columns: COLUMNS,
          rows: Array.from({ length: 1_200 }, (_, at) => row(`机构 ${String(at + 1)}`)),
          label: '首次发布',
        },
      ],
    })
    await open(server)
    await expect.element(lines().first()).toBeVisible()
    await userEvent.click(page.getByText('简称').element())
    await expect.poll(() => chosen()[0]).toBeGreaterThan(10)
    await page.getByTestId('chosen-fill').click()
    await page.getByRole('textbox', { name: m.rows_fillCells({ count: 1_200 }) }).fill('同')
    await page.getByTestId('fill').click()
    await page.getByRole('button', { name: m.rows_unchoose() }).click()
    await save().click()
    await expect.element(save()).toBeDisabled()
    expect(
      server.sent.map(({ payload }) => (payload as { rows: readonly unknown[] }).rows.length),
    ).toEqual([1_000, 200])
    expect(server.rows().every(({ aka }) => aka === '同')).toBe(true)
  })
})

describe('what is looked at by itself', () => {
  const TWICE = [
    row('示例培训中心', { aka: '示培', grade: '甲级' }),
    row('远江技术学校', { grade: '乙级' }),
    row('示例 培训中心', { aka: '示培', grade: '乙级' }),
  ]
  const filter = async (name: string) => {
    await page.getByTestId('dictionary-filter').click()
    await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click()
  }
  const numbers = () =>
    lines()
      .elements()
      .map((one) => one.querySelector('[data-number]')?.textContent)

  it('is what is empty, and stays in sight as it is filled', async () => {
    await open(dictionaryServer({ published: [{ columns: COLUMNS, rows: TWICE }] }))
    await filter(m.rows_blank())
    await expect.poll(numbers).toEqual(['2'])
    await choose(0, 'aka')
    await keys('远技{Enter}')
    await expect.poll(() => cell(0, 'aka').textContent).toBe('远技')
    expect(numbers()).toEqual(['2'])
    await page.getByTestId('dictionary-filtered').click()
    await expect.poll(numbers).toEqual(['1', '2', '3'])
  })

  it('is what stands there twice, each with the others of it, and is taken away from there', async () => {
    await open(dictionaryServer({ published: [{ columns: COLUMNS, rows: TWICE }] }))
    await filter(m.rows_repeated())
    await expect.poll(numbers).toEqual(['1', '3'])
    expect(texts('dictionary-group')).toEqual([`示例培训中心${m.rows_many({ count: 2 })}`])
    await lines().nth(1).getByRole('button', { name: m.rows_remove() }).click()
    // there is nothing left of them, which is said in place of the list
    await page.getByRole('button', { name: m.rows_seeAll() }).click()
    await expect.poll(numbers).toEqual(['1', '2'])
  })

  it('is what was changed since it was published, beside what it said then', async () => {
    await open(kept())
    await choose(1, 'grade')
    await keys('甲级{Enter}')
    await page.getByTestId('dictionary-row-add').click()
    await keys('海湾学院{Enter}')
    await filter(m.rows_unpublished())
    await expect.poll(numbers).toEqual(['2', '4'])
    expect(cell(0, 'grade').querySelector('del')?.textContent).toBe('乙级')
    expect(lines().nth(1).element().dataset['change']).toBe('added')
  })

  it('is looked for by its words, with the numbers it has', async () => {
    await open(kept())
    await page.getByRole('searchbox').fill('skills')
    await expect.poll(numbers).toEqual(['3'])
    await page.getByRole('searchbox').fill('2027-12')
    await expect.poll(numbers).toEqual(['2'])
    await page.getByRole('searchbox').fill('没有这一家')
    await page.getByRole('button', { name: m.rows_seeAll() }).click()
    await expect.poll(numbers).toEqual(['1', '2', '3'])
  })

  it('stands in the order of a column, and goes back to its own', async () => {
    await open(kept())
    const sort = async (way: string) => {
      await page.getByRole('button', { name: m.fields_menuOf({ name: '级别' }) }).click()
      await page.getByRole('switch', { name: way }).click()
    }
    await sort(m.rows_sortDown())
    await expect.poll(numbers).toEqual(['2', '1', '3'])
    await sort(m.rows_sortDown())
    await expect.poll(numbers).toEqual(['1', '2', '3'])
    // the order it is looked at in is no change of it
    await expect.element(save()).toBeDisabled()
  })
})

describe('the fields of a list', () => {
  const fields = () => page.getByTestId('field')
  const names = () =>
    fields()
      .elements()
      .map((one) => one.querySelector<HTMLInputElement>('input[maxlength="63"]')?.value)

  it('are named, of a kind, and part of what tells the rows apart', async () => {
    const server = kept()
    await open(server)
    await rail(m.fields_title()).click()
    await expect.poll(() => fields().elements().length).toBe(COLUMNS.length)
    await fields().nth(1).getByRole('textbox').fill('别名')
    await keys('{Enter}')
    // the only one that tells them apart cannot be let go of
    await expect
      .element(fields().first().getByRole('button', { name: m.fields_unsetKey() }))
      .toBeDisabled()
    await fields().nth(2).getByRole('button', { name: m.fields_setKey() }).click()
    await expect
      .element(fields().first().getByRole('button', { name: m.fields_unsetKey() }))
      .toBeEnabled()
    await fields().nth(2).getByRole('textbox', { name: m.fields_addOption() }).fill('丙级')
    await keys('{Enter}')
    await save().click()
    await expect
      .poll(() => server.columns().map(({ name, prime }) => `${name} ${String(prime)}`))
      .toEqual([
        '机构名称 true',
        '别名 false',
        '级别 true',
        '收录年份 false',
        '有效期至 false',
        '停办 false',
      ])
    expect(server.columns()[2]!.options).toEqual(['甲级', '乙级', '丙级'])
  })

  it('are changed several at once, moved, added and taken away', async () => {
    await open(kept())
    await rail(m.fields_title()).click()
    await expect.poll(() => fields().elements().length).toBe(COLUMNS.length)
    for (const name of ['简称', '收录年份']) {
      await page.getByRole('checkbox', { name: m.fields_pick({ name }) }).click()
    }
    await expect.element(page.getByText(m.fields_picked({ count: 2 }))).toBeVisible()
    await page.getByTestId('fields-kind').click()
    await page.getByRole('menuitem', { name: m.columns_choice() }).click()
    await expect
      .poll(() =>
        fields()
          .nth(1)
          .getByTestId('option')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['示培', 'HS'])
    await page.getByTestId('fields-remove').click()
    await expect.poll(names).toEqual(['机构名称', '级别', '有效期至', '停办'])
    await page.getByRole('button', { name: m.sheet_undo() }).click()
    await expect.poll(names).toContain('简称')
    page
      .getByRole('button', { name: m.columns_move({ name: '停办' }) })
      .element()
      .focus()
    await keys('{ArrowUp}')
    await expect.poll(() => names().slice(-2)).toEqual(['停办', '有效期至'])
    await page.getByTestId('field-add').click()
    await expect
      .poll(() => (document.activeElement as HTMLInputElement).value)
      .toBe(m.fields_new({ number: 7 }))
    await keys('备注{Enter}')
    await expect.poll(() => names().at(-1)).toBe('备注')
  })

  it('lead to the rows that have nothing in one of them', async () => {
    await open(kept())
    await rail(m.fields_title()).click()
    await fields()
      .nth(4)
      .getByRole('button', { name: m.rows_many({ count: 2 }) })
      .click()
    await expect.poll(() => lines().elements().length).toBe(2)
    await says(
      page.getByTestId('dictionary-filtered'),
      m.rows_blankOf({ name: '有效期至', count: 2 }),
    )
  })
})

describe('a dictionary that is published', () => {
  it('is called something, is saved with that, and stands as it is from then on', async () => {
    const server = kept()
    await open(server)
    await expect.element(publish()).toBeDisabled()
    await choose(1, 'grade')
    await keys('甲级{Enter}')
    await publish().click()
    const dialog = page.getByRole('dialog', { name: m.dictionary_publishNew() })
    await says(dialog, m.publish_changed({ count: 1 }))
    await expect.element(page.getByTestId('dictionary-publish')).toBeDisabled()
    await dialog.getByRole('textbox').fill('2026年1月补充认定')
    await page.getByTestId('dictionary-publish').click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(waysOf(server)).toEqual(['putDictionarySheet', 'publishDictionary'])
    expect(server.sent[1]!.payload).toMatchObject({ label: '2026年1月补充认定', revision: 2 })
    expect(server.editions()).toEqual(['首次发布', '2026年1月补充认定'])
    await expect.element(publish()).toBeDisabled()
    // nothing of it is a change any more, and it is written on from there
    await choose(0, 'grade')
    await keys('乙级{Enter}')
    await save().click()
    await expect.poll(() => server.sent.length).toBe(3)
    expect(server.sent[2]!.payload).toMatchObject({ rows: [{ cells: { grade: '乙级' } }] })
  })

  it('keeps the editions before it by their names, to be read and not written in', async () => {
    await open(
      dictionaryServer({
        published: [
          { columns: COLUMNS, rows: [row('甲中心')], label: '2025年目录' },
          { columns: COLUMNS, rows: [row('甲中心'), row('乙中心')], label: '2026年目录' },
        ],
      }),
    )
    await rail(m.view_versions()).click()
    await expect
      .element(page.getByRole('heading', { name: m.version_againstNamed({ name: '2025年目录' }) }))
      .toBeVisible()
    await page.getByRole('button', { name: /^2025年目录/u }).click()
    await page.getByRole('button', { name: m.dictionary_openRows() }).click()
    await expect.poll(() => lines().elements().length).toBe(1)
    expect(addressNow()).toContain('edition=1')
    expect(page.getByTestId('dictionary-row-add').elements()).toHaveLength(0)
    await userEvent.dblClick(cell(0, 'name'))
    await keys('改')
    expect(cell(0, 'name').textContent).toBe('甲中心')
    await page.getByRole('button', { name: m.dictionary_seeNow() }).click()
    await expect.poll(() => lines().elements().length).toBe(2)
  })

  it('is let go of with everything changed in it, or taken out of use', async () => {
    const server = kept({ draft: { rows: [row('只在草稿里')] } })
    await open(server)
    await expect.poll(() => said(0)).toBe('只在草稿里')
    await page.getByTestId('dictionary-more').click()
    await page.getByRole('menuitem', { name: m.dictionary_discardKey() }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: m.dictionary_discardKey() })
      .click()
    await expect.poll(() => lines().elements().length).toBe(3)
    await page.getByTestId('dictionary-more').click()
    await page.getByRole('menuitem', { name: m.dictionary_withdrawKey() }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: m.dictionary_withdrawKey() })
      .click()
    await says(page.getByTestId('dictionary-state'), m.dictionaries_withdrawn())
    expect(waysOf(server)).toEqual(['discardDictionaryDraft', 'withdrawDictionary'])
  })
})

describe('the units a dictionary is offered to', () => {
  it('are changed as a whole, on top of what stood there', async () => {
    const saved: unknown[] = []
    await open(kept(), {
      more: {
        getDictionarySharing: () => Effect.succeed({ units: [OTHER_UNIT], token: 'first' }),
        putDictionarySharing: ({ payload }: { payload: unknown }) => {
          saved.push(payload)
          return Effect.succeed({ units: [], token: 'second' })
        },
      },
    })
    await rail(m.view_sharing()).click()
    const dialog = page.getByRole('dialog')
    const button = dialog.getByRole('button', { name: m.common_save() })
    await expect.element(button).toBeDisabled()
    await dialog.getByRole('group').getByRole('button').first().click()
    await button.click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(saved).toEqual([{ token: 'first', unitIds: [] }])
  })
})

describe('whoever a dictionary only comes to', () => {
  it('reads it, and may take a copy, but changes nothing', async () => {
    await open(kept({ dictionary: { keeps: false } }))
    await expect.poll(() => lines().elements().length).toBe(3)
    await userEvent.dblClick(cell(0, 'aka'))
    await keys('改{Enter}')
    expect(cell(0, 'aka').textContent).toBe('示培')
    for (const id of [
      'dictionary-row-add',
      'dictionary-import',
      'dictionary-publish-open',
      'dictionary-save',
    ]) {
      expect(page.getByTestId(id).elements(), id).toHaveLength(0)
    }
    expect(rail(m.view_sharing()).elements()).toHaveLength(0)
    await expect.element(page.getByTestId('dictionary-copy-open')).toBeEnabled()
    await rail(m.fields_title()).click()
    await expect.poll(() => page.getByTestId('field').elements().length).toBe(COLUMNS.length)
    expect(page.getByTestId('field').first().getByRole('textbox').elements()).toHaveLength(0)
  })
})

describe('a file that is brought into it', () => {
  let unregister = () => {}
  beforeEach(() => {
    unregister = registerUploadDriver({ driver: 'browser-suite', upload: () => Promise.resolve() })
  })
  afterEach(() => unregister())

  const hand = async (name = '机构清单.xlsx') => {
    await page.getByTestId('dictionary-import').click()
    const dialog = page.getByRole('dialog', { name: m.bring_title() })
    await expect.element(dialog).toBeVisible()
    const input = dialog.element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['x'], name))
    return dialog
  }
  const list = {
    columns: [
      { name: '名称', kind: 'text' },
      { name: '级别', kind: 'text' },
      { name: '电话', kind: 'text' },
    ],
    rows: [
      ['示例培训中心', '乙级', '000'],
      ['《远江技术学校》', '乙级', ''],
      ['海湾学院', '丙级', '111'],
    ],
  } as const
  const intoOf = (dialog: ReturnType<typeof page.getByRole>) =>
    dialog
      .getByTestId('bring-column')
      .elements()
      .map((one) => one.querySelector('[role="combobox"]')?.textContent)

  it('finds its columns, and leaves to be decided what it says otherwise', async () => {
    const server = kept()
    await open(server, { more: fileServer({}, list) })
    const dialog = await hand()
    await expect.poll(() => intoOf(dialog)).toEqual(['机构名称', '级别', m.bring_leave()])
    await dialog.getByTestId('bring-column').nth(2).getByRole('combobox').click()
    await page.getByRole('option', { name: m.bring_newField() }).click()
    await page.getByTestId('dictionary-append').click()
    await expect.poll(() => lines().elements().length).toBe(4)
    await says(page.getByTestId('dictionary-offered'), m.rows_differing({ count: 1 }))
    expect(said(3)).toBe('海湾学院丙级111')
    const clash = cell(0, 'grade')
    expect(clash.dataset['clash']).toBe('true')
    // it can be saved as it is, and not published
    await expect.element(publish()).toBeDisabled()
    await save().click()
    await expect.poll(() => server.sent.length).toBe(1)
    expect(server.sent[0]!.payload).toMatchObject({
      columns: [{}, {}, { options: ['甲级', '乙级', '丙级'] }, {}, {}, {}, { name: '电话' }],
      imports: ['01920000-0000-7000-f000-000000000001'],
    })
    await userEvent.click(cell(0, 'grade'))
    await page.getByTestId('offer-file').click()
    await expect.poll(() => cell(0, 'grade').textContent).toBe('乙级')
    await expect.element(publish()).toBeEnabled()
    expect(page.getByTestId('dictionary-offered').elements()).toHaveLength(0)
  })

  it('is taken or let go of all at once', async () => {
    await open(kept(), { more: fileServer({}, list) })
    await hand()
    await page.getByTestId('dictionary-append').click()
    await page.getByRole('button', { name: m.rows_offerAfter() }).click()
    await expect.poll(chosen).toEqual([1, '0 grade'])
    await page.getByRole('button', { name: m.rows_keepAll() }).click()
    await expect.poll(() => cell(0, 'grade').textContent).toBe('甲级')
    await page.getByRole('button', { name: m.sheet_undo() }).click()
    await page.getByRole('button', { name: m.rows_takeAll() }).click()
    await expect.poll(() => cell(0, 'grade').textContent).toBe('乙级')
  })

  it('says what is the matter with one nothing can be taken from, and takes another', async () => {
    let turn = 0
    const file = fileServer({}, list)
    await open(kept(), {
      more: {
        ...file,
        openDictionaryImport: () =>
          (turn += 1) === 1
            ? Effect.fail({
                ...apiError('ASSESSMENT_DICTIONARY_IMPORT_REFUSED'),
                reason: 'no-table',
              })
            : file.openDictionaryImport(),
      },
    })
    const dialog = await hand('通知.docx')
    await says(dialog.getByRole('alert'), m.bring_noTable())
    await expect.element(page.getByTestId('dictionary-append')).toBeDisabled()
    await dialog.getByRole('button', { name: m.import_dropFile({ name: '通知.docx' }) }).click()
    const input = dialog.element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['x'], '机构清单.xlsx'))
    await expect.element(page.getByTestId('dictionary-append')).toBeEnabled()
  })
})

describe('the files a dictionary was made of', () => {
  const FILE = '01920000-0000-7000-f000-0000000000a1'
  const files = (more: object = {}) => [
    { name: '机构名录.pdf', file: { id: FILE, size: 356_550, paged: true, read: true, ...more } },
  ]
  /** what stands on its pages */
  const source = {
    getDictionarySource: () =>
      Effect.succeed({
        fileName: '机构名录.pdf',
        pages: [1, 2].map((number) => ({
          number,
          width: 210,
          height: 297,
          pictureId: null,
          lines:
            number === 1
              ? [{ text: '名录', place: [400, 60, 600, 90] }]
              : [
                  {
                    text: '1 远江技术学校 乙级',
                    place: [100, 100, 900, 120],
                    cells: ['1', '远江技术学校', '乙级'],
                  },
                ],
        })),
      }),
  }
  const more = () => page.getByTestId('dictionary-more')
  const item = (name: string) => page.getByRole('menuitem', { name: new RegExp(`^${name}`) })
  const papers = () => page.getByRole('button', { name: m.paper_shut() })

  it('stand beside the rows, with the row that is looked at marked on its page', async () => {
    await open(kept({ files: files() }), { more: source })
    await expect.element(lines().first()).toBeVisible()
    // a list that is in force is not held against its file unless somebody asks for it
    expect(papers().elements()).toHaveLength(0)
    await more().click()
    await item(m.text_beside()).click()
    await expect.element(papers()).toBeVisible()
    await choose(1, 'name')
    const marked = () =>
      [...document.querySelectorAll('[data-page-no]')]
        .filter((one) => one.querySelector('[data-mark]') !== null)
        .map((one) => one.getAttribute('data-page-no'))
    await expect.poll(marked).toEqual(['2'])
    await papers().click()
    await expect.poll(() => papers().elements().length).toBe(0)
  })

  it('are open from the first where models read them and did not agree', async () => {
    const readTwice = { ...row('海湾信息中心', { grade: '甲级' }), offered: { grade: '乙级' } }
    const server = dictionaryServer({ draft: { rows: [readTwice] }, files: files() })
    await open(server, { more: source })
    await expect.element(papers()).toBeVisible()
    await says(page.getByTestId('dictionary-offered'), m.rows_unsure({ count: 1 }))
    // nothing goes out before somebody has said which of the two it is
    await expect.element(publish()).toBeDisabled()
  })

  it('are not offered where there are none, or they have no pages', async () => {
    await open(kept({ files: files({ paged: false }) }))
    await expect.element(lines().first()).toBeVisible()
    await more().click()
    await expect.element(item(m.act_download())).toBeVisible()
    expect(item(m.text_beside()).elements()).toHaveLength(0)
  })

  it('may be had as a workbook, once what is written is kept', async () => {
    const asked: unknown[] = []
    await open(kept(), {
      more: {
        exportDictionary: ({ query }: { query: unknown }) => {
          asked.push(query)
          return Effect.succeed(Stream.make(new Uint8Array([1, 2, 3])))
        },
      },
    })
    await choose(0, 'aka')
    await keys('甲{Enter}')
    await more().click()
    await expect.element(item(m.act_export())).toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await save().click()
    await expect.element(save()).toBeDisabled()
    await more().click()
    await item(m.act_export()).click()
    await expect.poll(() => asked).toEqual([{}])
  })
})

describe('a dictionary in the hand', () => {
  it('opens a row from below, to be read, and written and saved field by field', async () => {
    await page.viewport(393, 852)
    const server = kept()
    await open(server)
    await page.getByRole('button', { name: /示例培训中心/u }).click()
    const sheet = page.getByRole('dialog')
    await says(sheet, '示培')
    await page.getByTestId('row-write').click()
    await sheet.getByRole('textbox', { name: '简称' }).fill('示中')
    await page.getByTestId('row-save').click()
    await expect.poll(() => server.rows()[0]!['aka']).toBe('示中')
    expect(waysOf(server)).toEqual(['putDictionarySheet'])
  })

  it('takes a new row, once it has a name', async () => {
    await page.viewport(393, 852)
    const server = kept()
    await open(server)
    await expect.element(page.getByRole('button', { name: /示例培训中心/u })).toBeVisible()
    await page.getByRole('button', { name: m.rows_add() }).click()
    await expect.element(page.getByTestId('row-save')).toBeDisabled()
    await page.getByRole('dialog').getByRole('textbox', { name: '机构名称' }).fill('海湾学院')
    await page.getByTestId('row-save').click()
    await expect.poll(() => server.rows().at(-1)).toEqual({ name: '海湾学院' })
    expect(grid().elements()).toHaveLength(0)
  })
})
