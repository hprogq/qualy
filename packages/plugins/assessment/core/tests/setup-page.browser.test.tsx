import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { useUnsaved } from '@qualy/web-runtime'
import { addressNow } from './support/screen.tsx'
import {
  amountBox,
  compose,
  ITEM_ID,
  nameBox,
  NEW,
  officerItem,
  officerWithAppeals,
  open,
  OTHER_ID,
  paper,
  PAPER_ID,
  participant,
  pick,
  railKey,
  saveKey,
  SECTION_ID,
  sheet,
  standing,
  stoppedAt,
  turnTo,
} from './support/question-page.tsx'

// The pages one question is set up on: which there are, what each says of the
// question at present, and what may be done with it from any of them.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

const groups = [
  { ...paper, cap: '100' },
  { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学生工作', cap: '10' },
]
const setUp = (had: Parameters<typeof open>[0] = {}) =>
  open({
    items: [{ ...officerWithAppeals(), scoreGroupId: SECTION_ID }],
    groups,
    question: ITEM_ID,
    panel: 'basics',
    ...had,
  })
/** what the rail says under the name of a page */
const says = (panel: string) =>
  document.querySelector(`[data-rail-entry="${panel}"] [data-rail-under]`)?.textContent
const menu = () => page.getByRole('button', { name: '更多操作' })

describe('the pages of a question', () => {
  it('stand in a rail that says what each is set to, and are led to from there', async () => {
    await setUp()
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'basics')
    await vi.waitFor(() =>
      expect(['basics', 'scoring', 'fields', 'review', 'versions'].map(says)).toEqual([
        '参评人申报，审核后生效',
        '每条 2 分，计入学生工作',
        '1 个申报字段',
        '班委初审',
        // the year is said once it is over
        expect.stringMatching(/^第 1 版，(2026年)?2月1日$/),
      ]),
    )
    await expect.element(standing()).toHaveTextContent('已发布第 1 版')
    await turnTo('review')
    expect(addressNow()).toContain('panel=review')
    await expect.element(page.getByRole('heading', { name: '审核流程', level: 1 })).toBeVisible()
    // and back to the question itself, where it is read
    await page.getByTestId('setup-back').click()
    await expect.element(page.getByTestId('question-body')).toBeVisible()
    expect(addressNow()).not.toContain('panel=')
  })

  it('have only what is drawn on them move as they are gone to, and never their words', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const began: Element[] = []
    const hear = (event: AnimationEvent) => began.push(event.target as Element)
    /** what has begun to move since it was last asked for */
    const moved = async () => {
      // longer than the last piece of a ring waits for its turn
      await new Promise((resolve) => setTimeout(resolve, 600))
      const names = began
        .splice(0)
        .map((one) =>
          one.closest('svg') === null ? (one.getAttribute('data-slot') ?? one.outerHTML) : 'drawn',
        )
      return [...new Set(names)]
    }
    await setUp()
    await moved()
    document.addEventListener('animationstart', hear, true)
    try {
      // the ring of the groups is inked round
      await turnTo('scoring')
      expect(await moved()).toEqual(['drawn'])
      // the preview opens by itself, as it does for whoever opens it
      await turnTo('review')
      expect(await moved()).toEqual(['side-sheet'])
      await turnTo('versions')
      expect(await moved()).toEqual([])
      // and back on the question all of it is simply there, its contents too
      await page.getByTestId('setup-back').click()
      await expect.element(page.getByTestId('question-body')).toBeVisible()
      expect(await moved()).toEqual([])
    } finally {
      document.removeEventListener('animationstart', hear, true)
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('are opened by an address, in the words older ones used too', async () => {
    await setUp({ panel: 'rules' })
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'review')
  })

  it('say there is no such question where an address names none, with the way to the others', async () => {
    await setUp({ question: '99999999-9999-4999-8999-999999999999' })
    await expect.element(page.getByText('项目不存在', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: '返回项目配置' }).click()
    await expect.element(page.getByTestId('paper-table')).toBeVisible()
  })

  it('fold to their signs, and stay folded for this reader', async () => {
    await setUp()
    await expect.poll(() => says('basics')).toBe('参评人申报，审核后生效')
    const wide = () => railKey('basics').element().getBoundingClientRect().width
    const before = wide()
    const key = page.getByRole('button', { name: '收起或展开侧边栏' })
    const middle = (thing: Element) => {
      const { left, width } = thing.getBoundingClientRect()
      return left + width / 2
    }
    /** how far the sign of the key stands from the line of the others */
    const off = () =>
      Math.abs(
        middle(key.element().querySelector('svg')!) -
          middle(railKey('basics').element().querySelector('svg')!),
      )
    expect(off()).toBeLessThan(0.6)
    await key.click()
    await vi.waitFor(() => expect(wide()).toBeLessThan(before / 2))
    expect(off()).toBeLessThan(0.6)
    await turnTo('fields')
    expect(wide()).toBeLessThan(before / 2)
    // folded for want of room, there is nothing for a reader to unfold
    await page.viewport(900, 860)
    await expect.poll(() => key.elements().length).toBe(0)
  })

  it('scroll where there is no height for all of them, over the key that folds them', async () => {
    await setUp()
    const key = page.getByRole('button', { name: '收起或展开侧边栏' })
    await expect.element(key).toBeVisible()
    // as low as the shell has it in a low window
    const frame = key.element().closest('aside')!.parentElement!
    frame.style.height = '420px'
    const at = (thing: Element) => thing.getBoundingClientRect()
    expect(at(key.element()).bottom).toBeLessThanOrEqual(at(frame).bottom)
    const last = railKey('versions').element()
    expect(at(last).bottom).toBeGreaterThan(at(key.element()).top)
    const list = last.closest('nav')!
    // it is held at the page that is open for the moment it comes in
    await expect.poll(() => getComputedStyle(list).scrollSnapType).toBe('none')
    list.scrollTop = 1000
    expect(at(last).bottom).toBeLessThanOrEqual(at(key.element()).top)
  })

  it('let whatever stands beside them know which question holds changes', async () => {
    const Beside = () => (
      <output data-testid="held">
        {useUnsaved()
          .map(({ id }) => id)
          .join()}
      </output>
    )
    await setUp({ beside: <Beside /> })
    const held = page.getByTestId('held')
    await expect.element(held).toHaveTextContent('')
    await nameBox().fill('学生干部任职时长')
    await expect.element(held).toHaveTextContent(ITEM_ID)
  })
})

describe('a question that was started a moment ago', () => {
  it('begins at its name, in the group it is made in, with nothing said against it yet', async () => {
    await compose({ groups, group: SECTION_ID })
    await expect.element(nameBox()).toHaveFocus()
    await expect.element(standing()).toHaveAttribute('data-standing', 'new')
    await expect.element(page.getByRole('radio', { name: /审核后生效/ })).toBeChecked()
    await expect.element(page.getByRole('checkbox', { name: /参评人申报/ })).toBeChecked()
    expect(page.getByRole('alert').elements()).toHaveLength(0)
    // each page says what it still wants, and none of it is assumed
    await vi.waitFor(() => expect(says('basics')).toBe('未填写项目名称'))
    expect([says('scoring'), says('review')]).toEqual(['未填写分值', '未设置审核环节'])
    await turnTo('scoring')
    await expect.element(amountBox()).toHaveValue('')
    await expect.element(page.getByRole('radio', { name: /学生工作/ })).toBeChecked()
    await turnTo('versions')
    await expect.element(page.getByRole('heading', { name: '尚无版本' })).toBeVisible()
  })

  it('says what keeps it from being saved once somebody tries, and leads to each', async () => {
    await compose({ groups, group: SECTION_ID })
    await saveKey().click()
    const stop = page.getByTestId('setup-stopped')
    await expect.element(stop).toBeVisible()
    expect(stoppedAt()).toEqual(['basics', 'scoring', 'review'])
    await page.getByTestId('setup-owes-scoring').click()
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'scoring')
    // it stays until everything on it is seen to, and what is done is off it
    await amountBox().fill('2')
    await vi.waitFor(() => expect(stoppedAt()).toEqual(['basics', 'review']))
    await vi.waitFor(() => expect(says('scoring')).toBe('每条 2 分，计入学生工作'))
    // what is wanting of a page is said where it stands from then on
    await turnTo('basics')
    await expect.element(nameBox()).toHaveAttribute('aria-invalid', 'true')
    await nameBox().fill('志愿服务')
    await expect.element(nameBox()).not.toHaveAttribute('aria-invalid')
  })

  it('may be handled in three ways and filed by two doors, one of which is open at least', async () => {
    await compose()
    await pick('participant')
    await expect.element(page.getByTestId('setup-doors-owe')).toBeVisible()
    await saveKey().click()
    expect(stoppedAt()).toContain('basics')
    await pick('administrative')
    await expect.element(page.getByTestId('setup-doors-owe')).not.toBeInTheDocument()
    // what only staff record goes without a first review, and is appealed against
    await turnTo('review')
    await expect.element(page.getByTestId('way-normal')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('way-escalation')).toBeVisible()
    await turnTo('basics')
    await pick('automatic')
    await expect.element(page.getByTestId('setup-doors')).not.toBeInTheDocument()
    await turnTo('review')
    await expect.element(sheet()).toMatchTextContent(/自动计分/)
    await page.getByRole('button', { name: '改为审核后生效' }).click()
    await expect.element(page.getByTestId('way-escalation')).toBeVisible()
  })
})

describe('what may be done with a question from its pages', () => {
  it('is saved, or put to use, by keys that say which', async () => {
    await setUp({ items: [{ ...officerWithAppeals(), status: 'draft' }] })
    await expect.element(standing()).toHaveAttribute('data-standing', 'draft')
    await expect.element(saveKey()).toBeDisabled()
    await expect.element(page.getByTestId('setup-publish')).toBeEnabled()
    await nameBox().fill('学生干部任职（改）')
    await expect.element(saveKey()).toBeEnabled()
    await expect.element(page.getByText('未保存', { exact: true })).toBeVisible()
  })

  it('is only read where it is out of use, and is brought back from there', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await setUp({
      items: [{ ...officerItem(), status: 'voided', voidReason: '不再计分' }],
      status: 'active',
      statuses,
    })
    await expect.element(standing()).toHaveAttribute('data-standing', 'voided')
    await expect.element(nameBox()).toBeDisabled()
    await expect.element(page.getByTestId('question-stopped')).toMatchTextContent(/不再计分/)
    expect(saveKey().elements()).toHaveLength(0)
    await turnTo('review')
    expect(page.getByTestId('step-add-normal').elements()).toHaveLength(0)
    await page.getByTestId('setup-restore').click()
    await page.getByTestId('confirm-accept').click()
    await expect.element(standing()).toHaveAttribute('data-standing', 'active')
    expect(statuses).toEqual([{ itemId: ITEM_ID, status: 'active' }])
    await turnTo('basics')
    await expect.element(nameBox()).toBeEnabled()
  })

  it('is only read in a round that is over, with nothing to press', async () => {
    await setUp({ status: 'archived' })
    await expect.element(nameBox()).toBeDisabled()
    for (const id of ['setup-save', 'setup-publish', 'setup-restore'])
      expect(page.getByTestId(id).elements()).toHaveLength(0)
    expect(menu().elements()).toHaveLength(0)
  })

  it('is taken away from a round that has not begun, and the reader is back among the others', async () => {
    const removed: string[] = []
    const other = { ...officerWithAppeals(), id: OTHER_ID, title: '志愿服务' }
    await setUp({ items: [officerWithAppeals(), other], removed, slowReads: 40 })
    await menu().click()
    await expect.element(page.getByRole('menuitem', { name: '停用' })).not.toBeInTheDocument()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await page.getByRole('alertdialog').getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(addressNow()).not.toContain('question='))
    await expect.element(page.getByTestId('paper-table')).toMatchTextContent(/志愿服务/)
    expect(removed).toEqual([ITEM_ID])
  })

  it('is let go of where it was never saved, once that is confirmed', async () => {
    await compose()
    await nameBox().fill('志愿服务')
    await menu().click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await page.getByRole('alertdialog').getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(addressNow()).not.toContain(NEW))
    await expect.element(page.getByRole('button', { name: '志愿服务' })).not.toBeInTheDocument()
  })
})

describe('the question tried out beside its pages', () => {
  it('is there by itself where the reviewers are set, and shows who they would be', async () => {
    await page.viewport(1728, 940)
    await setUp({ people: [participant('p-0001', '王一鸣')] })
    expect(page.getByTestId('preview').elements()).toHaveLength(0)
    await turnTo('review')
    await expect.element(page.getByTestId('preview-route')).toBeVisible()
    // each page keeps whether it lies there
    await page.getByTestId('preview-shut').click()
    await expect.element(page.getByTestId('preview')).not.toBeInTheDocument()
    await turnTo('basics')
    await page.getByTestId('preview-open').click()
    await expect.element(page.getByTestId('trial-score')).toBeVisible()
    await turnTo('review')
    await expect.element(page.getByTestId('preview')).not.toBeInTheDocument()
  })

  it('goes by what is on the page, before any of it is saved', async () => {
    await page.viewport(1728, 940)
    await setUp({ panel: 'scoring' })
    await page.getByTestId('preview-open').click()
    await userEvent.type(page.getByTestId('preview').getByRole('textbox').first(), '校级')
    await expect.element(page.getByTestId('trial-score')).toMatchTextContent(/2/)
    await amountBox().fill('3.5')
    await expect.element(page.getByTestId('trial-score')).toMatchTextContent(/3\.5/)
  })
})
