import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  ago,
  at,
  batch,
  claim,
  CLAIMS,
  CONTEST,
  CULTURE,
  held,
  id,
  item,
  mine,
  row,
  SERVICE,
  show,
  stage,
  STAGES,
  until,
} from './support/own-round.tsx'
import { scrollerIn } from './support/bar.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// One question of a round and the way in and out of it: what keeps a claim
// from being filed on it, what became of one that is out of use, and a
// phone's place in the list it was opened from.

const DAY = 86_400_000
const claims = (part: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-testid="mine-body"] [data-part="${part}"] [data-claim]`,
    ),
  ].map((one) => one.dataset['claim'])
const shown = () => until(() => expect(document.querySelector('[data-part]')).not.toBeNull())
const back = () => (page.getByTestId('history-back').element() as HTMLElement).click()
const line = (of: { id: string }) =>
  document.querySelector<HTMLElement>(`nav [data-line="${of.id}"]`)!

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(414, 896))

describe('what keeps a claim from being filed', () => {
  it('says so by name of the stage where the stage is why, and offers no key', async () => {
    await show(`${mine}?open=${SERVICE.id}`, {
      entries: [],
      unread: [],
      gate: () => held('phase-closed'),
    })
    await expect.element(page.getByTestId('item-held')).toMatchTextContent('材料填报')
    await expect.element(page.getByTestId('file-claim')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('new-claim')).not.toBeInTheDocument()
  })

  it('says where nobody could review it, and leaves the question out of what may be begun', async () => {
    await show(`${mine}?open=${SERVICE.id}`, {
      gate: (of) =>
        of.id === SERVICE.id ? held('review-level-missing') : { state: 'available', reason: null },
    })
    await expect.element(page.getByTestId('item-held')).toMatchTextContent('批次管理员')
    await expect.element(page.getByTestId('file-claim')).not.toBeInTheDocument()
    await page
      .getByRole('navigation', { name: '申报目录' })
      .getByRole('button', { name: '全部申报' })
      .click()
    await page.getByTestId('new-claim').click()
    const choosing = page.getByRole('dialog', { name: '选择项目' })
    await expect.element(choosing.getByRole('button', { name: /学科竞赛/ })).toBeVisible()
    await expect.element(choosing.getByRole('button', { name: /志愿服务/ })).not.toBeInTheDocument()
  })

  it('says from when a question opens, and until when it is open', async () => {
    const only = { items: [{ id: SERVICE.id }], participantsLimited: false, includesReader: null }
    const stages = [
      stage('材料填报', 'current', ago(1), { submitting: true, scope: only }),
      stage('补充提交', 'future', at(2 * DAY), {
        submitting: true,
        scope: { ...only, items: [{ id: CULTURE.id }] },
      }),
      stage('审核', 'future', at(5 * DAY), { reviewing: true }),
    ]
    await show(`${mine}?open=${SERVICE.id}`, { stages })
    const needs = page.getByTestId('item-needs')
    await expect.element(needs.getByText('剩余时间')).toBeVisible()
    await expect.element(needs.getByText('开始提交')).not.toBeInTheDocument()
    // the next takes another question, and only from then
    await page
      .getByRole('navigation', { name: '申报目录' })
      .getByRole('button', { name: '校园文化活动' })
      .click()
    await expect.element(needs.getByText('开始提交')).toBeVisible()
    await expect.element(needs.getByText('剩余时间')).not.toBeInTheDocument()
    // and the stage left out has no more to come
    await page
      .getByRole('navigation', { name: '申报目录' })
      .getByRole('button', { name: '学科竞赛' })
      .click()
    await expect.element(needs.getByText('已截止')).toBeVisible()
  })

  it('follows a timetable that is changed while the page is open', async () => {
    let moved = false
    let wake = (_kind: string) => {}
    const { Queue, Stream } = await import('effect')
    await show(`${mine}?open=${SERVICE.id}`, {
      stubs: {
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              { ...STAGES[0]!, status: moved ? 'ended' : 'current' },
              { ...STAGES[1]!, status: moved ? 'current' : 'future' },
              ...STAGES.slice(2),
            ],
          }),
        watchBatch: () =>
          Effect.succeed(
            Stream.callback<{ kind: string }>((queue) =>
              Effect.sync(() => {
                wake = (kind) => void Queue.offerUnsafe(queue, { kind })
              }),
            ),
          ),
      },
    })
    const needs = page.getByTestId('item-needs')
    await expect.element(needs.getByText('剩余时间')).toBeVisible()
    moved = true
    wake('phase-changed')
    await expect.element(needs.getByText('已截止')).toBeVisible()
  })
})

describe('a question out of use', () => {
  const OLD = item(8, '学生干部任职', 1, { status: 'voided', voidReason: '已并入优秀学生干部' })
  const NEVER = item(9, '社会实践', 1, { status: 'voided', voidReason: '重复设置' })
  const decided = claim(20, OLD, '班长', 'approved')
  const ended = claim(21, OLD, '学习委员', 'voided')
  const items = [CONTEST, CULTURE, SERVICE, OLD, NEVER]

  it('is put away with what nobody files, and only for whoever filed on it', async () => {
    await show(`${mine}?open=${OLD.id}`, { items, entries: [decided, ended], unread: [] })
    await until(() => expect(line(OLD)).not.toBeNull())
    expect(line(OLD).textContent).toContain('已停用')
    expect(line(NEVER)).toBeNull()
    // what was decided on it stands, and counts for nothing
    expect(claims('settled')).toEqual([decided.id])
    expect(
      document.querySelector(`[data-part="settled"] [data-claim="${decided.id}"]`)?.textContent,
    ).toContain('不计入')
    await expect.element(page.getByTestId('file-claim')).not.toBeInTheDocument()
    await expect
      .element(page.getByTestId('item-needs').getByText('已并入优秀学生干部'))
      .toBeVisible()
  })

  it('shows the claims that went with it where there is nothing else', async () => {
    await show(`${mine}?open=${OLD.id}`, { items, entries: [ended], unread: [] })
    await expect.element(page.getByText('该项目已停用')).toBeVisible()
    expect(claims('gone')).toEqual([ended.id])
  })
})

describe('going through what is new', () => {
  const second = claim(8, CONTEST, '辩论赛', 'approved')
  const third = claim(9, CULTURE, '合唱比赛', 'approved')

  it('keeps the list as it was while each is opened and read', async () => {
    await show(`${mine}?fresh=1`, {
      entries: [...Object.values(CLAIMS), second, third],
      unread: [CLAIMS.settled.id, second.id, third.id],
    })
    await shown()
    const all = claims('settled')
    expect(all).toHaveLength(3)
    await page
      .elementLocator(
        document.querySelector(`[data-testid="mine-body"] [data-claim="${all[0]!}"]`)!,
      )
      .click()
    const sheet = page.getByTestId('claim-sheet')
    await expect.element(sheet.getByText('1 / 3', { exact: true })).toBeVisible()
    await sheet.getByRole('button', { name: '下一条' }).click()
    await expect.element(sheet.getByText('2 / 3', { exact: true })).toBeVisible()
    expect(claims('settled')).toEqual(all)
    await until(() =>
      expect(document.querySelectorAll('[data-testid="mine-body"] [data-fresh]')).toHaveLength(1),
    )
    // asked for again, it is what is new now
    await userEvent.keyboard('{Escape}')
    await expect.element(sheet).not.toBeInTheDocument()
    await page.getByTestId('fresh-only').click()
    await page.getByTestId('fresh-only').click()
    await until(() => expect(claims('settled')).toHaveLength(1))
  })

  it('keeps a claim that was ended in sight while its news is read', async () => {
    await show(mine, { unread: [CLAIMS.gone.id] })
    await shown()
    expect(claims('gone')).toEqual([CLAIMS.gone.id])
    await page
      .elementLocator(
        document.querySelector(`[data-testid="mine-body"] [data-claim="${CLAIMS.gone.id}"]`)!,
      )
      .click()
    await expect.element(page.getByTestId('claim-sheet')).toBeVisible()
    await until(() =>
      expect(document.querySelector('[data-testid="mine-body"] [data-fresh]')).toBeNull(),
    )
    expect(claims('gone')).toEqual([CLAIMS.gone.id])
  })
})

describe('an address that names a claim being written', () => {
  it('opens its form under whatever question it was filed', async () => {
    await show(`${mine}?open=${CONTEST.id}&entry=${CLAIMS.draft.id}`)
    await expect
      .element(page.getByLabelText('活动名称', { exact: false }))
      .toHaveValue('图书馆整理')
  })

  it('opens the form of a new one', async () => {
    await show(`${mine}?open=${CONTEST.id}&entry=new`)
    await expect.element(page.getByLabelText('活动名称', { exact: false })).toHaveValue('')
  })

  it('opens no form for one that is not there, and says so', async () => {
    await show(`${mine}?entry=${id('e0', 99)}`)
    await expect.element(page.getByTestId('claim-missing')).toBeVisible()
    await expect.element(page.getByLabelText('活动名称', { exact: false })).not.toBeInTheDocument()
  })
})

describe('what could not be read', () => {
  const failure = () => document.querySelector('[data-slot="resource-state"]')
  const retries = () =>
    document.querySelectorAll('[data-slot="resource-state-actions"] button').length

  it.each([
    ['SERVICE_UNAVAILABLE', 'unavailable', 1],
    ['ACCESS_DENIED', 'denied', 0],
  ] as const)('says what kept the page: %s', async (code, kind, offered) => {
    await show(mine, { stubs: { listItems: () => Effect.fail(apiError(code)) } })
    await until(() => expect(failure()?.getAttribute('data-state')).toBe(kind))
    expect(retries()).toBe(offered)
    expect(failure()!.querySelector('h2')).not.toBeNull()
    expect(document.querySelector('[data-testid="mine-body"]')).toBeNull()
  })

  it('says inside its drawer that a claim’s account is not there, with nothing to try again', async () => {
    await show(`${mine}?detail=${CLAIMS.review.id}`, {
      stubs: { getEntryHistory: () => Effect.fail(apiError('ASSESSMENT_ENTRY_NOT_FOUND')) },
    })
    await until(() =>
      expect(
        document
          .querySelector('[data-testid="claim-sheet"] [data-slot="resource-state"]')
          ?.getAttribute('data-state'),
      ).toBe('missing'),
    )
    expect(retries()).toBe(0)
  })

  it('stands its skeleton where the page is about to be', async () => {
    const boxes = () =>
      ['folio-contents', 'folio-sheet'].map((slot) => {
        const box = document.querySelector(`[data-slot="${slot}"]`)!.getBoundingClientRect()
        return [box.left, box.top, box.width, box.height].map(Math.round)
      })
    let answer = () => {}
    const answered = new Promise<void>((done) => {
      answer = done
    })
    await show(mine, {
      stubs: {
        listItems: () =>
          Effect.promise(() => answered).pipe(
            Effect.as({ items: [CONTEST, CULTURE, SERVICE], capabilities: { canManage: false } }),
          ),
      },
    })
    await until(() =>
      expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(5),
    )
    const before = boxes()
    answer()
    await shown()
    expect(boxes()).toEqual(before)
  })
})

describe('a question opened in the hand', () => {
  const MANY = Array.from({ length: 30 }, (_, n) => item(40 + n, `题目 ${String(n + 1)}`, 1))
  const scroller = () => scrollerIn(page.getByTestId('page-shell').element())
  const list = () => show(`${mine}?face=items`, { items: MANY, entries: [], unread: [] })
  const heading = () => page.getByRole('heading', { level: 1 })
  beforeEach(() => page.viewport(390, 844))

  it('starts at its name, and gives the list back where it was left', async () => {
    await list()
    const pressed = MANY[19]!
    await until(() => expect(line(pressed)).not.toBeNull())
    line(pressed).scrollIntoView({ block: 'center' })
    await until(() => expect(scroller().scrollTop).toBeGreaterThan(200))
    const was = scroller().scrollTop
    line(pressed).click()
    await expect.element(heading()).toHaveTextContent('题目 20')
    expect(scroller().scrollTop).toBe(0)
    expect(document.activeElement?.textContent).toBe('题目 20')

    await page.getByRole('button', { name: '按项目' }).click()
    await until(() => expect(document.activeElement).toBe(line(pressed)))
    expect(Math.abs(scroller().scrollTop - was)).toBeLessThan(4)
  })

  it('is one step to come back from, by its own key or the phone’s', async () => {
    await list()
    const up = () => page.getByRole('button', { name: '按项目' }).click()
    for (const leave of [up, async () => back()]) {
      await until(() => expect(line(MANY[2]!)).not.toBeNull())
      line(MANY[2]!).click()
      await expect.element(heading()).toHaveTextContent('题目 3')
      await leave()
      await until(() => expect(addressNow()).toBe(`${mine}?face=items`))
    }
  })

  it('gives way to the list in its place where a link opened it, on its own line', async () => {
    await show(`${mine}?open=${MANY[24]!.id}`, { items: MANY, entries: [], unread: [] })
    await expect.element(heading()).toHaveTextContent('题目 25')
    await page.getByRole('button', { name: '按项目' }).click()
    await until(() => expect(document.activeElement).toBe(line(MANY[24]!)))
    const seen = line(MANY[24]!).getBoundingClientRect()
    expect(seen.top).toBeGreaterThanOrEqual(0)
    expect(seen.bottom).toBeLessThanOrEqual(844)
    // nothing behind it to come back to
    back()
    await new Promise((settle) => setTimeout(settle, 100))
    expect(addressNow()).toBe(`${mine}?face=items`)
  })

  it('keeps the way to file at the foot of the screen, however little there is to read', async () => {
    await show(`${mine}?open=${MANY[0]!.id}`, { items: MANY, entries: [], unread: [] })
    const key = page.getByTestId('file-claim')
    await expect.element(key).toBeVisible()
    const box = key.element().getBoundingClientRect()
    expect(844 - box.bottom).toBeLessThan(24)
    expect(box.height).toBeGreaterThanOrEqual(44)
  })
})

it('never separates anything with a middle dot', async () => {
  for (const address of [mine, `${mine}?open=${CONTEST.id}`, `${mine}?open=log`]) {
    const { unmount } = await show(address, {
      news: [row(1, 'review-approved', CLAIMS.settled, CONTEST)],
    })
    await until(() => expect(document.querySelector('[data-testid="mine-body"]')).not.toBeNull())
    expect(document.body.textContent).not.toMatch(/·/)
    await unmount()
  }
  expect(batch().status).toBe('active')
})
