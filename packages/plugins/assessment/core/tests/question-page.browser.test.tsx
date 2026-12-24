import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { renderHook } from 'vitest-browser-react'
import { Effect } from 'effect'
import { useAssistant } from '@qualy/web-runtime'
import { PendingList } from '../src/client/items/editor/PendingList.tsx'
import type { EditorProblem } from '../src/client/items/editor/draft/problem.ts'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import {
  ITEM_ID,
  OTHER_ID,
  PAPER_ID,
  SECTION_ID,
  backButton,
  composeQuestion,
  editor,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  paper,
  partKey,
} from './support/question-page.tsx'

const THIRD_ID = '66666666-6666-4666-8666-6666666666e2'

/** one section and three questions in it, and the last of them not in use yet */
const round = {
  groups: [
    paper,
    { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学生工作', cap: '10' },
  ],
  items: [
    { ...officerWithAppeals(), scoreGroupId: SECTION_ID },
    {
      ...officerWithAppeals(),
      id: OTHER_ID,
      title: '志愿服务',
      scoreGroupId: SECTION_ID,
      sortOrder: 1,
    },
    {
      ...officerWithAppeals(),
      id: THIRD_ID,
      title: '学科竞赛',
      scoreGroupId: SECTION_ID,
      sortOrder: 2,
      status: 'draft',
    },
  ],
}

const bar = () => page.getByTestId('question-bar')
const list = () => page.getByTestId('question-list')
/** a question's row on the list beside the open one, which says after its name how it stands */
const listed = (title: string) => list().getByRole('button', { name: new RegExp(`^${title}`) })
const box = (testId: string) => page.getByTestId(testId).element().getBoundingClientRect()
/** what the form scrolls in */
const portOf = () => {
  let node = page.getByTestId('question-form').element().parentElement!
  while (!/auto|scroll/.test(getComputedStyle(node).overflowY)) node = node.parentElement!
  return node
}

/** the part the list says is being read */
const partRead = () =>
  document
    .querySelector('[data-testid="question-part"][aria-current="location"]')
    ?.getAttribute('data-part')
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(() => page.viewport(1280, 800))

describe('the bar over a question', () => {
  it('offers to publish one not in use yet, and to save it once it has changes', async () => {
    await open({ ...round, question: THIRD_ID })
    await expect.element(bar()).toHaveAttribute('data-standing', 'draft')
    await expect.element(page.getByTestId('item-publish')).toHaveTextContent('发布')
    expect(page.getByTestId('item-save').elements()).toHaveLength(0)
    await nameBox().fill('学科竞赛（改）')
    await expect.element(page.getByTestId('item-publish')).toHaveTextContent('保存并发布')
    await expect.element(page.getByTestId('item-save')).toHaveTextContent('保存')
    // the bar calls it what the form does, as it is typed
    await expect
      .element(bar().getByRole('heading', { level: 1 }))
      .toHaveTextContent('学科竞赛（改）')
  })

  it('reads one withdrawn, and offers to bring it back', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({
      items: [{ ...officerItem(), status: 'voided', voidReason: '不再计分' }],
      question: ITEM_ID,
      status: 'active',
      statuses,
    })
    await expect.element(bar()).toHaveAttribute('data-standing', 'voided')
    await expect.element(nameBox()).toBeDisabled()
    // nothing is still to be set in something nobody can set
    expect(page.getByTestId('pending-trigger').elements()).toHaveLength(0)
    expect(page.getByTestId('item-save').elements()).toHaveLength(0)
    await page.getByTestId('item-restore').click()
    await expect.element(bar()).toHaveAttribute('data-standing', 'active')
    expect(statuses).toEqual([{ itemId: ITEM_ID, status: 'active' }])
    await expect.element(nameBox()).toBeEnabled()
  })

  it('reads a closed round, with nothing to press', async () => {
    await open({ ...round, question: ITEM_ID, status: 'archived' })
    await expect.element(nameBox()).toBeDisabled()
    for (const id of ['item-save', 'item-publish', 'item-restore', 'pending-trigger']) {
      expect(page.getByTestId(id).elements()).toHaveLength(0)
    }
    expect(page.getByRole('button', { name: '更多操作' }).elements()).toHaveLength(0)
    expect(list().getByRole('button', { name: '新建项目' }).elements()).toHaveLength(0)
    // and one is still a press away from the next
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
  })

  // A round nobody has been let into yet keeps no record of its questions:
  // the server refuses to withdraw one there, and deletes it.
  it('deletes a question of a round that has not started, and goes back to the structure', async () => {
    const removed: string[] = []
    await open({ ...round, question: ITEM_ID, removed, slowReads: 40 })
    await page.getByRole('button', { name: '更多操作' }).click()
    await expect.element(page.getByRole('menuitem', { name: '删除' })).toBeVisible()
    expect(page.getByRole('menuitem', { name: '停用' }).elements()).toHaveLength(0)
    await page.getByRole('menuitem', { name: '删除' }).click()
    // the way back does not lead past a screen saying the question is missing
    const said: string[] = []
    const watching = new MutationObserver(() => {
      if (document.querySelector('[data-testid="question-missing"]') !== null) said.push('missing')
    })
    watching.observe(document.body, { childList: true, subtree: true })
    await page.getByRole('alertdialog').getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(addressNow()).not.toContain('question='))
    await expect.element(editor()).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '志愿服务', exact: true })).toBeVisible()
    watching.disconnect()
    expect(said).toEqual([])
    expect(removed).toEqual([ITEM_ID])
  })

  it('withdraws a question of a running round, with a reason, and stays on it', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({ ...round, question: ITEM_ID, status: 'active', statuses })
    await page.getByRole('button', { name: '更多操作' }).click()
    await expect.element(page.getByRole('menuitem', { name: '停用' })).toBeVisible()
    expect(page.getByRole('menuitem', { name: '删除' }).elements()).toHaveLength(0)
    await page.getByRole('menuitem', { name: '停用' }).click()
    const asked = page.getByRole('dialog')
    await expect.element(asked.getByRole('button', { name: '停用' })).toBeDisabled()
    await asked.getByRole('textbox', { name: '原因' }).fill('不再计分')
    await asked.getByRole('button', { name: '停用' }).click()
    await expect.element(bar()).toHaveAttribute('data-standing', 'voided')
    expect(statuses).toEqual([{ itemId: ITEM_ID, status: 'voided' }])
    expect(addressNow()).toContain(`question=${ITEM_ID}`)
  })

  // Publishing twenty questions one after another is a morning's work at the
  // start of a round: the way on is on the same line as the key just pressed.
  it('leads from a finished question to the next one not in use', async () => {
    await open({ ...round, question: ITEM_ID })
    await page.getByRole('button', { name: '下一个未发布项目' }).click()
    await expect.element(nameBox()).toHaveValue('学科竞赛')
    expect(page.getByRole('button', { name: '下一个未发布项目' }).elements()).toHaveLength(0)
    await page.getByTestId('item-publish').click()
    await expect.element(bar()).toHaveAttribute('data-standing', 'active')
    expect(page.getByRole('button', { name: '下一个未发布项目' }).elements()).toHaveLength(0)
  })
})

describe('the round beside the question', () => {
  it('reads as the structure does, says which are in use, and marks the open one', async () => {
    await open({ ...round, question: ITEM_ID })
    const rows = page.getByTestId('question-list-row')
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(3))
    expect(rows.elements().map((row) => row.getAttribute('data-status'))).toEqual([
      'active',
      'active',
      'draft',
    ])
    await expect.element(page.getByTestId('question-list-group')).toMatchTextContent('学生工作')
    await expect.element(page.getByTestId('question-list-group')).toMatchTextContent('上限 10')
    await expect.element(listed('学生干部任职')).toHaveAttribute('aria-current', 'true')

    await page.getByRole('radio', { name: '未发布 1' }).click()
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(1))
    await expect.element(listed('学科竞赛')).toBeVisible()
    // the section it is in stays over it
    await expect.element(page.getByTestId('question-list-group')).toBeVisible()
    await page.getByRole('radio', { name: '全部 3' }).click()

    await list().getByRole('searchbox', { name: '搜索项目' }).fill('志愿')
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(1))
    await listed('志愿服务').click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
    expect(addressNow()).toContain(`question=${OTHER_ID}`)
  })

  it('goes to either side by a press, and stops at the ends', async () => {
    await open({ ...round, question: ITEM_ID })
    const keys = page.getByTestId('question-neighbors')
    await expect.element(keys).toHaveAttribute('data-position', '1')
    await expect.element(keys).toMatchTextContent('1 / 3')
    const previous = page.getByRole('button', { name: '上一个项目' })
    const next = page.getByRole('button', { name: '下一个项目' })
    await expect.element(previous).toBeDisabled()
    await next.click()
    await next.click()
    await expect.element(nameBox()).toHaveValue('学科竞赛')
    await expect.element(next).toBeDisabled()
    await previous.click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
  })

  it('adds a question to the section being worked in', async () => {
    const saved: { scoreGroupId?: string }[] = []
    await open({ ...round, question: OTHER_ID, saved: saved as never })
    await list().getByRole('button', { name: '新建项目' }).click()
    await expect.element(bar()).toHaveAttribute('data-standing', 'new')
    await expect.element(page.getByTestId('item-version')).toHaveTextContent('尚未保存')
    await expect
      .element(page.getByRole('combobox', { name: '所属分组' }))
      .toHaveTextContent('学生工作')
    // it is on the list from the first moment, and goes by the name being typed
    await nameBox().fill('班级荣誉')
    await expect.element(listed('班级荣誉')).toHaveAttribute('aria-current', 'true')
    await expect.element(page.getByTestId('question-neighbors')).toMatchTextContent('4 / 4')
  })

  it('says which question is open to whatever stands beside it, once there is one', async () => {
    const { result } = await renderHook(() => useAssistant().location)
    await open({ ...round, question: OTHER_ID })
    const said = { type: 'assessment-item', id: OTHER_ID, name: '志愿服务', version: '1' }
    await vi.waitFor(() => expect(result.current).toEqual({ ...said, unsaved: false }))
    await nameBox().fill('志愿服务时长')
    await vi.waitFor(() => expect(result.current).toEqual({ ...said, unsaved: true }))
    // one never saved is nothing anybody else could look up
    await list().getByRole('button', { name: '新建项目' }).click()
    await vi.waitFor(() => expect(result.current).toBeUndefined())
  })

  it('goes to a part of the form when it is pressed, and says which one is being read', async () => {
    await page.viewport(1280, 480)
    await open({ ...round, question: ITEM_ID, inShell: true })
    await expect.element(await partKey('basics')).toHaveAttribute('aria-current', 'location')
    const port = portOf()
    // the last part never reaches the top of a form that ends there, and is
    // still the one that was asked for
    await (await partKey('escalation')).click()
    await expect.element(await partKey('escalation')).toHaveAttribute('aria-current', 'location')
    await (await partKey('form')).click()
    await expect.element(await partKey('form')).toHaveAttribute('aria-current', 'location')
    const part = port.querySelector<HTMLElement>('[data-area="form"]')!
    await vi.waitFor(() =>
      expect(
        Math.abs(part.getBoundingClientRect().top - port.getBoundingClientRect().top - 16),
      ).toBeLessThanOrEqual(2),
    )
    // read by the wheel, the mark goes with it
    await vi.waitFor(() => {
      port.scrollTop = 0
      port.dispatchEvent(new Event('scroll'))
      expect(partRead()).toBe('basics')
    })
  })

  it('opens at the part an address names, in the words older addresses used too', async () => {
    await open({ ...round, question: ITEM_ID, panel: 'rules', inShell: true })
    await expect.element(await partKey('review')).toHaveAttribute('aria-current', 'location')
    expect(portOf().scrollTop).toBeGreaterThan(0)
  })

  // In a window this tall the part cannot reach the top, so where it stands
  // says nothing of its being the one that was asked for; and the form still
  // grows once it is there, which the page hears of as a scroll of its own.
  it('stays on the part it opened at until the reader moves on', async () => {
    await page.viewport(1280, 1000)
    await open({ ...round, question: ITEM_ID, panel: 'rules', inShell: true })
    await expect.element(await partKey('review')).toBeInTheDocument()
    const port = portOf()
    await vi.waitFor(() => expect(port.scrollTop).toBeGreaterThan(0))
    const part = port.querySelector<HTMLElement>('[data-area="review"]')!
    expect(part.getBoundingClientRect().top - port.getBoundingClientRect().top).toBeGreaterThan(100)
    // heard of late, as a page with much to do hears of it
    await wait(200)
    port.dispatchEvent(new Event('scroll'))
    await wait(50)
    expect(partRead()).toBe('review')
    // It grows above the part and below it. Chromium then scrolls the form
    // along by itself, to keep in place what is on the screen.
    const grow = (area: string) => {
      port.querySelector<HTMLElement>(`[data-area="${area}"]`)!.style.paddingBottom = '40px'
    }
    const before = port.scrollHeight
    grow('basics')
    grow('review')
    // asked at once, so that the form is laid out before a frame is drawn
    expect(port.scrollHeight).toBeGreaterThan(before)
    await wait(100)
    port.dispatchEvent(new Event('scroll'))
    await wait(50)
    expect(partRead()).toBe('review')
    // one step of the reader's own is enough, right after it grew
    port.scrollTop = 0
    await vi.waitFor(() => expect(partRead()).toBe('basics'))
  })

  it('marks the parts that still want something, and what is set wrongly apart from it', async () => {
    await composeQuestion()
    await expect.element(await partKey('basics')).toHaveAttribute('data-tone', 'pending')
    await expect.element(await partKey('scoring')).toHaveAttribute('data-tone', 'pending')
    await nameBox().fill('志愿服务')
    await expect.element(await partKey('basics')).toHaveAttribute('data-tone', 'ok')
    // what a record is worth is not assumed: it waits like anything else unset
    const amount = page.getByRole('textbox', { name: '每条', exact: true })
    await expect.element(amount).toHaveValue('')
    await expect
      .element(page.getByTestId('item-ceiling'))
      .toHaveAttribute('data-ceiling', 'unknown')
    await amount.fill('两分')
    await expect.element(await partKey('scoring')).toHaveAttribute('data-tone', 'error')
    await amount.fill('2')
    await expect.element(await partKey('scoring')).toHaveAttribute('data-tone', 'ok')
    await expect.element(page.getByTestId('item-ceiling')).toHaveAttribute('data-ceiling', '2')
  })

  it('says a question that is not there is not there, and keeps the list beside it', async () => {
    await open({ ...round, question: '99999999-9999-4999-8999-999999999999' })
    await expect.element(page.getByTestId('question-missing')).toMatchTextContent('项目不存在')
    await listed('志愿服务').click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
  })
})

describe('the room a question has', () => {
  it('gives the list the place the rail had, and the form everything from the bar down', async () => {
    await page.viewport(1440, 900)
    await open({ ...round, question: ITEM_ID, inShell: true })
    await expect.element(nameBox()).toBeVisible()
    await vi.waitFor(() => expect(box('question-column').left).toBeLessThanOrEqual(1))
    const column = box('question-column')
    const over = box('question-bar')
    expect(column.width).toBeCloseTo(280, 0)
    expect(over.left).toBeCloseTo(column.right, 0)
    expect(over.right).toBeCloseTo(1440, 0)
    expect(over.height).toBe(48)
    // the form scrolls inside the screen; the page itself has nowhere to go
    expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(900)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1440)
    // back on the structure the rail is back too
    await backButton().click()
    await expect.element(page.getByRole('link', { name: '人员权限' })).toBeVisible()
  })

  it('opens the list over the form where there is no column for it', async () => {
    await page.viewport(820, 1000)
    await open({ ...round, question: ITEM_ID, inShell: true })
    await expect.element(nameBox()).toBeVisible()
    expect(page.getByTestId('question-column').elements()).toHaveLength(0)
    const way = page.getByTestId('question-list-open')
    await expect.element(way).toHaveTextContent('1 / 3')
    await way.click()
    const sheet = page.getByTestId('question-list-sheet')
    await expect.element(sheet).toBeVisible()
    await sheet.getByRole('button', { name: /^志愿服务/ }).click()
    await expect.element(sheet).not.toBeInTheDocument()
    await expect.element(nameBox()).toHaveValue('志愿服务')
    await expect.element(way).toHaveTextContent('2 / 3')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(820)
  })

  it('keeps one key and the way back on a phone, with the other key in the menu', async () => {
    await page.viewport(390, 844)
    const saved: unknown[] = []
    await open({ ...round, question: THIRD_ID, inShell: true, saved: saved as never })
    await expect.element(nameBox()).toBeVisible()
    await expect.element(backButton()).toBeVisible()
    await nameBox().fill('学科竞赛（改）')
    await expect.element(page.getByTestId('item-publish')).toBeVisible()
    for (const one of bar().element().querySelectorAll<HTMLElement>('button')) {
      const at = one.getBoundingClientRect()
      if (at.width === 0) continue
      expect(at.right).toBeLessThanOrEqual(390)
      expect(at.left).toBeGreaterThanOrEqual(0)
    }
    await page.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '保存', exact: true }).click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    await expect.element(bar()).toHaveAttribute('data-standing', 'draft')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })

  // The page is drawn before the round is read, and the same things stand in
  // the same places once it has been.
  it('stands where it will while the round is read', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await open({
      ...round,
      question: ITEM_ID,
      optionsRead: () => Effect.promise(() => held).pipe(Effect.as({ orgTypes: [], roles: [] })),
    })
    await expect.element(page.getByTestId('question-skeleton')).toBeInTheDocument()
    const columnBefore = box('question-column')
    const outline = page.getByTestId('question-skeleton').element().firstElementChild!
    const barBefore = outline.getBoundingClientRect()
    release()
    await expect.element(nameBox()).toBeVisible()
    const columnAfter = box('question-column')
    expect(columnAfter.left).toBe(columnBefore.left)
    expect(columnAfter.width).toBe(columnBefore.width)
    const barAfter = box('question-bar')
    expect(barAfter.top).toBe(barBefore.top)
    expect(barAfter.left).toBe(barBefore.left)
    expect(barAfter.height).toBe(barBefore.height)
  })

  it.each([
    { width: 1280, height: 390 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ])('keeps 40 long problems reachable at $width by $height', async ({ width, height }) => {
    await page.viewport(width, height)
    const problems: EditorProblem[] = Array.from({ length: 40 }, (_, index) => ({
      block: 'review',
      code: 'stage-unnamed',
      tone: 'error',
      subject: `Review stage ${index + 1} for scholarship evidence requiring faculty confirmation`,
    }))
    const visited: EditorProblem[] = []
    await renderScreen({
      locale: 'en-US',
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      route: '/',
      routes: [
        {
          path: '/',
          element: (
            <div style={{ display: 'flex', height: 48, justifyContent: 'flex-end' }}>
              <PendingList
                problems={problems}
                failed="save"
                onGo={(problem) => visited.push(problem)}
              />
            </div>
          ),
        },
      ],
    })
    const trigger = page.getByTestId('pending-trigger')
    await expect.element(trigger).toBeVisible()
    await trigger.click()
    const pending = page.getByTestId('pending-list')
    await expect.element(pending).toBeVisible()
    const panel = page.getByRole('dialog').element()
    await expect.poll(() => getComputedStyle(panel).opacity).toBe('1')
    const at = panel.getBoundingClientRect()
    expect(at.left).toBeGreaterThanOrEqual(0)
    expect(at.top).toBeGreaterThanOrEqual(0)
    expect(at.right).toBeLessThanOrEqual(width)
    expect(at.bottom).toBeLessThanOrEqual(height)
    const inside = pending.element()
    expect(inside.scrollHeight).toBeGreaterThan(inside.clientHeight)
    expect(inside.scrollWidth).toBeLessThanOrEqual(inside.clientWidth)
    // closed from the keyboard, the reader is back on the key
    await userEvent.keyboard('{Escape}')
    await expect.element(pending).not.toBeInTheDocument()
    await expect.poll(() => document.activeElement).toBe(trigger.element())
    await trigger.click()
    await page.getByTestId('pending-row').last().click()
    expect(visited).toEqual([problems.at(-1)])
  })
})
