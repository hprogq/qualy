import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import type { BringPreview } from '../src/client/api.ts'
import DictionaryPage from '../src/client/DictionaryPage.tsx'
import {
  COLUMNS,
  DICTIONARY,
  dictionaryServer,
  type DictionaryServer,
  OTHER_UNIT,
  row,
} from './support/dictionary.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// One dictionary as whoever keeps it writes in it, and as it is read by those
// it only comes to.

afterEach(() => page.viewport(1280, 800))

const open = (server: DictionaryServer, { search = '', more = {} } = {}) =>
  renderScreen({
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
      assessmentBasis: { ...server.answers, ...more },
    }),
    route: `/library/dictionaries/${DICTIONARY}${search}`,
    routes: [
      {
        path: '/library/dictionaries/:dictionaryId',
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <DictionaryPage />
          </div>
        ),
      },
      { path: '/library/dictionaries', element: <div data-testid="dictionaries-page" /> },
    ],
  })

const ROWS = [
  row('示例培训中心', { aka: '示培', grade: '甲级', since: '2019', closed: 'false' }),
  row('远江技术学校', { grade: '乙级', since: '约两千', until: '2027-12-31' }),
  row('Harbour Skills', { aka: 'HS', closed: 'true' }),
]
const kept = (more: Partial<Parameters<typeof dictionaryServer>[0]> = {}) =>
  dictionaryServer({ published: [{ columns: COLUMNS, rows: ROWS }], ...more })

const lines = () => page.getByTestId('dictionary-row')
/** a cell by its line, from 0, and by the key of its column */
const cell = (at: number, column: string) =>
  lines().nth(at).element().querySelector<HTMLElement>(`td[data-cell="${column}"]`)!
const inHand = () => {
  const here = document.activeElement?.closest<HTMLElement>('td[data-cell]')
  const line = here?.closest('tr')
  return here === null || here === undefined
    ? null
    : [
        lines()
          .elements()
          .findIndex((one) => one === line),
        here.dataset['cell'],
      ]
}
const begin = async (at: number, column: string) => {
  await expect.element(lines().nth(at)).toBeVisible()
  await userEvent.click(cell(at, column))
  await expect.poll(inHand).toEqual([at, column])
}
const write = async (words: string) => {
  await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}')
  await userEvent.keyboard(words)
}
const publish = () => page.getByTestId('dictionary-publish-open')
const rail = (name: string) =>
  page.getByTestId('dictionary-rail').getByRole('button', { name: new RegExp(`^${name}`) })
const waysOf = (server: DictionaryServer) => server.sent.map(({ to }) => to)

describe('the rows of a dictionary', () => {
  it('stand as the kind of their columns reads them, and what does not fit is pointed out', async () => {
    await open(kept())
    await expect.poll(() => lines().elements().length).toBe(3)
    expect(cell(0, 'closed').textContent).toBe(m.rows_no())
    expect(cell(2, 'closed').textContent).toBe(m.rows_yes())
    expect(cell(1, 'until').textContent).toBe('2027-12-31')
    // it is kept as somebody wrote it, whatever the column is for
    expect(cell(1, 'since').textContent).toBe('约两千')
    expect([...document.querySelectorAll('td[data-odd]')]).toEqual([cell(1, 'since')])
    // there is nothing to publish
    expect(publish().elements()).toHaveLength(0)
  })

  it('are written in cell by cell, each on its way as the hand goes on', async () => {
    const server = kept()
    await open(server)
    await begin(0, 'aka')
    await write('示培、培训中心')
    await userEvent.keyboard('{Enter}')
    await expect.poll(inHand).toEqual([1, 'aka'])
    expect(cell(0, 'aka').textContent).toBe('示培、培训中心')
    // the same row again, before anybody has looked at the answer to the first
    await begin(0, 'since')
    await write('2020')
    await userEvent.keyboard('{Tab}')
    await expect.poll(inHand).toEqual([0, 'until'])
    // a cell somebody only passed through is not sent
    await userEvent.keyboard('{Tab}')
    await expect.element(publish()).toHaveTextContent(m.dictionary_publishChanges({ count: 1 }))
    expect(server.sent).toEqual([
      {
        to: 'changeDictionaryRow',
        payload: { revision: 1, cells: { aka: '示培、培训中心' } },
      },
      { to: 'changeDictionaryRow', payload: { revision: 2, cells: { since: '2020' } } },
    ])
  })

  it('says so where somebody else was faster, and shows what stands there now', async () => {
    const server = kept()
    await open(server)
    await begin(1, 'aka')
    server.elsewhere(1, { aka: '远技' })
    server.instead.set(
      'changeDictionaryRow',
      Effect.fail(apiError('ASSESSMENT_DICTIONARY_CHANGED')),
    )
    await write('技校')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByText(m.dictionary_refusedChanged())).toBeVisible()
    await expect.poll(() => cell(1, 'aka').textContent).toBe('远技')
  })

  it('are chosen from a list where there is one, which empties a cell as well', async () => {
    const server = kept()
    await open(server)
    await begin(0, 'aka')
    await userEvent.keyboard('{Tab}{Enter}')
    await page.getByRole('option', { name: '乙级' }).click()
    await expect.poll(() => server.rows()[0]!['grade']).toBe('乙级')
    await userEvent.keyboard('{Escape}')
    await begin(2, 'until')
    await userEvent.keyboard('{Tab}{Enter}')
    await page.getByRole('option', { name: m.rows_empty() }).click()
    await expect.poll(() => server.rows()[2]!['closed']).toBeUndefined()
  })
})

describe('new rows', () => {
  it('are written from end to end and go as one, and the next one is begun', async () => {
    const server = kept()
    await open(server)
    await expect.element(lines().first()).toBeVisible()
    await page.getByTestId('dictionary-row-add').click()
    await expect.poll(inHand).toEqual([3, 'name'])
    await userEvent.keyboard('海湾学院')
    await userEvent.keyboard('{Tab}')
    await userEvent.keyboard('海院')
    expect(server.sent).toEqual([])
    await userEvent.keyboard('{Enter}')
    await expect.poll(inHand).toEqual([4, 'name'])
    expect(server.sent).toEqual([
      { to: 'addDictionaryRows', payload: { rows: [{ name: '海湾学院', aka: '海院' }] } },
    ])
    // one with nothing in it is none
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => lines().elements().length).toBe(4)
    expect(server.sent).toHaveLength(1)
  })

  it('come from the clipboard, over the rows that are there and on under them', async () => {
    const server = kept()
    await open(server)
    await begin(2, 'name')
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', '海湾技能中心\t湾技\n临川职校\t临职\n\t\n北岭学院\t')
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }),
    )
    await expect
      .poll(() => server.rows().map(({ name }) => name))
      .toEqual(['示例培训中心', '远江技术学校', '海湾技能中心', '临川职校', '北岭学院'])
    // what is not in the clipboard is left as it was
    expect(server.rows()[2]).toEqual({ name: '海湾技能中心', aka: '湾技', closed: 'true' })
  })

  it('stand at the end, however many pages there are before it', async () => {
    const many = Array.from({ length: 120 }, (_, at) => row(`机构 ${String(at + 1)}`))
    const server = dictionaryServer({ published: [{ columns: COLUMNS, rows: many }] })
    await open(server)
    await expect.poll(() => lines().elements().length).toBe(50)
    await page.getByTestId('dictionary-row-add').click()
    await expect.poll(inHand).toEqual([20, 'name'])
    expect(addressNow()).toContain('page=3')
    await userEvent.keyboard('最后一家{Enter}')
    await expect.poll(() => server.rows().at(-1)).toEqual({ name: '最后一家' })
  })
})

describe('rows that are chosen', () => {
  it('have room for their numbers however many there are, and nothing moves from page to page', async () => {
    const [short, long] = [40, 10_020].map((many) =>
      Array.from({ length: many }, (_, at) => row(`示例机构 ${String(at + 1)}`)),
    )
    const measured = () => {
      const [number, name] = lines().first().element().querySelectorAll('td')
      const [cell, words] = [number!, number!.querySelector('span:not([role=img])')!].map((one) =>
        one.getBoundingClientRect(),
      )
      return {
        wide: cell!.width,
        around: Math.min(words!.left - cell!.left, cell!.right - words!.right),
        // the names stay right behind them as the other columns go by
        behind: Number.parseFloat(getComputedStyle(name!).insetInlineStart) - cell!.width,
      }
    }
    const few = await open(kept({ published: [{ columns: COLUMNS, rows: short! }] }))
    await expect.poll(() => lines().elements().length).toBe(40)
    expect(measured()).toMatchObject({ wide: 48, behind: 0 })
    await few.unmount()

    await open(kept({ published: [{ columns: COLUMNS, rows: long! }] }))
    await expect.element(lines().first()).toBeVisible()
    const first = measured()
    await page.getByRole('button', { name: '201', exact: true }).click()
    await expect.poll(() => lines().first().element().textContent).toContain('10,001')
    const last = measured()
    expect(last).toMatchObject({ wide: first.wide, behind: 0 })
    expect(last.around).toBeGreaterThanOrEqual(4)
  })

  it('are taken away together', async () => {
    const server = kept()
    await open(server)
    await expect.element(lines().first()).toBeVisible()
    for (const at of [0, 2]) {
      await userEvent.hover(lines().nth(at))
      await lines().nth(at).getByRole('checkbox').click()
    }
    await page.getByRole('button', { name: m.rows_remove(), exact: true }).click()
    await expect.poll(() => lines().elements().length).toBe(1)
    expect(server.sent).toEqual([
      { to: 'removeDictionaryRows', payload: { keys: [ROWS[0]!.key, ROWS[2]!.key] } },
    ])
    await expect.element(publish()).toHaveTextContent(m.dictionary_publishChanges({ count: 2 }))
  })
})

describe('the columns of a dictionary', () => {
  const columnLines = () => page.getByTestId('column-line')
  const save = () => page.getByTestId('columns-save')

  it('are changed as a whole, and only once every one of them can be', async () => {
    const server = kept()
    await open(server, { search: '?view=columns' })
    await expect.poll(() => columnLines().elements().length).toBe(COLUMNS.length)
    expect(save().elements()).toHaveLength(0)
    await page.getByTestId('column-add').click()
    await expect.poll(() => columnLines().elements().length).toBe(COLUMNS.length + 1)
    // its name is in hand, to be written over
    await userEvent.keyboard('等次')
    await page.getByLabelText(m.columns_kindOf({ name: '等次' })).click()
    await page.getByRole('option', { name: m.columns_choice() }).click()
    await expect.element(save()).toBeDisabled()
    await page.getByLabelText(m.columns_optionsOf({ name: '等次' })).fill('一等、二等')
    await page.getByRole('button', { name: m.columns_remove({ name: '停办' }) }).click()
    await expect.element(page.getByText(m.columns_gone({ count: 1 }))).toBeVisible()
    await save().click()
    await expect.element(save()).not.toBeInTheDocument()
    const [asked] = server.sent
    expect(asked).toMatchObject({ to: 'putDictionaryColumns', payload: { revision: 1 } })
    const { columns } = asked!.payload as { columns: readonly Record<string, unknown>[] }
    expect(columns.map(({ key, name }) => [key, name])).toEqual([
      ...COLUMNS.slice(0, -1).map(({ key, name }) => [key, name]),
      [undefined, '等次'],
    ])
    expect(columns.at(-1)).toEqual({
      name: '等次',
      kind: 'choice',
      role: null,
      options: ['一等', '二等'],
    })
  })

  it('have the names in one of them: another one that takes them over leaves the first without', async () => {
    const server = kept()
    await open(server, { search: '?view=columns' })
    const role = (name: string) => page.getByLabelText(m.columns_roleOf({ name }))
    await expect.element(role('机构名称')).toBeDisabled()
    await role('级别').click()
    await page.getByRole('option', { name: m.columns_name() }).click()
    await expect.element(role('级别')).toBeDisabled()
    await expect.element(role('机构名称')).toBeEnabled()
    await save().click()
    await expect
      .poll(() => server.columns().filter(({ role: one }) => one === 'name'))
      .toEqual([
        // what something is called is words
        { key: 'grade', name: '级别', kind: 'text', role: 'name' },
      ])
  })

  it('go up and down by the keys', async () => {
    const server = kept()
    await open(server, { search: '?view=columns' })
    const handle = page.getByRole('button', { name: m.columns_move({ name: '停办' }) })
    await expect.element(handle).toBeVisible()
    ;(handle.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowUp}')
    await save().click()
    await expect
      .poll(() => server.columns().map(({ key }) => key))
      .toEqual(['name', 'aka', 'grade', 'since', 'closed', 'until'])
  })
})

describe('names that stand on more than one row', () => {
  const twice = () =>
    dictionaryServer({
      published: [
        {
          columns: COLUMNS,
          rows: [
            row('示例培训中心', { aka: '示培', grade: '甲级' }),
            row('示例培训中心', { aka: '培训中心', grade: '乙级', since: '2020' }),
            row('远江技术学校', { grade: '乙级' }),
            row('远江技术学校', { aka: '远技' }),
            row('Harbour Skills', { aka: 'HS' }),
            row('Harbour Skills', { aka: 'HS' }),
          ],
        },
      ],
    })
  const names = () => page.getByTestId('repeated-name')

  it('are made one row, with what they contradict each other in asked about', async () => {
    const server = twice()
    await open(server, { search: '?view=repeated' })
    await expect.poll(() => names().elements().length).toBe(3)
    // these two only add to each other
    await names().nth(1).getByRole('button', { name: m.dictionary_mergeRows() }).click()
    await expect.poll(() => names().elements().length).toBe(2)
    expect(server.sent.at(-1)).toMatchObject({
      to: 'mergeDictionaryRows',
      payload: { cells: { name: '远江技术学校', aka: '远技', grade: '乙级' } },
    })
    await names().nth(0).getByRole('button', { name: m.dictionary_mergeRows() }).click()
    const asked = page.getByRole('radiogroup')
    await expect.poll(() => asked.elements().length).toBe(1)
    await asked.getByRole('radio', { name: '乙级' }).click()
    await page.getByTestId('rows-merge').click()
    await expect.poll(() => names().elements().length).toBe(1)
    expect(server.sent.at(-1)).toMatchObject({
      to: 'mergeDictionaryRows',
      // every other name of either stays
      payload: {
        cells: { name: '示例培训中心', aka: '示培、培训中心', grade: '乙级', since: '2020' },
      },
    })
  })

  it('lose their twins, or are called something else', async () => {
    const server = twice()
    await open(server, { search: '?view=repeated' })
    await expect.poll(() => names().elements().length).toBe(3)
    await names()
      .nth(2)
      .getByRole('button', { name: m.dictionary_dropTwins({ count: 1 }) })
      .click()
    await expect.poll(() => names().elements().length).toBe(2)
    expect(server.rows().filter(({ name }) => name === 'Harbour Skills')).toHaveLength(1)
    await names().nth(0).getByRole('button', { name: m.dictionary_renameRows() }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').nth(1).fill('示例培训中心（二分部）')
    await dialog.getByRole('button', { name: m.common_save() }).click()
    await expect.poll(() => names().elements().length).toBe(1)
    expect(server.sent.at(-1)).toEqual({
      to: 'changeDictionaryRow',
      payload: { revision: 1, cells: { name: '示例培训中心（二分部）' } },
    })
  })
})

describe('a dictionary that is sent out', () => {
  it('says what is otherwise in it first, and stands as it is from then on', async () => {
    const server = kept({
      draft: { rows: [{ ...ROWS[0]!, cells: { name: '示例培训中心', grade: '乙级' } }, ROWS[1]!] },
    })
    await open(server)
    await expect.element(publish()).toHaveTextContent(m.dictionary_publishChanges({ count: 2 }))
    await publish().click()
    const dialog = page.getByRole('dialog')
    await expect.poll(() => dialog.element().textContent).toContain(`${m.change_changed()}1`)
    expect(dialog.element().textContent).toContain(`${m.change_removed()}1`)
    await page.getByTestId('dictionary-publish').click()
    await expect.element(publish()).not.toBeInTheDocument()
    expect(waysOf(server)).toEqual(['publishDictionary'])
  })

  it('keeps the editions before it, to be read and not written in', async () => {
    const server = dictionaryServer({
      published: [
        { columns: COLUMNS.slice(0, 2), rows: ROWS.slice(0, 1) },
        { columns: COLUMNS, rows: ROWS },
      ],
    })
    await open(server, { search: '?view=versions' })
    await expect.poll(() => page.getByTestId('row-change').elements().length).toBe(2)
    await expect.element(page.getByTestId('column-changes')).toBeVisible()
    await page.getByRole('button', { name: new RegExp(m.version_name({ number: 1 })) }).click()
    await page.getByRole('button', { name: m.dictionary_openRows() }).click()
    await expect.poll(() => lines().elements().length).toBe(1)
    expect(addressNow()).toContain('edition=1')
    await userEvent.click(cell(0, 'aka'))
    expect(inHand()).toBeNull()
    expect(page.getByTestId('dictionary-row-add').elements()).toHaveLength(0)
    await page.getByRole('button', { name: m.dictionary_seeNow() }).click()
    await expect.poll(() => lines().elements().length).toBe(3)
  })

  it('is let go of with everything changed in it, or taken out of use', async () => {
    const server = kept({ draft: { rows: ROWS.slice(0, 1) } })
    await open(server)
    await expect.poll(() => lines().elements().length).toBe(1)
    const more = page.getByRole('button', { name: m.act_more() })
    await more.click()
    await page.getByRole('menuitem', { name: m.dictionary_discardKey() }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: m.dictionary_discardKey() })
      .click()
    await expect.poll(() => lines().elements().length).toBe(3)
    await more.click()
    await page.getByRole('menuitem', { name: m.dictionary_withdrawKey() }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: m.dictionary_withdrawKey() })
      .click()
    await expect
      .element(page.getByTestId('dictionary-state'))
      .toHaveTextContent(m.dictionaries_withdrawn())
    expect(waysOf(server)).toEqual(['discardDictionaryDraft', 'withdrawDictionary'])
  })
})

describe('whom a dictionary is offered to', () => {
  it('is changed as a whole, on top of what stood there', async () => {
    const saved: unknown[] = []
    await open(kept(), {
      more: {
        listCharterUnits: () =>
          Effect.succeed({ units: [{ ...OTHER_UNIT, parentId: null, depth: 0 }] }),
        getDictionarySharing: () => Effect.succeed({ units: [OTHER_UNIT], token: 'first' }),
        putDictionarySharing: ({ payload }: { payload: unknown }) => {
          saved.push(payload)
          return Effect.succeed({ units: [], token: 'second' })
        },
      },
    })
    await rail(m.view_sharing()).click()
    const dialog = page.getByRole('dialog', { name: m.view_sharing() })
    const save = dialog.getByRole('button', { name: m.common_save(), exact: true })
    await expect.element(save).toBeDisabled()
    // it was typed in here or brought in: there is no file to be opened with it
    expect(dialog.getByRole('switch').elements()).toHaveLength(0)
    await dialog.getByRole('group').getByRole('button').first().click()
    await save.click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(saved).toEqual([{ token: 'first', unitIds: [] }])
  })
})

describe('whoever a dictionary only comes to', () => {
  it('reads it, and is offered nothing of what its keepers do', async () => {
    await open(kept({ dictionary: { keeps: false } }))
    await expect.poll(() => lines().elements().length).toBe(3)
    await userEvent.click(cell(0, 'aka'))
    expect(inHand()).toBeNull()
    for (const id of ['dictionary-row-add', 'dictionary-bring', 'dictionary-publish-open']) {
      expect(page.getByTestId(id).elements()).toHaveLength(0)
    }
    expect(rail(m.dictionary_repeated()).elements()).toHaveLength(0)
    expect(rail(m.view_sharing()).elements()).toHaveLength(0)
    await rail(m.columns_title()).click()
    await expect.poll(() => page.getByTestId('column-line').elements().length).toBe(COLUMNS.length)
    expect(page.getByTestId('column-line').first().getByRole('textbox').elements()).toHaveLength(0)
  })
})

describe('a file that is brought in', () => {
  let unregister = () => {}
  beforeEach(() => {
    unregister = registerUploadDriver({
      driver: 'browser-suite',
      upload: () => Promise.resolve(),
    })
  })
  afterEach(() => unregister())

  const previewed = (more: Partial<BringPreview> = {}): BringPreview => ({
    importId: '01920000-0000-7000-8000-0000000000f1',
    fileName: '机构清单.xlsx',
    tables: [
      { name: '清单', rows: 41 },
      { name: '说明', rows: 3 },
    ],
    table: 0,
    head: 1,
    heads: [['填报单位：资料处'], ['名称', '等级'], ['示例培训中心', '甲级', '2021']],
    existing: 'update',
    columns: [
      { at: 0, to: 'name', name: '名称', seen: ['示例培训中心', '海湾学院'], kind: 'text' },
      { at: 1, to: null, name: '等级', seen: ['甲级', '乙级'], kind: 'text' },
      { at: 2, to: null, name: '', seen: ['2021'], kind: 'text' },
    ],
    counts: { rows: 40, fresh: 12, changed: 0, same: 27, repeated: 2, nameless: 1 },
    ...more,
  })
  const ticket = () =>
    Effect.succeed({
      reservationId: '01920000-0000-7000-8000-0000000000f2',
      attachmentId: '01920000-0000-7000-8000-0000000000f3',
      grant: { driver: 'browser-suite', payload: {} },
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    })
  const window_ = () => page.getByTestId('dictionary-bring-window')
  const takeIn = () => window_().getByRole('button', { name: m.bring_key(), exact: true })
  const hand = async () => {
    await page.getByTestId('dictionary-bring').click()
    await expect.element(window_()).toBeVisible()
    const input = window_().element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['x'], '机构清单.xlsx'))
  }

  it('is looked at column by column, and only what was asked last counts', async () => {
    const asked: unknown[] = []
    const applied: unknown[] = []
    let answerFirst: (preview: BringPreview) => void = () => {}
    const first = new Promise<BringPreview>((resolve) => {
      answerFirst = resolve
    })
    await open(kept(), {
      more: {
        prepareDictionaryUpload: ticket,
        openDictionaryImport: () => Effect.succeed(previewed()),
        previewDictionaryImport: ({ payload }: { payload: unknown }) => {
          asked.push(payload)
          // the first answer is the last to come
          return asked.length === 1
            ? Effect.promise(() => first)
            : Effect.succeed(
                previewed({
                  columns: [
                    previewed().columns[0]!,
                    { ...previewed().columns[1]!, to: 'grade', kind: 'choice' },
                    previewed().columns[2]!,
                  ],
                  counts: { rows: 40, fresh: 12, changed: 20, same: 7, repeated: 0, nameless: 1 },
                }),
              )
        },
        applyDictionaryImport: ({ payload }: { payload: unknown }) => {
          applied.push(payload)
          return Effect.succeed({ fresh: 12, changed: 20, repeated: 0 })
        },
      },
    })
    await expect.element(lines().first()).toBeVisible()
    await hand()
    await expect.poll(() => page.getByTestId('bring-column').elements().length).toBe(3)
    const into = window_().getByLabelText(m.bring_intoOf({ name: '等级' }))
    await into.click()
    await page.getByRole('option', { name: m.bring_new() }).click()
    // nothing goes in while nobody knows what it would come to
    await expect.element(takeIn()).toBeDisabled()
    await into.click()
    await page.getByRole('option', { name: '级别' }).click()
    await expect.element(takeIn()).toBeEnabled()
    answerFirst(previewed({ counts: { ...previewed().counts, fresh: 999 } }))
    await expect
      .poll(() => window_().element().textContent)
      .toContain(m.bring_changed({ count: 20 }))
    expect(window_().element().textContent).not.toContain(m.bring_fresh({ count: 999 }))
    // what was chosen before goes with what is chosen after it
    expect(asked).toEqual([
      expect.objectContaining({
        table: 0,
        head: 1,
        mappings: [
          { at: 0, to: 'name' },
          { at: 1, to: null, as: { name: '等级', kind: 'text', role: null } },
          { at: 2, to: null },
        ],
      }),
      expect.objectContaining({
        mappings: [
          { at: 0, to: 'name' },
          { at: 1, to: 'grade' },
          { at: 2, to: null },
        ],
      }),
    ])
    await takeIn().click()
    await expect.element(window_()).not.toBeInTheDocument()
    expect(applied).toEqual([
      {
        table: 0,
        head: 1,
        existing: 'update',
        mappings: [
          { at: 0, to: 'name' },
          { at: 1, to: 'grade' },
          { at: 2, to: null },
        ],
      },
    ])
  })

  it('has nothing taken from it where it says nothing new, or nobody said which column has the names', async () => {
    let next = previewed({
      counts: { rows: 27, fresh: 0, changed: 0, same: 27, repeated: 0, nameless: 0 },
    })
    await open(kept(), {
      more: {
        prepareDictionaryUpload: ticket,
        openDictionaryImport: () => Effect.succeed(next),
        previewDictionaryImport: () => Effect.succeed(next),
      },
    })
    await expect.element(lines().first()).toBeVisible()
    await hand()
    await expect.poll(() => window_().element().textContent).toContain(m.bring_allSame())
    await expect.element(takeIn()).toBeDisabled()
    next = previewed({
      columns: previewed().columns.map((one) => ({ ...one, to: null })),
      counts: { rows: 40, fresh: 0, changed: 0, same: 0, repeated: 0, nameless: 40 },
    })
    await window_()
      .getByLabelText(m.bring_intoOf({ name: '名称' }))
      .click()
    await page.getByRole('option', { name: m.bring_leave() }).click()
    await expect.poll(() => window_().element().textContent).toContain(m.bring_wantsNames())
    await expect.element(takeIn()).toBeDisabled()
  })

  it('says what is the matter with one nothing can be taken from, and takes another', async () => {
    let first = true
    await open(kept(), {
      more: {
        prepareDictionaryUpload: ticket,
        openDictionaryImport: () => {
          if (!first) return Effect.succeed(previewed())
          first = false
          return Effect.fail({
            ...apiError('ASSESSMENT_DICTIONARY_IMPORT_REFUSED'),
            reason: 'no-table',
          })
        },
      },
    })
    await expect.element(lines().first()).toBeVisible()
    await hand()
    await expect.element(window_().getByRole('alert')).toHaveTextContent(m.bring_noTable())
    const input = window_().element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['x'], '机构清单.xlsx'))
    await expect.poll(() => page.getByTestId('bring-column').elements().length).toBe(3)
  })
})

describe('a dictionary in the hand', () => {
  beforeEach(() => page.viewport(393, 852))

  it('opens a row from below, to be read and written field by field', async () => {
    const server = kept()
    await open(server)
    await page.getByRole('button', { name: /示例培训中心/ }).click()
    const rise = page.getByRole('dialog')
    await expect.element(rise).toBeVisible()
    await page.getByTestId('row-write').click()
    await rise.getByLabelText('简称').fill('示培、培训中心')
    await page.getByTestId('row-save').click()
    // only what is otherwise goes
    await expect
      .poll(() => server.sent)
      .toEqual([
        {
          to: 'changeDictionaryRow',
          payload: { revision: 1, cells: { aka: '示培、培训中心' } },
        },
      ])
    await expect.poll(() => rise.element().textContent).toContain('示培、培训中心')
    await rise.getByRole('button', { name: m.rows_remove(), exact: true }).click()
    await expect
      .poll(() => server.rows().map(({ name }) => name))
      .toEqual(['远江技术学校', 'Harbour Skills'])
  })

  it('takes a new row, once it has a name', async () => {
    const server = kept()
    await open(server)
    await page.getByRole('button', { name: m.act_more() }).click()
    await page.getByRole('menuitem', { name: m.rows_add() }).click()
    const save = page.getByTestId('row-save')
    await page.getByRole('dialog').getByLabelText('简称').fill('海院')
    await expect.element(save).toBeDisabled()
    await page
      .getByRole('dialog')
      .getByRole('textbox', { name: /机构名称/ })
      .fill('海湾学院')
    await save.click()
    await expect.poll(() => server.rows().at(-1)).toEqual({ name: '海湾学院', aka: '海院' })
  })
})
