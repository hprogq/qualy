import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import type { QuestionProposal, QuestionReviewEnd } from '../src/surfaces.ts'
import {
  BOTH_CALCULATORS,
  editor,
  formulaItem,
  GRADE,
  ITEM_ID,
  LEVEL,
  nameBox,
  officerItem,
  open,
  OTHER_ID,
  previewFor,
  RECOGNITION_ID,
  REVISION_ID,
  type Neighbour,
} from './support/question-page.tsx'
import { addressNow } from './support/screen.tsx'

// A change somebody beside the page proposes to the open question: read over
// in its own form, against what is saved, and saved or let go of there.

afterEach(() => page.viewport(1280, 800))

const PROPOSED = '旁人的建议'
const bar = () => page.getByTestId('question-bar')
const amount = () => page.getByTestId('question-form').getByLabelText('每条', { exact: true })
const listed = () => page.getByTestId('version-unsaved')
const changes = () =>
  listed()
    .getByTestId('change')
    .elements()
    .map((one) => one.textContent)
const headed = () => listed().getByRole('heading').first()
const discard = () => listed().getByRole('button', { name: '放弃修改' })

const contentOf = (item: {
  title: string
  scoreGroupId: string
  maxEntries: number
  itemType: string
  currentRevision: Record<
    'formConfig' | 'scoringConfig' | 'reviewPolicy' | 'displayConfig',
    any
  > & {
    entryChannels: readonly string[]
  }
}) => {
  const { entryChannels, formConfig, scoringConfig, reviewPolicy, displayConfig } =
    item.currentRevision
  const { title, scoreGroupId, maxEntries, itemType } = item
  return {
    title,
    scoreGroupId,
    maxEntries: maxEntries as number | null,
    itemType,
    config: { entryChannels, formConfig, scoringConfig, reviewPolicy, displayConfig },
  }
}

/** three points instead of two, for two records at most */
const raised = () => {
  const content = contentOf(officerItem())
  return {
    ...content,
    maxEntries: 2,
    config: {
      ...content.config,
      scoringConfig: {
        ...content.config.scoringConfig,
        calculator: { ref: 'fixed@1', config: { value: '3.00' } },
      },
    },
  }
}

/** the open question with somebody beside it, and how each proposal of theirs ended */
const withNeighbour = async (over: Parameters<typeof open>[0] = {}) => {
  const neighbour: Neighbour = {}
  const ended: QuestionReviewEnd[] = []
  await open({ items: [officerItem()], question: ITEM_ID, neighbour, ...over })
  await expect.poll(() => neighbour.context?.itemId).toBe(ITEM_ID)
  return {
    ended,
    propose: (proposal: Partial<QuestionProposal> = {}) =>
      neighbour.context!.propose({
        title: PROPOSED,
        revisionId: REVISION_ID,
        question: raised(),
        onEnd: (how) => ended.push(how),
        ...proposal,
      }),
  }
}

describe('a change somebody proposes to the open question', () => {
  it('goes into the form unsaved, with what it changes laid beside it', async () => {
    const saved: { config?: unknown }[] = []
    const { ended, propose } = await withNeighbour({ saved })
    await expect.element(page.getByTestId('question-pane')).not.toBeInTheDocument()
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    await expect.element(headed()).toHaveTextContent(PROPOSED)
    await expect.poll(changes).toEqual(['每条分值2 分→改为3 分', '每人申报5 条→改为2 条'])
    await expect.element(bar().getByTestId('item-unsaved')).toHaveTextContent(PROPOSED)
    // it is not something the reader wrote, and the list does not say so
    await expect.element(page.getByTestId('question-list')).not.toMatchTextContent('未保存')
    expect(saved).toEqual([])
    expect(ended).toEqual([])
  })

  it('is saved by the key any edit is, whole, and says so to whoever proposed it', async () => {
    const saved: Record<string, any>[] = []
    const { ended, propose } = await withNeighbour({ saved })
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    await page.getByTestId('item-save').click()
    await expect.poll(() => ended).toEqual(['applied'])
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ maxEntries: 2, expectedRevisionId: REVISION_ID })
    expect(saved[0]!['config'].scoringConfig.calculator.config).toEqual({ value: '3.00' })
    await expect.element(listed()).not.toBeInTheDocument()
    await expect.element(bar().getByTestId('item-unsaved')).not.toBeInTheDocument()
  })

  it('is adopted by the plain save, where the question is not in use yet', async () => {
    const statuses: { itemId: string; status: string }[] = []
    const { ended, propose } = await withNeighbour({
      items: [{ ...officerItem(), status: 'draft' }],
      statuses,
    })
    const key = (name: string) => bar().getByRole('button', { name, exact: true })
    await expect.element(key('发布')).toHaveAttribute('data-variant', 'default')
    propose()
    await expect.element(key('保存')).toHaveAttribute('data-variant', 'default')
    await expect.element(key('保存并发布')).toHaveAttribute('data-variant', 'outline')
    // and it is the one left in words where there is room for one
    await page.viewport(560, 800)
    await expect.element(key('保存')).toBeVisible()
    await expect.element(key('保存并发布')).not.toBeInTheDocument()
    await key('保存').click()
    await expect.poll(() => ended).toEqual(['applied'])
    expect(statuses).toEqual([])
  })

  it('is let go of without a question, for nothing here was written by the reader', async () => {
    const { ended, propose } = await withNeighbour()
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    await discard().click()
    await expect.element(amount()).toHaveValue('2.00')
    expect(ended).toEqual(['declined'])
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('is worked on like anything typed, and then not let go of without a question', async () => {
    const { ended, propose } = await withNeighbour()
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    await amount().fill('4')
    await expect.poll(changes).toEqual(['每条分值2 分→改为4 分', '每人申报5 条→改为2 条'])
    await expect.element(bar().getByTestId('item-unsaved')).toHaveTextContent('有未保存的修改')
    await discard().click()
    await page.getByTestId('confirm-dismiss').click()
    expect(ended).toEqual([])
    await expect.element(amount()).toHaveValue('4')
    await discard().click()
    await page.getByTestId('confirm-accept').click()
    await expect.element(amount()).toHaveValue('2.00')
    expect(ended).toEqual(['declined'])
  })

  it('goes as it came when it is taken back, and leaves what was written into it', async () => {
    const { ended, propose } = await withNeighbour()
    const takeBack = propose()
    await expect.element(amount()).toHaveValue('3.00')
    takeBack()
    await expect.element(amount()).toHaveValue('2.00')
    await expect.element(listed()).not.toBeInTheDocument()

    const again = propose()
    await expect.element(amount()).toHaveValue('3.00')
    await amount().fill('4')
    again()
    // the reader's own by now, and called that
    await expect.element(headed()).toHaveTextContent('未保存的修改')
    await expect.element(amount()).toHaveValue('4')
    expect(ended).toEqual([])
  })

  it('asks before it takes the place of what the reader wrote', async () => {
    const { ended, propose } = await withNeighbour()
    await nameBox().fill('学生干部')
    const takeBack = propose()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toMatchTextContent(PROPOSED)
    await asked.getByRole('button', { name: '取消' }).click()
    expect(ended).toEqual(['left'])
    takeBack()
    await expect.element(nameBox()).toHaveValue('学生干部')
    await expect.element(amount()).toHaveValue('2.00')

    propose()
    await asked.getByRole('button', { name: '替换' }).click()
    await expect.element(nameBox()).toHaveValue('学生干部任职')
    await expect.element(amount()).toHaveValue('3.00')
    expect(ended).toEqual(['left'])
  })

  const NEWER = '77777777-7777-4777-8777-777777777778'
  /** the question as somebody else has saved it since */
  const since = () => {
    const { currentRevision, ...item } = officerItem()
    return { ...item, currentRevision: { ...currentRevision, id: NEWER, revisionNo: 2 } }
  }
  /** the round as the server holds it, which a case moves on under the page */
  const holding = () => {
    const held = { item: officerItem() }
    return {
      held,
      itemsRead: () =>
        Effect.sync(() => ({ items: [held.item], capabilities: { canManage: true } })),
    }
  }

  it('goes in onto the version it was made from, though the page is behind it', async () => {
    const { held, itemsRead } = holding()
    const { ended, propose } = await withNeighbour({ itemsRead })
    held.item = since()
    propose({ revisionId: NEWER })
    await expect.element(amount()).toHaveValue('3.00')
    await expect.element(bar()).toHaveAttribute('data-revision', '2')
    expect(ended).toEqual([])
  })

  it('does not go in onto any other version', async () => {
    const { ended, propose } = await withNeighbour()
    propose({ revisionId: NEWER })
    await expect.poll(() => ended).toEqual(['stale'])
    await expect.element(amount()).toHaveValue('2.00')
    await expect.element(page.getByTestId('question-pane')).not.toBeInTheDocument()
  })

  it('is over once somebody else has saved the question, unless the reader wrote into it', async () => {
    const { held, itemsRead } = holding()
    const { ended, propose } = await withNeighbour({ itemsRead })
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    held.item = since()
    window.dispatchEvent(new Event('visibilitychange'))
    await expect.poll(() => ended).toEqual(['stale'])
    await expect.element(amount()).toHaveValue('2.00')
    await expect.element(bar()).toHaveAttribute('data-revision', '2')

    propose({ revisionId: NEWER })
    await expect.element(amount()).toHaveValue('3.00')
    await amount().fill('4')
    held.item = {
      ...since(),
      currentRevision: { ...since().currentRevision, id: OTHER_ID, revisionNo: 3 },
    }
    window.dispatchEvent(new Event('visibilitychange'))
    // which of the two stands is the reader's to say, as with anything typed
    const notice = page.getByTestId('save-refused')
    await expect.element(notice).toHaveAttribute('data-kind', 'conflict')
    await expect.element(amount()).toHaveValue('4')
    expect(ended).toEqual(['stale'])
  })

  it('leaves no trace on a question the reader goes away from', async () => {
    const other = { ...officerItem(), id: OTHER_ID, title: '志愿服务' }
    const { ended, propose } = await withNeighbour({
      items: [officerItem(), other],
      elsewhere: true,
    })
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
    await page.getByRole('button', { name: '上一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('学生干部任职')
    await expect.element(amount()).toHaveValue('2.00')
    expect(ended).toEqual([])
    // nor is there anything to ask on the way out of the page
    propose()
    await expect.element(amount()).toHaveValue('3.00')
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(addressNow()).toContain('/access')
  })

  it('is read over the form where there is no room beside it, and makes way once decided', async () => {
    await page.viewport(800, 800)
    const { propose } = await withNeighbour()
    propose()
    const pane = page.getByTestId('question-pane')
    await expect.element(pane).toHaveAttribute('data-asked', 'true')
    await expect.element(listed()).toBeVisible()
    await discard().click()
    await expect.element(pane).not.toBeVisible()
    await expect.element(amount()).toHaveValue('2.00')
  })

  it('does not go in where nothing may be changed', async () => {
    const { ended, propose } = await withNeighbour({ status: 'archived' })
    propose()
    await expect.poll(() => ended).toEqual(['left'])
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
  })

  it('has a new determination set up afresh, and keeps the ones the question has', async () => {
    const saved: Record<string, any>[] = []
    const item = formulaItem()
    const content = contentOf(item)
    const { scoringConfig, formConfig } = content.config
    const { propose } = await withNeighbour({
      items: [item],
      saved,
      surfaces: BOTH_CALCULATORS,
      preview: previewFor('formula@1', {
        parameters: { level: { ...GRADE, title: '成绩' }, place: { ...LEVEL, title: '名次' } },
      }),
    })
    propose({
      question: {
        ...content,
        config: {
          ...content.config,
          formConfig: {
            ...formConfig,
            fields: [
              ...formConfig.fields,
              { id: 'place', key: 'place', label: '获奖名次', type: 'text', required: true },
            ],
          },
          scoringConfig: {
            ...scoringConfig,
            recognitions: {
              ...scoringConfig.recognitions,
              // what the neighbour calls one that has no identity yet
              'new-place': { label: '认定名次', refinement: null, defaultFromFieldId: 'place' },
            },
            bindings: {
              ...scoringConfig.bindings,
              place: { kind: 'recognition', recognitionId: 'new-place' },
            },
          },
        },
      },
    })
    await expect.element(listed()).toMatchTextContent('获奖名次')
    // a choice whose options the formula lends it reads as it was put in
    await expect.element(bar().getByTestId('item-unsaved')).toHaveTextContent(PROPOSED)
    await expect.element(page.getByTestId('item-save')).toBeEnabled()
    await page.getByTestId('item-save').click()
    await expect.poll(() => saved).toHaveLength(1)
    const { recognitions } = saved[0]!['config'].scoringConfig
    const named = (label: string) =>
      recognitions.find((one: { label: string }) => one.label === label)
    expect(named('认定级别').id).toBe(RECOGNITION_ID)
    expect(named('认定名次')).toMatchObject({ defaultFromFieldId: 'place' })
    expect(named('认定名次').id ?? null).toBeNull()
  })
})
