import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  available,
  type Asked,
  actOf,
  batchOf,
  claimOf,
  claimsPageOf,
  type ClaimsScene,
  DEFAULT_VIEWPORT,
  entryId,
  goBack,
  hidden,
  ITEM_ID,
  managedBatch,
  openClaims,
  OTHER_ITEM_ID,
  participantId,
  standingClaims,
} from './support/claims-pages.tsx'
import { addressNow } from './support/screen.tsx'

// The page of a round's claims: which there are, how they are found and
// narrowed, one of them in full, and what may be done with several at once.
// What each field holds and what is worth another look are in suites of
// their own.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const rows = () => page.getByTestId('claims-table').getByRole('row')
const find = () => page.getByRole('combobox', { name: '搜索申报' })
const keys = () => page.getByRole('group', { name: '按审核状态筛选' })
const said = () => new URL(addressNow(), 'http://here').searchParams

const open = async (at = '', scene: ClaimsScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openClaims({ ...scene, at })
  // in the hand a list is a page of its own, under its own name
  const name =
    width < 768 && at !== '' ? page.getByRole('heading', { level: 1 }) : page.getByText('申报记录')
  await expect.element(name.first()).toBeVisible()
  return rendered
}

describe('the claims of a round', () => {
  it('are one table over all questions, with how each stands and what it counts for', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(7)
    await expect.element(rows().nth(1)).toMatchTextContent('周予安')
    await expect.element(rows().nth(1)).toMatchTextContent('3.00')
    await expect.element(rows().nth(1)).toMatchTextContent('已通过')
    await expect.element(rows().nth(2)).toMatchTextContent('班级审核')
    await expect.element(rows().nth(3)).toMatchTextContent('证明材料无法清晰辨识')
    await expect.element(rows().nth(4)).toMatchTextContent('待修改')
    await expect.element(rows().nth(5)).toMatchTextContent('无人可审')
    // only the table scrolls: the window has what it has room for
    expect(document.documentElement.scrollWidth).toBe(1440)
    expect(document.documentElement.scrollHeight).toBe(900)
  })

  it('are counted beside their questions, those out for review apart', async () => {
    await open()
    const line = page.getByRole('button', { name: /^学科竞赛/ })
    await expect.element(line).toBeVisible()
    await expect.element(page.getByText('全部申报').first()).toBeVisible()
    const seat = line.element().closest('[data-line], [data-slot]')!
    await expect.poll(() => seat.parentElement!.textContent).toContain('2')
    // a question nobody has claims on that only the office records is not there
    expect(page.getByText('不及格扣分').elements()).toHaveLength(0)
  })

  it('of one question have its own fields as columns, and hide when each was handed in', async () => {
    await open()
    await page.getByRole('button', { name: /^学科竞赛/ }).click()
    await expect.poll(() => said().get('item')).toBe(ITEM_ID)
    await expect.poll(() => rows().elements().length).toBe(6)
    const heads = () =>
      page
        .getByTestId('claims-table')
        .getByRole('columnheader')
        .elements()
        .map((head) => head.getAttribute('data-column'))
    await expect.poll(heads).toEqual(['person', 'field:name', 'field:level', 'worth', 'state'])
    await expect.element(rows().nth(1)).toMatchTextContent('国家级')
  })

  it('say what was filed beside what it was determined as', async () => {
    await open(`?item=${ITEM_ID}`, {
      rows: [
        claimOf(1, {
          cells: { 'field:name': '数学竞赛', 'field:level': 'provincial' },
          was: { 'field:level': 'national' },
        }),
      ],
    })
    await expect.element(rows().nth(1)).toMatchTextContent(/国家级.*省部级/)
  })

  it('are narrowed by how they stand, from the keys and by the address', async () => {
    const asked: Asked[] = []
    await open('', {
      stubs: {
        listClaims: ({ query }: { query: Asked }) => {
          asked.push(query)
          return Effect.succeed(claimsPageOf(standingClaims, query))
        },
      },
    })
    await keys()
      .getByRole('button', { name: /^未通过/ })
      .click()
    await expect.poll(() => asked.at(-1)?.filter).toBe(JSON.stringify({ state: ['refused'] }))
    await expect.poll(() => rows().elements().length).toBe(2)
    await expect.element(page.getByTestId('narrowed')).toMatchTextContent('1')
    await page.getByRole('button', { name: '清除筛选' }).click()
    await expect.poll(() => asked.at(-1)?.filter).toBeUndefined()
  })
})

describe('finding somebody', () => {
  it('offers the words themselves and the people they may mean, and keeps who is chosen', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(7)
    await find().fill('周予安')
    const offered = page.getByRole('option')
    // the words, and the two people of that name, told apart by their numbers
    await expect.poll(() => offered.elements().length).toBe(3)
    await expect.element(offered.nth(0)).toMatchTextContent('包含“周予安”的申报')
    await expect.element(offered.nth(1)).toMatchTextContent('2023011047')
    await expect.element(offered.nth(2)).toMatchTextContent('2023011099')
    await offered.nth(2).click()
    await expect.poll(() => said().get('who')).toBe(participantId(6))
    expect(said().get('q')).toBeNull()
    await expect.element(page.getByTestId('chosen-people')).toMatchTextContent('2023011099')
    await expect.poll(() => rows().elements().length).toBe(2)
    await expect.element(find()).toHaveValue('')
  })

  it('takes a whole number for the one person who has it', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(7)
    await find().fill('2023011048')
    await expect
      .poll(() => page.getByRole('option').elements().at(1)?.hasAttribute('data-combobox-selected'))
      .toBe(true)
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => said().get('who')).toBe(participantId(2))
    // and gives them back to a press of backspace in the empty field
    await userEvent.keyboard('{Backspace}')
    await expect.poll(() => said().get('who')).toBeNull()
  })

  it('keeps the words as they are where nobody in particular is meant', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(7)
    await find().fill('数学')
    await expect.poll(() => said().get('q')).toBe('数学')
    await expect.poll(() => page.getByRole('option').elements().length).toBeGreaterThan(0)
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => page.getByRole('option').elements().length).toBe(0)
    expect(said().get('q')).toBe('数学')
    expect(said().get('who')).toBeNull()
  })

  it('keeps the people while the question changes, and says where they have nothing', async () => {
    await open(`?who=${participantId(1)}&q=数学`)
    await page.getByRole('button', { name: /^创新实践/ }).click()
    await expect.poll(() => said().get('item')).toBe(OTHER_ITEM_ID)
    expect(said().get('who')).toBe(participantId(1))
    expect(said().get('q')).toBeNull()
    const none = page.getByTestId('desk-empty')
    await expect.element(none).toHaveAttribute('data-empty', 'nobody')
    await expect.element(none).toMatchTextContent('周予安在该项目中没有申报')
    await none.getByRole('button').click()
    await expect.poll(() => rows().elements().length).toBe(2)
  })

  it('leads back to the page somebody came from, as they left it', async () => {
    await open(`?who=${participantId(1)}&from=roster&back=${encodeURIComponent('unit=a&page=3')}`)
    const back = page.getByTestId('way-back')
    await expect.element(back).toMatchTextContent('返回参评名单')
    await expect.element(back).toHaveAttribute('href', expect.stringContaining('page=3'))
    await back.click()
    await expect.poll(addressNow).toContain('/results?')
    expect(said().get('unit')).toBe('a')
  })

  it('leads back to the question they were opened from', async () => {
    await open(`?item=${OTHER_ITEM_ID}&from=items&back=question%3D${OTHER_ITEM_ID}`)
    const back = page.getByTestId('way-back')
    await expect.element(back).toMatchTextContent('返回项目配置')
    await expect
      .element(back)
      .toHaveAttribute('href', expect.stringContaining(`/items?question=${OTHER_ITEM_ID}`))
  })
})

describe('one claim', () => {
  it('opens over the list, and the way goes on to the next', async () => {
    await open()
    await rows()
      .nth(1)
      .getByRole('button', { name: /周予安/ })
      .click()
    const sheet = page.getByTestId('claim-sheet')
    await expect.element(sheet).toBeVisible()
    await expect.element(sheet).toHaveAttribute('data-claim', entryId(1))
    await expect.element(page.getByTestId('claim-state')).toHaveTextContent('已通过')
    await expect.element(sheet).toMatchTextContent('1 / 6')
    await expect.element(sheet).toMatchTextContent('2023011047')
    await sheet.getByRole('button', { name: '下一条' }).click()
    await expect.element(sheet).toHaveAttribute('data-claim', entryId(2))
    await expect.element(page.getByTestId('claim-state')).toHaveTextContent('班级审核中')
    await sheet.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => said().get('claim')).toBeNull()
  })

  it('goes on to the first of the next page past the last of this one', async () => {
    const many = Array.from({ length: 60 }, (_, index) => claimOf(index + 1))
    await open(`?claim=${entryId(50)}`, { rows: many })
    const sheet = page.getByTestId('claim-sheet')
    await expect.element(sheet).toMatchTextContent('50 / 60')
    await sheet.getByRole('button', { name: '下一条' }).click()
    await expect.element(sheet).toHaveAttribute('data-claim', entryId(51))
    expect(said().get('page')).toBe('2')
    await sheet.getByRole('button', { name: '上一条' }).click()
    await expect.element(sheet).toHaveAttribute('data-claim', entryId(50))
  })

  it('leads to everything of whoever it is of', async () => {
    await open(`?item=${ITEM_ID}&claim=${entryId(1)}`)
    const sheet = page.getByRole('dialog').first()
    // whose it is is said, and not only named beside how it stands
    await expect.element(sheet).toMatchTextContent('参评人周予安')
    await sheet.getByRole('button', { name: '查看周予安' }).click()
    // a name tells who that is, and moves nothing until one of the ways is taken
    const card = page.getByRole('dialog', { name: '周予安' })
    await expect.element(card.getByText('软件2023级2班')).toBeVisible()
    expect(said().get('claim')).toBe(entryId(1))
    await card.getByRole('link', { name: '全部申报' }).click()
    await expect.poll(() => said().get('who')).toBe(participantId(1))
    expect(said().get('claim')).toBeNull()
  })

  it('that nobody can judge says so, and what gets it going again', async () => {
    await open(`?claim=${entryId(5)}`)
    await expect.element(page.getByTestId('claim-stuck')).toMatchTextContent('人员权限')
  })

  it('offers only what may be done with it, and why something may not', async () => {
    await open(`?claim=${entryId(3)}`, {
      rows: standingClaims.map((row) =>
        row.entryId === entryId(3)
          ? {
              ...row,
              corrections: {
                returnForRevision: hidden,
                reopen: { state: 'blocked', reason: 'phase-closed' },
                redetermine: available,
              },
            }
          : row,
      ),
    })
    const acts = page.getByTestId('claim-acts')
    await expect.element(acts.getByRole('button', { name: '重新认定' })).toBeEnabled()
    await expect.element(acts.getByRole('button', { name: '发起复查' })).toBeDisabled()
    expect(acts.getByRole('button', { name: '退回修改' }).elements()).toHaveLength(0)
    await expect
      .element(page.getByTestId('claim-held'))
      .toHaveTextContent('当前阶段「填报期」不能发起复查')
  })

  it('is determined anew beside what it stands as, once something is changed and why', async () => {
    const redetermineEntry = vi.fn((_: unknown) => Effect.succeed({ entry: {} }))
    await open(`?claim=${entryId(1)}`, { stubs: { redetermineEntry } })
    await page.getByTestId('claim-acts').getByRole('button', { name: '重新认定' }).click()
    const dialog = page.getByRole('dialog', { name: '重新认定' })
    await expect.element(dialog.getByTestId('anew-values')).toMatchTextContent('当前 国家级')
    const save = dialog.getByRole('button', { name: '保存认定' })
    await dialog.getByRole('textbox', { name: /认定原因/ }).fill('证书为省赛')
    // nothing was changed yet, so there is nothing to save
    await expect.element(save).toBeDisabled()
    await dialog.getByRole('combobox', { name: '获奖级别' }).click()
    await page.getByRole('option', { name: '省部级' }).click()
    await save.click()
    await expect.poll(() => redetermineEntry.mock.calls.length).toBe(1)
    expect(redetermineEntry.mock.calls[0]![0]).toMatchObject({
      params: { entryId: entryId(1) },
      payload: {
        decision: 'approve',
        reason: '证书为省赛',
        recognition: { values: { level: 'provincial' } },
      },
    })
  })
})

describe('several claims at once', () => {
  const pick = async (...at: readonly number[]) => {
    for (const n of at) await rows().nth(n).getByRole('checkbox').click()
  }

  it('say how many of them each thing may be done with, and let go when the list changes', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(7)
    await pick(1, 2, 3, 4)
    const foot = page.getByLabelText('已选 4 条')
    await expect
      .element(foot.getByRole('button', { name: /^退回修改/ }))
      .toHaveTextContent('退回修改2')
    await expect
      .element(foot.getByRole('button', { name: /^发起复查/ }))
      .toHaveTextContent('发起复查2')
    // taken together, the rows stay taken while the page is only read
    await keys()
      .getByRole('button', { name: /^未通过/ })
      .click()
    await expect.poll(() => foot.elements().length).toBe(0)
  })

  it('are taken over every page of the list, and sent back a part after another', async () => {
    const many = Array.from({ length: 230 }, (_, at) =>
      // every tenth of them is with its owner already
      claimOf(
        at + 1,
        at % 10 === 9
          ? {
              state: 'owner',
              corrections: { returnForRevision: hidden, reopen: hidden, redetermine: hidden },
            }
          : {},
      ),
    )
    const parts: number[] = []
    await open('', {
      rows: many,
      stubs: {
        returnClaims: ({ payload }: { payload: { entryIds: readonly string[] } }) => {
          parts.push(payload.entryIds.length)
          return Effect.succeed({
            results: payload.entryIds.map((id) => ({ entryId: id, refused: null })),
          })
        },
      },
    })
    await expect.poll(() => rows().elements().length).toBe(51)
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await expect.element(page.getByText('已选 50 条')).toBeVisible()
    await page.getByTestId('take-all').click()
    await expect.element(page.getByText('已选 230 条')).toBeVisible()
    expect(page.getByTestId('take-all').elements()).toHaveLength(0)
    // what can be done is counted over all of them
    await page.getByRole('button', { name: /^退回修改/ }).click()
    const dialog = page.getByRole('dialog', { name: '退回修改 207 条申报' })
    await dialog.getByRole('textbox').first().fill('请补充证明材料')
    await dialog.getByRole('button', { name: /^退回/ }).click()
    await expect.poll(() => parts).toEqual([50, 50, 50, 50, 7])
  })

  it('are sent back for one reason and one deadline, and the ones that cannot be are told', async () => {
    const returnClaims = vi.fn(({ payload }: { payload: { entryIds: readonly string[] } }) =>
      Effect.succeed({
        results: payload.entryIds.map((id, index) => ({
          entryId: id,
          refused: index === 0 ? null : 'entry-not-returnable',
        })),
      }),
    )
    await open('', {
      batch: managedBatch({
        response: { terms: { min: 1, max: 7, preset: 3 }, until: null, over: false },
      }),
      stubs: { returnClaims },
    })
    await expect.poll(() => rows().elements().length).toBe(7)
    await pick(1, 2, 3)
    await page.getByRole('button', { name: /^退回修改/ }).click()
    const dialog = page.getByRole('dialog', { name: '退回修改 2 条申报' })
    await expect.element(dialog).toMatchTextContent('已通过 1 条，审核中 1 条')
    await expect.element(dialog).toMatchTextContent('另有 1 条不能退回')
    const send = dialog.getByRole('button', { name: '退回 2 条' })
    await expect.element(send).toBeDisabled()
    await dialog.getByRole('textbox', { name: /退回原因/ }).fill('请补充证明材料')
    await send.click()
    await expect.poll(() => returnClaims.mock.calls.length).toBe(1)
    expect(returnClaims.mock.calls[0]![0]).toMatchObject({
      payload: { entryIds: [entryId(1), entryId(2)], reason: '请补充证明材料' },
    })
    // one of them was not: the dialog stays and says which, and why
    const told = page.getByTestId('not-done')
    await expect.element(told).toMatchTextContent('李明')
    expect(told.getByRole('listitem').elements()).toHaveLength(1)
  })

  it('are looked at again, fifty to a request', async () => {
    const many = Array.from({ length: 250 }, (_, index) => claimOf(index + 1))
    const reopenClaims = vi.fn(({ payload }: { payload: { entryIds: readonly string[] } }) =>
      Effect.succeed({ results: payload.entryIds.map((id) => ({ entryId: id, refused: null })) }),
    )
    await open('', { rows: many, stubs: { reopenClaims } })
    for (const turn of [1, 2, 3, 4, 5]) {
      await expect
        .element(rows().nth(1))
        .toMatchTextContent(turn === 1 ? '周予安' : `参评人${String((turn - 1) * 50 + 1)}`)
      await page.getByRole('checkbox', { name: '选择本页全部' }).click()
      // what was taken stays taken from page to page
      if (turn < 5) await page.getByRole('button', { name: '下一页' }).click()
    }
    await page.getByRole('button', { name: /^发起复查/ }).click()
    const dialog = page.getByRole('dialog', { name: '发起复查 250 条申报' })
    await dialog.getByRole('textbox', { name: /复查原因/ }).fill('统一复核')
    await dialog.getByRole('button', { name: '复查 250 条' }).click()
    await expect.poll(() => reopenClaims.mock.calls.length).toBe(5)
    expect(reopenClaims.mock.calls.map(([{ payload }]) => payload.entryIds.length)).toEqual([
      50, 50, 50, 50, 50,
    ])
  })
})

describe('nothing to list', () => {
  it('says that nobody has filed anything', async () => {
    await open('', { rows: [] })
    await expect.element(page.getByTestId('desk-empty')).toHaveAttribute('data-empty', 'none')
  })

  it('or that nothing is what was asked for', async () => {
    await open('?q=没有此人')
    await expect.element(page.getByTestId('desk-empty')).toHaveAttribute('data-empty', 'narrowed')
  })

  it('and tells whoever has no part in it that it is not theirs', async () => {
    await page.viewport(1440, 900)
    await openClaims({ batch: batchOf() })
    await expect
      .element(page.getByTestId('batch-standing-missing'))
      .toHaveAttribute('data-requires', 'claims')
  })
})

describe('in the hand', () => {
  const phone = { width: 390, height: 844 }

  it('goes one step at a time: the questions, the claims of one, and back', async () => {
    await open('', {}, phone.width, phone.height)
    await page.getByRole('button', { name: /^学科竞赛/ }).click()
    await expect.poll(() => said().get('item')).toBe(ITEM_ID)
    const list = page.getByTestId('claims-list')
    await expect.poll(() => list.getByRole('button').elements().length).toBe(5)
    await expect.element(list.getByRole('button').first()).toMatchTextContent('周予安')
    expect(document.documentElement.scrollWidth).toBe(390)
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('学科竞赛')
    await page.getByRole('link', { name: '返回申报记录' }).click()
    await expect.element(page.getByRole('button', { name: /^创新实践/ })).toBeVisible()
    expect(said().get('item')).toBeNull()
  })

  it('leads back to the page somebody came from instead, as they left it', async () => {
    await open(
      `?item=all&who=${participantId(1)}&from=roster&back=${encodeURIComponent('unit=a&page=3')}`,
      {},
      phone.width,
      phone.height,
    )
    // one way back, and it is that one
    expect(page.getByRole('link', { name: '返回申报记录' }).elements()).toHaveLength(0)
    const back = page.getByRole('link', { name: '返回参评名单' })
    await expect.element(back).toHaveAttribute('href', expect.stringContaining('page=3'))
    await back.click()
    await expect.poll(addressNow).toContain('/results?')
    expect(said().get('unit')).toBe('a')
  })

  it('narrows the list from a sheet below, one column at a time', async () => {
    await open(`?item=${ITEM_ID}`, {}, phone.width, phone.height)
    await page.getByRole('button', { name: '筛选', exact: true }).click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: /^获奖级别/ }).click()
    await sheet.getByText('国家级').click()
    await expect.poll(() => said().get('f')).toBe(JSON.stringify({ 'field:level': ['national'] }))
    await sheet.getByRole('button', { name: '全部筛选项' }).click()
    await expect
      .element(sheet.getByRole('button', { name: /^获奖级别/ }))
      .toMatchTextContent('国家级')
    await sheet.getByRole('button', { name: /^显示/ }).click()
    await expect.element(page.getByTestId('narrowed')).toBeVisible()
  })

  it('brings a claim from below, and back closes it', async () => {
    await open(`?item=${ITEM_ID}`, {}, phone.width, phone.height)
    await page.getByTestId('claims-list').getByRole('button').first().click()
    const sheet = page.getByTestId('claim-sheet')
    await expect.element(sheet).toBeVisible()
    // a strip of the list stays in sight over it
    await expect
      .poll(() => Math.round(sheet.element().getBoundingClientRect().top))
      .toBeGreaterThan(60)
    await sheet.getByRole('tab', { name: '审核过程' }).click()
    await expect.element(sheet.getByRole('complementary')).toBeVisible()
    goBack()
    await expect.poll(() => said().get('claim')).toBeNull()
    expect(said().get('item')).toBe(ITEM_ID)
  })

  it('goes from the words to the list when they are settled on', async () => {
    await open('', {}, phone.width, phone.height)
    await find().fill('数学')
    await expect.poll(() => page.getByRole('option').elements().length).toBeGreaterThan(0)
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => said().get('item')).toBe('all')
    await expect.element(page.getByTestId('claims-list')).toBeVisible()
  })
})

it('names itself in english as well', async () => {
  await page.viewport(1440, 900)
  await openClaims({ locale: 'en-US', acts: [actOf(1)] })
  await expect.element(page.getByRole('heading', { level: 2, name: 'All claims' })).toBeVisible()
  await expect.poll(() => rows().elements().length).toBe(7)
  expect(document.documentElement.scrollWidth).toBe(1440)
})
