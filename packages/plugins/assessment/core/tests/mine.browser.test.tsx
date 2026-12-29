import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { clearsTheBar } from './support/bar.tsx'
import {
  batch,
  claim,
  CLAIMS,
  CONTEST,
  CULTURE,
  GRADES,
  held,
  id,
  ITEMS,
  mine,
  row,
  SERVICE,
  show,
  STAGES,
  until,
} from './support/own-round.tsx'
import { addressNow } from './support/screen.tsx'

// A participant's claims in a round: everything at once by what it waits for,
// one question with what it asks, and the record of what was done.

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const claims = (part: string) =>
  all(`[data-part="${part}"] [data-claim]`).map((one) => one.dataset['claim'])
const line = (of: { id: string }) => page.elementLocator(rowOf(of))
const rowOf = (of: { id: string }) =>
  document.querySelector<HTMLElement>(`[data-testid="mine-body"] [data-claim="${of.id}"]`)!
const contents = (name: string) =>
  page.getByRole('navigation', { name: '申报目录' }).getByRole('button', { name })
const shown = () => until(() => expect(all('[data-part]').length).toBeGreaterThan(0))

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(414, 896))

describe('every claim at once', () => {
  it('stands in parts by what each waits for, the nearest end first', async () => {
    await show(mine)
    await shown()
    expect(all('[data-part]').map((one) => one.dataset['part'])).toEqual([
      'todo',
      'draft',
      'review',
      'refused',
      'settled',
      'gone',
    ])
    expect(claims('todo')).toEqual([CLAIMS.asked.id, CLAIMS.returned.id])
    // what nobody will come back for is put away
    expect(claims('gone')).toEqual([])
    await page.getByRole('button', { name: /已放弃或撤销/ }).click()
    expect(claims('gone')).toEqual([CLAIMS.gone.id])
  })

  it('says on each line what there is to know while it stands as it does', async () => {
    await show(mine)
    await shown()
    const says = (of: { id: string }) => rowOf(of).textContent ?? ''
    expect(says(CLAIMS.asked)).toContain('请重新拍摄证书')
    expect(says(CLAIMS.asked)).toMatch(/剩余 (12 小时|11 小时 59 分)/)
    expect(says(CLAIMS.returned)).toContain('材料不清晰。证书编号与照片不一致')
    expect(says(CLAIMS.draft)).toContain('还有 1 个必填字段未填写')
    expect(says(CLAIMS.review)).toContain('辅导员确认')
    expect(says(CLAIMS.review)).toContain('第 2 / 2 环节')
    expect(says(CLAIMS.review)).toMatch(/1 天 2 小时/)
    expect(says(CLAIMS.review)).toContain('预计完成')
    expect(says(CLAIMS.refused)).toContain('时间不在范围内')
    expect(says(CLAIMS.settled)).toContain('1.50')
    // the ring says how far it has got to whoever sees it: a piece for each step
    const pieces = (of: { id: string }) =>
      [...rowOf(of).querySelectorAll('[data-slot="ring"] circle')].map((one) =>
        one.getAttribute('data-tone'),
      )
    expect(pieces(CLAIMS.review)).toEqual(['ink', 'past'])
    expect(pieces(CLAIMS.settled)).toEqual(['settled', 'settled'])
  })

  it('narrows to one state, to what is new, and to what is typed, and keeps that in the address', async () => {
    await show(mine)
    await shown()
    const states = page.getByRole('group', { name: '按状态筛选' })
    await states.getByRole('button', { name: /已通过/ }).click()
    await until(() =>
      expect(all('[data-part]').map((one) => one.dataset['part'])).toEqual(['settled']),
    )
    expect(addressNow()).toContain('state=settled')
    // one way of narrowing at a time says enough
    await page.getByTestId('fresh-only').click()
    await until(() => expect(addressNow()).toContain('fresh=1'))
    expect(addressNow()).not.toContain('state=')
    await until(() => expect(claims('settled')).toEqual([CLAIMS.settled.id]))
    await page.getByTestId('fresh-only').click()

    const find = page.getByRole('searchbox', { name: '搜索申报内容或项目' })
    await find.fill('校园文化 情景')
    await until(() => expect(claims('refused')).toEqual([CLAIMS.refused.id]))
    expect(all('[data-part]')).toHaveLength(1)
    await find.fill('没有这一条')
    await expect.element(page.getByText('没有符合条件的申报')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).click()
    await until(() => expect(all('[data-part]').length).toBeGreaterThan(4))
  })

  it('asks before a claim is given up, and says what that comes to', async () => {
    const status = vi.fn((_request: unknown) => Effect.succeed({ entry: CLAIMS.gone }))
    await show(mine, { stubs: { setEntryStatus: status } })
    await shown()
    await line(CLAIMS.draft).getByRole('button', { name: '放弃' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    await expect.element(asked.getByText('放弃「图书馆整理」？')).toBeVisible()
    // a question without a limit has no place to give back
    await expect.element(asked.getByText('草稿将不再保留。放弃后可以重新申报。')).toBeVisible()
    expect(status).not.toHaveBeenCalled()
    await page.getByTestId('confirm-accept').click()
    await until(() => expect(status).toHaveBeenCalledOnce())
    expect(status.mock.calls[0]![0]).toMatchObject({
      params: { entryId: CLAIMS.draft.id },
      payload: { status: 'voided' },
    })
  })

  it('warns that nothing can be filed again once filing has closed', async () => {
    await show(mine, {
      gate: () => held('phase-closed'),
      stages: [
        { ...STAGES[0], status: 'ended', operations: [] },
        { ...STAGES[1], status: 'current' },
        ...STAGES.slice(2),
      ],
    })
    await shown()
    await line(CLAIMS.returned).getByRole('button', { name: '放弃' }).click()
    await expect
      .element(
        page.getByRole('alertdialog').getByText(/填报已截止，不能重新申报。历史记录仍会保留。/),
      )
      .toBeVisible()
    await page.getByTestId('confirm-dismiss').click()
    // a draft nobody can hand in any more says so, and offers nothing to do but give it up
    await until(() =>
      expect(rowOf(CLAIMS.draft).textContent).toContain('填报已截止，该草稿不再受理'),
    )
    // and nothing new is begun
    await expect.element(page.getByTestId('new-claim')).not.toBeInTheDocument()
  })

  it('goes straight to what a claim waits for from its own key', async () => {
    await show(mine)
    await shown()
    await line(CLAIMS.asked).getByRole('button', { name: '补充材料' }).click()
    await expect.element(page.getByRole('dialog', { name: '补充审核所需材料' })).toBeVisible()
  })

  it('opens one that waits for its owner wherever its line is pressed', async () => {
    await show(mine)
    await shown()
    const { right, top, height } = line(CLAIMS.asked)
      .getByRole('button', { name: '补充材料' })
      .element()
      .getBoundingClientRect()
    const left = line(CLAIMS.asked).element().getBoundingClientRect().left
    const across = Array.from({ length: 40 }, (_, n) => left + ((right - left) * n) / 40)
    const middle = across
      .map((x) => document.elementFromPoint(x, top + height / 2)!)
      .find((one) => one.closest('button') === null)!
    // between its words and its keys, where nothing by itself can be pressed
    middle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await expect.element(page.getByTestId('claim-sheet')).toBeVisible()
  })

  it('draws a dot instead of a ring past forty claims', async () => {
    const many = Array.from({ length: 41 }, (_, n) =>
      claim(100 + n, CULTURE, `活动 ${String(n)}`, 'approved'),
    )
    await show(mine, { entries: many, courses: [], unread: [] })
    await shown()
    const strip = page.getByRole('group', { name: '按状态筛选' }).element()
    expect(strip.querySelectorAll('[data-slot="ring"]')).toHaveLength(0)
    expect(strip.querySelectorAll('button[aria-label]')).toHaveLength(41)
  })
})

describe('the questions beside them', () => {
  it('stand under the groups they count in, with what each group holds', async () => {
    await show(mine)
    await shown()
    const groups = all('[data-slot="folio-group"]').map((one) => one.textContent ?? '')
    expect(groups[0]).toContain('学业表现')
    expect(groups[0]).toContain('1.50 / 10.00')
    // a group with nothing but one other in it is told together with it
    expect(groups[1]).toContain('文体活动')
    expect(groups[1]).toContain('已满')
    // what nobody files is put away
    await expect.element(contents('学业成绩')).not.toBeInTheDocument()
    await page.getByRole('button', { name: /无需申报/ }).click()
    await expect.element(contents('学业成绩')).toBeVisible()
    // a result nobody has opened is marked beside its question
    expect(
      document
        .querySelector(`[data-slot="folio-line"][data-line="${CONTEST.id}"]`)
        ?.querySelector('[data-slot="fresh"]'),
    ).not.toBeNull()
  })

  it('open a question with its own claims and all it asks', async () => {
    await show(mine)
    await shown()
    await contents('校园文化活动').click()
    await until(() => expect(addressNow()).toContain(`open=${CULTURE.id}`))
    await until(() => expect(claims('refused')).toEqual([CLAIMS.refused.id]))
    // its name is the page's, and no line says it again
    expect(rowOf(CLAIMS.refused).textContent).not.toContain('校园文化活动')
    const needs = page.getByTestId('item-needs')
    await expect.element(needs.getByText('2 / 5')).toBeVisible()
    await expect.element(needs.getByText('已达上限，继续申报不增加得分').first()).toBeVisible()
    await expect.element(needs.getByText('活动名称、时长')).toBeVisible()
    await expect.element(needs.getByText('每小时计 0.1 分')).toBeVisible()
    await expect.element(needs.getByText('辅导员确认')).toBeVisible()
    await expect.element(needs.getByText(/23 小时|1 天/)).toBeVisible()
  })

  it('say what filing the first one comes to, and open its form', async () => {
    await show(`${mine}?open=${SERVICE.id}`, { entries: [], unread: [] })
    await expect.element(page.getByTestId('item-empty')).toBeVisible()
    await expect
      .element(page.getByText('提交后依次经过班级审核、辅导员确认，审核通过后计入文体活动。'))
      .toBeVisible()
    await page.getByTestId('file-claim').click()
    await expect.element(page.getByLabelText('活动名称', { exact: false })).toBeVisible()
    // where it is filed is in the address: a reload keeps it
    expect(addressNow()).toContain('entry=new')
    expect(addressNow()).toContain(`open=${SERVICE.id}`)
  })

  it('say of one the office records that there is nothing to file', async () => {
    await show(`${mine}?open=${GRADES.id}`)
    await expect.element(page.getByTestId('item-empty')).toBeVisible()
    await expect.element(page.getByText('尚无认定记录')).toBeVisible()
    await expect.element(page.getByTestId('file-claim')).not.toBeInTheDocument()
  })
})

describe('beginning a claim', () => {
  it('chooses its question first, among those that take one now', async () => {
    const full = Array.from({ length: 5 }, (_, n) =>
      claim(50 + n, CONTEST, `竞赛 ${String(n)}`, 'approved'),
    )
    await show(mine, {
      entries: full,
      unread: [],
      gate: (item) =>
        item.id === SERVICE.id ? held('phase-closed') : { state: 'available', reason: null },
    })
    await shown()
    await page.getByTestId('new-claim').click()
    const choosing = page.getByRole('dialog', { name: '选择项目' })
    // one that is full says so, and one the stage has shut is no choice
    await expect.element(choosing.getByRole('button', { name: /学科竞赛 5 \/ 5/ })).toBeDisabled()
    await expect.element(choosing.getByRole('button', { name: /志愿服务/ })).not.toBeInTheDocument()
    await choosing.getByRole('searchbox', { name: '搜索项目' }).fill('文体')
    await expect.element(choosing.getByRole('button', { name: /学科竞赛/ })).not.toBeInTheDocument()
    await choosing.getByRole('button', { name: /校园文化活动/ }).click()
    await expect.element(page.getByLabelText('活动名称', { exact: false })).toBeVisible()
    expect(addressNow()).toContain(`open=${CULTURE.id}`)
  })

  it('is not offered once the round is archived, nor anything else', async () => {
    await show(mine, { round: batch({ status: 'archived' }) })
    await shown()
    await expect.element(page.getByTestId('new-claim')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '补充材料' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '继续填写' })).not.toBeInTheDocument()
    // and what was still open says what never happened, not what is waited for
    expect(all('[data-part] h3').map((one) => one.textContent)).toEqual([
      '未重新提交',
      '未提交',
      '未审结',
      '未通过',
      '已通过',
    ])
    const said = all('[data-testid="mine-body"]')[0]!.textContent ?? ''
    expect(said).not.toMatch(/剩余|已等待|预计完成/)
    expect(document.querySelector('[data-testid="mine-body"] [data-tone="due"]')).toBeNull()
  })
})

describe('the record of what was done', () => {
  const LOG = [
    row(1, 'supplement-requested', CLAIMS.asked, CULTURE, { comment: '请重新拍摄证书' }),
    row(2, 'review-approved', CLAIMS.settled, CONTEST),
    row(3, 'entry-submitted', CLAIMS.returned, CONTEST, { changed: ['时长'] }),
    row(50, 'entry-created', CLAIMS.draft, SERVICE),
  ]

  it('stands by the day, and says what came with each', async () => {
    await show(`${mine}?open=log`, { news: LOG })
    await until(() => expect(all('[data-day]').length).toBeGreaterThan(1))
    const said = all('[data-day] [data-kind]').map((one) => one.textContent ?? '')
    expect(said[0]).toContain('要求补充材料')
    expect(said[0]).toContain('请重新拍摄证书')
    expect(said[1]).toContain('得分 1.50')
    expect(said[2]).toContain('重新提交')
    expect(said[2]).toContain('修改「时长」')
    expect(said[3]).toContain('保存草稿')
  })

  it('asks for the kind, the question and the time it is narrowed to, and for what came before', async () => {
    const asked: Record<string, unknown>[] = []
    await show(`${mine}?open=log`, {
      stubs: {
        listMyActivity: ({ query }: { query: Record<string, unknown> }) => {
          asked.push(query)
          return Effect.succeed({
            items: query['cursor'] === undefined ? LOG.slice(0, 2) : LOG.slice(2),
            nextCursor: query['cursor'] === undefined ? 'next' : null,
          })
        },
      },
    })
    await until(() => expect(all('[data-day] [data-kind]')).toHaveLength(2))
    await page.getByRole('button', { name: '更早的动态' }).click()
    await until(() => expect(all('[data-day] [data-kind]')).toHaveLength(4))
    expect(asked.at(-1)).toMatchObject({ perspective: 'participant', cursor: 'next' })
    await expect.element(page.getByRole('button', { name: '更早的动态' })).not.toBeInTheDocument()

    await page.getByRole('radio', { name: '补充与退回' }).click()
    await until(() => expect(asked.at(-1)).toMatchObject({ about: 'asked' }))
    expect(asked.at(-1)).not.toHaveProperty('cursor')
  })

  it('opens the claim a line is about over the record', async () => {
    await show(`${mine}?open=log`, { news: LOG })
    await until(() => expect(all('[data-day] [data-kind]').length).toBeGreaterThan(1))
    await page.elementLocator(all('[data-day] [data-kind]')[1]!).click()
    const sheet = page.getByTestId('claim-sheet')
    await expect.element(sheet).toBeVisible()
    // the claims the record is about, each once
    await expect.element(sheet.getByText('2 / 4', { exact: true })).toBeVisible()
  })
})

describe('the same page in the hand', () => {
  beforeEach(() => page.viewport(390, 844))

  it('has three faces, and a question over them to come back from', async () => {
    await show(mine)
    await shown()
    await page.getByRole('radio', { name: '按项目' }).click()
    await page
      .getByRole('navigation', { name: '申报目录' })
      .getByRole('button', { name: /学科竞赛/ })
      .click()
    await expect.element(page.getByRole('heading', { level: 1, name: '学科竞赛' })).toBeVisible()
    expect(addressNow()).toContain(`open=${CONTEST.id}`)
    // what a claim must say is a press away, and the way to file at the foot
    await expect.element(page.getByText('每小时计 0.1 分')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '填报要求' }).click()
    await expect.element(page.getByText('每小时计 0.1 分')).toBeVisible()
    await expect.element(page.getByTestId('file-claim')).toBeVisible()
    ;(page.getByTestId('history-back').element() as HTMLElement).click()
    await expect.element(page.getByRole('radio', { name: '按项目' })).toBeChecked()
  })

  it('takes the drawer back out on the phone’s own back key, one layer at a time', async () => {
    await show(mine)
    await shown()
    await page.elementLocator(rowOf(CLAIMS.settled)).click()
    await expect.element(page.getByTestId('claim-sheet')).toBeVisible()
    expect(addressNow()).toContain(`detail=${CLAIMS.settled.id}`)
    ;(page.getByTestId('history-back').element() as HTMLElement).click()
    await expect.element(page.getByTestId('claim-sheet')).not.toBeInTheDocument()
    expect(addressNow()).not.toContain('detail=')
    expect(addressNow()).toContain('/my-entries')
  })

  it('lets its last line scroll clear of the bar at the foot of the screen', async () => {
    await show(mine)
    await shown()
    await clearsTheBar(page.getByTestId('page-shell').element(), () =>
      page.getByRole('button', { name: /已放弃或撤销/ }).element(),
    )
  })

  it('never scrolls sideways', async () => {
    await show(mine)
    await shown()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    for (const face of ['按项目', '申报动态']) {
      await page.getByRole('radio', { name: face }).click()
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    }
  })
})

it('names every question once, and none twice', async () => {
  await show(mine, { unread: [id('e0', 7)] })
  await shown()
  // a claim somebody else ended, and its owner has not seen that yet: it is in sight
  expect(claims('gone')).toEqual([CLAIMS.gone.id])
  expect(ITEMS).toHaveLength(4)
})
