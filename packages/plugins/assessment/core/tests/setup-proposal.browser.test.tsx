import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import type { QuestionProposal, QuestionReviewEnd } from '../src/surfaces.ts'
import {
  amountBox,
  BOTH_CALCULATORS,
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
  saveKey,
  sheet,
  standing,
  turnTo,
  type Neighbour,
} from './support/question-page.tsx'
import { addressNow } from './support/screen.tsx'

// A change somebody beside the page proposes to the open question: read over
// on its own pages, against what is saved, and saved or let go of there.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

const PROPOSED = '旁人的建议'
const unsaved = () => page.getByTestId('setup-unsaved')
const top = () => page.getByTestId('version').first()
const changes = () =>
  page
    .getByTestId('version-view')
    .getByTestId('change')
    .elements()
    .map((one) => one.textContent)
const discard = () => page.getByTestId('versions-drop')
/** the amount is on another page than what is proposed */
const amountIs = async (value: string) => {
  await turnTo('scoring')
  await expect.element(amountBox()).toHaveValue(value)
}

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
const revisions = [
  {
    ...officerItem().currentRevision,
    authorName: '周敏',
    createdAt: '2026-02-01T02:00:00.000Z',
    parts: {},
    handled: null,
  },
]

/** the open question with somebody beside it, and how each proposal of theirs ended */
const withNeighbour = async (over: Parameters<typeof open>[0] = {}) => {
  const neighbour: Neighbour = {}
  const ended: QuestionReviewEnd[] = []
  await open({
    items: [officerItem()],
    question: ITEM_ID,
    panel: 'basics',
    neighbour,
    revisions,
    ...over,
  })
  await expect.poll(() => neighbour.context?.itemId).toBe(ITEM_ID)
  return {
    ended,
    /** what somebody beside the page is spoken to with now, which is another on every page of it */
    spokenTo: () => neighbour.context,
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
  it('goes in unsaved, and is read first by what it changes', async () => {
    const saved: { config?: unknown }[] = []
    const { ended, propose } = await withNeighbour({ saved })
    propose()
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'versions')
    await expect.element(top()).toMatchTextContent(PROPOSED)
    await expect.poll(changes).toEqual(['每条分值2 分3 分', '每人可申报5 条2 条'])
    await expect.element(unsaved()).toHaveTextContent(PROPOSED)
    await amountIs('3.00')
    expect(saved).toEqual([])
    expect(ended).toEqual([])
  })

  it('is saved by the key any change is, whole, and says so to whoever proposed it', async () => {
    const saved: Record<string, any>[] = []
    const { ended, propose } = await withNeighbour({ saved })
    propose()
    await expect.element(unsaved()).toBeVisible()
    await saveKey().click()
    await expect.poll(() => ended).toEqual(['applied'])
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ maxEntries: 2, expectedRevisionId: REVISION_ID })
    expect(saved[0]!['config'].scoringConfig.calculator.config).toEqual({ value: '3.00' })
    await expect.element(unsaved()).not.toBeInTheDocument()
  })

  it('is let go of without a question, for nothing here was written by the reader', async () => {
    const { ended, propose } = await withNeighbour()
    propose()
    await discard().click()
    await expect.element(top()).toMatchTextContent(/第 1 版/)
    expect(ended).toEqual(['declined'])
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    await amountIs('2.00')
  })

  it('is worked on like anything written, and then not let go of without a question', async () => {
    const { ended, propose } = await withNeighbour()
    propose()
    await amountIs('3.00')
    await amountBox().fill('4')
    await expect.element(unsaved()).toHaveTextContent('未保存')
    await turnTo('versions')
    await expect.poll(changes).toEqual(['每条分值2 分4 分', '每人可申报5 条2 条'])
    await discard().click()
    await page.getByTestId('confirm-dismiss').click()
    expect(ended).toEqual([])
    await discard().click()
    await page.getByTestId('confirm-accept').click()
    await amountIs('2.00')
    expect(ended).toEqual(['declined'])
  })

  it('goes as it came when it is taken back, and leaves what was written into it', async () => {
    const { ended, propose } = await withNeighbour()
    const takeBack = propose()
    await amountIs('3.00')
    takeBack()
    await expect.element(amountBox()).toHaveValue('2.00')
    await expect.element(unsaved()).not.toBeInTheDocument()

    const again = propose()
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'versions')
    await amountIs('3.00')
    await amountBox().fill('4')
    again()
    // the reader's own by now, and called that
    await expect.element(unsaved()).toHaveTextContent('未保存')
    await expect.element(amountBox()).toHaveValue('4')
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

    propose()
    await asked.getByRole('button', { name: '替换' }).click()
    await amountIs('3.00')
    await turnTo('basics')
    await expect.element(nameBox()).toHaveValue('学生干部任职')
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
    await expect.element(standing()).toMatchTextContent(/第 2 版/)
    await amountIs('3.00')
    expect(ended).toEqual([])
  })

  it('does not go in onto any other version', async () => {
    const { ended, propose } = await withNeighbour()
    propose({ revisionId: NEWER })
    await expect.poll(() => ended).toEqual(['stale'])
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'basics')
    await amountIs('2.00')
  })

  it('is over once somebody else has saved the question, unless the reader wrote into it', async () => {
    const { held, itemsRead } = holding()
    const { ended, propose } = await withNeighbour({ itemsRead })
    propose()
    await amountIs('3.00')
    held.item = since()
    window.dispatchEvent(new Event('visibilitychange'))
    await expect.poll(() => ended).toEqual(['stale'])
    await expect.element(amountBox()).toHaveValue('2.00')
    await expect.element(standing()).toMatchTextContent(/第 2 版/)

    propose({ revisionId: NEWER })
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'versions')
    await amountIs('3.00')
    await amountBox().fill('4')
    held.item = {
      ...since(),
      currentRevision: { ...since().currentRevision, id: OTHER_ID, revisionNo: 3 },
    }
    window.dispatchEvent(new Event('visibilitychange'))
    // which of the two stands is the reader's to say, as with anything written
    await expect.element(page.getByTestId('setup-refused')).toHaveAttribute('data-kind', 'conflict')
    await expect.element(amountBox()).toHaveValue('4')
    expect(ended).toEqual(['stale'])
  })

  it('leaves no trace on a question the reader goes away from', async () => {
    const { ended, propose, spokenTo } = await withNeighbour({ elsewhere: true })
    const setUp = spokenTo()
    propose()
    await expect.element(unsaved()).toBeVisible()
    await page.getByTestId('setup-back').click()
    await expect.element(page.getByTestId('question-body')).toBeVisible()
    await expect.poll(spokenTo).not.toBe(setUp)
    const read = spokenTo()
    await page.getByTestId('question-setup').click()
    await expect.element(nameBox()).toHaveValue('学生干部任职')
    await expect.poll(spokenTo).not.toBe(read)
    await expect.element(unsaved()).not.toBeInTheDocument()
    expect(ended).toEqual([])
    // nor is there anything to ask on the way out of the page
    propose()
    await expect.element(unsaved()).toBeVisible()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(addressNow()).toContain('/access')
  })

  it('does not go in where nothing may be changed', async () => {
    const { ended, propose } = await withNeighbour({ status: 'archived' })
    propose()
    await expect.poll(() => ended).toEqual(['left'])
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'basics')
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
    await expect.element(page.getByTestId('version-view')).toMatchTextContent(/获奖名次/)
    // a choice whose options the formula lends it reads as it was put in
    await expect.element(unsaved()).toHaveTextContent(PROPOSED)
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const { recognitions } = saved[0]!['config'].scoringConfig
    const named = (label: string) =>
      recognitions.find((one: { label: string }) => one.label === label)
    expect(named('认定级别').id).toBe(RECOGNITION_ID)
    expect(named('认定名次')).toMatchObject({ defaultFromFieldId: 'place' })
    expect(named('认定名次').id ?? null).toBeNull()
  })
})
