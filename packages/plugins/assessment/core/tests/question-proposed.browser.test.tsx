import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { ProposedQuestion, QuestionBasisContext } from '../src/surfaces.ts'
import {
  BOTH_CALCULATORS,
  ITEM_ID,
  nameBox,
  officerItem,
  open,
  saveKey,
  sheet,
  standing,
  turnTo,
  type Neighbour,
} from './support/question-page.tsx'
import { addressNow } from './support/screen.tsx'

// A question the round does not have yet, as somebody beside the page proposes
// it: read on the page it would have, taken in or left out there, and set up
// like any other new one by whoever wants something else of it.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

const FIRST = '~9.1'
const SECOND = '~9.2'
const RULE = '担任班级学生干部满一学期，每人加 2 分。'

const proposal = (over: Partial<ProposedQuestion> = {}): ProposedQuestion => {
  const { scoreGroupId, itemType, currentRevision } = officerItem()
  const { entryChannels, formConfig, scoringConfig, reviewPolicy } = currentRevision
  return {
    id: FIRST,
    question: {
      title: '担任学生干部',
      scoreGroupId,
      maxEntries: 2,
      itemType,
      config: {
        ...{ entryChannels, formConfig, scoringConfig, reviewPolicy },
        displayConfig: { description: '每学期认定一次', basis: RULE },
      },
    },
    tag: '旁人起草',
    standing: '旁人起草，尚未加入',
    at: 1,
    of: 2,
    grounds: [
      { name: '第六条', from: '素质评价办法', text: RULE },
      { name: null, from: null, text: '同一学期只认定一次。' },
    ],
    kept: {},
    busy: false,
    onTake: vi.fn(),
    onLeave: vi.fn(),
    onSaved: vi.fn(),
    ...over,
  }
}

/** the page of one that is proposed, with whoever proposes it beside the page */
const opened = async (over: Parameters<typeof open>[0] = {}) => {
  const neighbour: Neighbour = {}
  await open({ items: [officerItem()], question: FIRST, neighbour, ...over })
  await expect.poll(() => neighbour.context?.itemId).toBe(null)
  return {
    bring: (one: ProposedQuestion) => neighbour.context!.bring(one),
  }
}
const heading = (name: string) => page.getByRole('heading', { name, level: 1 })
const body = () => page.getByTestId('question-body')
const questionIn = (address: string) => new URLSearchParams(address.split('?')[1] ?? '')

describe('a question somebody proposes', () => {
  it('is read on a page of its own, with what it was made from beside it', async () => {
    const { bring } = await opened()
    // until somebody brings it, the questions of the round are there
    await expect.element(page.getByRole('heading', { name: '全部项目' })).toBeVisible()
    const one = proposal()
    bring(one)
    await expect.element(page.getByText('担任学生干部').first()).toBeVisible()
    await expect.element(page.getByText('旁人起草', { exact: true })).toBeVisible()
    await expect.element(body()).toMatchTextContent('每学期认定一次')
    const grounds = page.getByTestId('question-grounds')
    await expect.element(grounds).toMatchTextContent('素质评价办法第六条')
    await expect.element(grounds).toMatchTextContent(RULE)
    await expect.element(grounds).toMatchTextContent('您提供的内容')
    // nothing is known of it but what it says: no records, no figures, no versions
    await expect.element(page.getByRole('link', { name: /申报记录/ })).not.toBeInTheDocument()
    await page.getByTestId('proposed-take').click()
    expect(one.onTake).toHaveBeenCalledOnce()
    bring({ ...one, busy: true })
    for (const key of ['take', 'leave', 'setup'])
      await expect.element(page.getByTestId(`proposed-${key}`)).toBeDisabled()
  })

  it('makes room for the next one, and for the questions of the round after the last', async () => {
    const { bring } = await opened()
    const takeAway = bring(proposal())
    await expect.element(page.getByText('担任学生干部').first()).toBeVisible()
    // drawn before its address is there, so that nothing else is seen in between
    takeAway()
    const last = proposal({ id: SECOND, question: { ...proposal().question, title: '组织活动' } })
    const over = bring(last)
    await expect.element(page.getByText('组织活动').first()).toBeVisible()
    expect(questionIn(addressNow()).get('question')).toBe(FIRST)
    over()
    await expect.poll(() => questionIn(addressNow()).get('question')).toBe(null)
    await expect.element(page.getByRole('heading', { name: '全部项目' })).toBeVisible()
  })

  it('is set up like any new question, and says as which one it was saved', async () => {
    const saved: Record<string, any>[] = []
    const { bring } = await opened({ saved })
    const one = proposal()
    bring(one)
    await page.getByTestId('proposed-setup').click()
    await expect.element(standing()).toHaveTextContent('旁人起草，尚未加入')
    expect(questionIn(addressNow()).get('question')).toBe(FIRST)
    // nobody has written anything into it, so there is nothing to be saved or lost
    await expect.element(page.getByTestId('setup-unsaved')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('setup-publish')).not.toBeInTheDocument()
    await expect.element(saveKey()).toHaveTextContent('加入批次')
    await nameBox().fill('担任班干部')
    await expect.element(page.getByTestId('setup-unsaved')).toBeVisible()
    await saveKey().click()
    await expect.poll(() => vi.mocked(one.onSaved).mock.calls).toEqual([[ITEM_ID]])
    expect(saved[0]).toMatchObject({ title: '担任班干部', maxEntries: 2 })
    expect(saved[0]!['config'].displayConfig).toMatchObject({ basis: RULE })
    // whoever proposed it says what is next
    await expect.element(saveKey()).toBeDisabled()
  })

  it('leads back to where it is read, until something was written into it', async () => {
    const { bring } = await opened()
    bring(proposal())
    await page.getByTestId('proposed-setup').click()
    await page.getByTestId('setup-back').click()
    await expect.element(page.getByTestId('proposed-take')).toBeVisible()
    await page.getByTestId('proposed-setup').click()
    await nameBox().fill('担任班干部')
    await turnTo('scoring')
    await page.getByTestId('setup-back').click()
    // it is one of the reader's own by now, and the list has it with their changes
    await expect.element(page.getByRole('heading', { name: '全部项目' })).toBeVisible()
    await expect.element(page.getByText('担任班干部').first()).toBeVisible()
  })

  it('is left out from there too, which asks first where something was written', async () => {
    const { bring } = await opened()
    const one = proposal()
    bring(one)
    await page.getByTestId('proposed-setup').click()
    await nameBox().fill('担任班干部')
    const leave = async () => {
      await page.getByTestId('question-menu').click()
      await page.getByRole('menuitem', { name: '不加入' }).click()
    }
    await leave()
    await page.getByTestId('confirm-dismiss').click()
    expect(one.onLeave).not.toHaveBeenCalled()
    await leave()
    await page.getByTestId('confirm-accept').click()
    expect(one.onLeave).toHaveBeenCalledOnce()
  })

  it('brings along what others would keep of it, which is nothing written here', async () => {
    const saved: Record<string, any>[] = []
    const Keeper = ({ context: { shown } }: { context: QuestionBasisContext }) => {
      const restored = shown.kind === 'restored' ? shown : null
      useEffect(() => {
        if (restored === null) return
        restored.onPart('keeper', { held: restored.kept['keeper'], sent: ['clause'] })
        restored.onEnd()
        // once for each that is handed over
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [restored === null])
      return null
    }
    const { bring } = await opened({ saved, keeper: Keeper })
    const one = proposal({ kept: { keeper: { clauses: ['第六条'] } } })
    bring(one)
    await page.getByTestId('proposed-setup').click()
    await expect.element(sheet()).toBeVisible()
    await expect.element(page.getByTestId('setup-unsaved')).not.toBeInTheDocument()
    await saveKey().click()
    await expect.poll(() => vi.mocked(one.onSaved).mock.calls.length).toBe(1)
    expect(saved[0]!['config'].parts).toEqual({ keeper: ['clause'] })
  })

  it('is asked for by its address alone, and then the questions of the round are there', async () => {
    await opened({ panel: 'scoring' })
    await expect.poll(() => questionIn(addressNow()).get('question')).toBe(null)
    await expect.element(page.getByRole('heading', { name: '全部项目' })).toBeVisible()
  })

  it('says in the hand which one it is, and brings up what it was made from', async () => {
    await page.viewport(390, 844)
    const { bring } = await opened({ surfaces: BOTH_CALCULATORS })
    const one = proposal()
    bring(one)
    await expect.element(heading('担任学生干部')).toBeVisible()
    await expect.element(page.getByText('第 1 个，共 2 个')).toBeVisible()
    const grounds = page.getByTestId('question-grounds')
    await expect.element(grounds).toMatchTextContent('依据第六条 等 2 处')
    await grounds.click()
    await expect.element(page.getByRole('dialog', { name: '依据' })).toMatchTextContent(RULE)
    await page.getByRole('button', { name: '关闭' }).last().click()
    await page.getByTestId('proposed-leave').click()
    expect(one.onLeave).toHaveBeenCalledOnce()
  })
})
