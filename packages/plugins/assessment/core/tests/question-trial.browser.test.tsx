import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  amountBox,
  BOTH_CALCULATORS,
  compose,
  formulaItem,
  GRADE,
  ITEM_ID,
  LEVEL,
  officerItem,
  open,
  previewFor,
  RECOGNITION_ID,
  sheet,
  triedRecord,
  triedWith,
  turnTo,
  type TrialCall,
} from './support/question-page.tsx'
import { apiError } from './support/screen.tsx'

// A question tried out beside the pages it is set up on: filled in as a
// participant would, settled as a reviewer would, and scored by the round.

beforeEach(() => page.viewport(1728, 940))
afterEach(() => page.viewport(1280, 800))

const pane = () => page.getByTestId('preview')
const score = () => page.getByTestId('trial-score')
const scoreIs = async (total: string) => {
  await expect.element(score()).toHaveAttribute('data-total', total)
  await expect.element(score()).toHaveAttribute('data-fresh', 'true')
}

/** a contest scored by its level, which a participant files and a reviewer settles */
const contest = () => {
  const item = formulaItem()
  return {
    ...item,
    maxEntries: 3,
    currentRevision: {
      ...item.currentRevision,
      formConfig: {
        files: {},
        fields: [
          { id: 'f-name', key: 'name', label: '竞赛名称', type: 'text', required: true },
          {
            id: 'f-level',
            key: 'level',
            label: '竞赛级别',
            type: 'choice',
            required: true,
            options: [
              { id: 'o-1', value: 'school', label: '校级', enabled: true },
              { id: 'o-2', value: 'city', label: '市级', enabled: true },
              { id: 'o-3', value: 'province', label: '省级', enabled: true },
            ],
          },
          { id: 'f-proof', key: 'proof', label: '证明材料', type: 'attachment', required: true },
        ],
      },
      scoringConfig: {
        ...item.currentRevision.scoringConfig,
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {
          [RECOGNITION_ID]: {
            label: '认定级别',
            refinement: null,
            defaultFromFieldId: 'f-level',
          },
        },
      },
    },
  }
}

/** its rule: the level a reviewer settles, else the one filed */
const WORTH: Record<string, string> = { school: '1.00', city: '2.00', province: '3.00' }
const amountsOf = (asked: TrialCall) =>
  asked.records.map((one) => {
    const [settled] = Object.values(one.recognition)
    const level = settled === undefined ? one.payload['level'] : settled
    return typeof level === 'string' ? (WORTH[level] ?? null) : null
  })

const openPane = async () => {
  await page.getByTestId('preview-open').click()
  await expect.element(pane()).toBeVisible()
}
const withContest = async (over: Parameters<typeof open>[0] = {}) => {
  await open({
    items: [contest()],
    question: ITEM_ID,
    panel: 'basics',
    surfaces: BOTH_CALCULATORS,
    preview: previewFor('formula@1', { parameters: { level: { ...LEVEL, title: '级别' } } }),
    trial: (asked) => Effect.succeed(triedWith(amountsOf(asked))),
    ...over,
  })
  if (over.panel !== undefined || !('panel' in over)) await openPane()
}

/** one option of a list in the sheet, by the list's name */
const choose = async (label: string, option: string) => {
  // beside its name stands where the value comes from
  await pane()
    .getByRole('combobox', { name: new RegExp(`^${label}`) })
    .click()
  await page.getByRole('option', { name: option }).click()
}

describe('a question tried out', () => {
  it('carries what is filed into what a reviewer settles, and scores it', async () => {
    const tried: TrialCall[] = []
    await withContest({ tried })
    // nothing is asked of the server for a form nobody has touched, and what
    // the score waits for goes by the name a reviewer will see
    await expect.element(score()).toHaveAttribute('data-standing', 'incomplete')
    await expect.element(page.getByTestId('trial-wanting')).toMatchTextContent('认定级别')
    expect(tried).toEqual([])

    await choose('竞赛级别', '市级')
    await expect
      .element(pane().getByTestId('trial-determination').getByRole('combobox'))
      .toMatchTextContent('市级')
    await scoreIs('2.00')
    // only what was filed is sent: the server carries it over itself
    expect(tried.at(-1)!.records).toEqual([{ payload: { level: 'city' }, recognition: {} }])

    // a reviewer may settle it otherwise, and go back to what was filed
    await choose('认定级别', '省级')
    await scoreIs('3.00')
    expect(Object.values(tried.at(-1)!.records[0]!.recognition)).toEqual(['province'])
    await page.getByTestId('trial-follow').click()
    await scoreIs('2.00')
    await expect.element(page.getByTestId('trial-follow')).not.toBeInTheDocument()

    await pane().getByRole('button', { name: '清空' }).click()
    await expect.element(score()).toHaveAttribute('data-standing', 'incomplete')
  })

  it('asks for no file, and says so in its place', async () => {
    await withContest()
    await expect.element(pane().getByTestId('files-instead')).toBeVisible()
    await expect.element(pane().getByRole('button', { name: /上传/ })).not.toBeInTheDocument()
  })

  it('goes by what is changed of it, and asks for no score where only words are', async () => {
    const tried: TrialCall[] = []
    await open({ items: [officerItem()], question: ITEM_ID, panel: 'scoring', tried })
    await openPane()
    // one amount waits for nothing
    await scoreIs('2.00')
    await amountBox().fill('3.5')
    await scoreIs('3.50')
    expect(tried.at(-1)).toMatchObject({
      itemId: ITEM_ID,
      config: { scoringConfig: { calculator: { config: { value: '3.5' } } } },
    })
    const asked = tried.length
    await turnTo('basics')
    await page.getByTestId('setup-describe').fill('任满一年')
    await expect.element(page.getByTestId('setup-unsaved')).toBeVisible()
    await new Promise((settle) => setTimeout(settle, 600))
    expect(tried).toHaveLength(asked)
  })

  it('tries several records together, and says which of them count', async () => {
    await withContest({
      // the best one alone
      trial: (asked) => {
        const amounts = amountsOf(asked)
        const best = amounts.reduce(
          (top, one) => (Number(one ?? 0) > Number(top ?? 0) ? one : top),
          null as string | null,
        )
        const at = amounts.indexOf(best)
        return Effect.succeed({
          issues: [],
          records: amounts.map((amount, index) =>
            triedRecord({
              amount,
              counted: amount === null ? null : index === at ? amount : '0.00',
            }),
          ),
          total: best,
        })
      },
    })
    await choose('竞赛级别', '市级')
    await scoreIs('2.00')
    await page.getByTestId('trial-add').click()
    const lines = page.getByTestId('trial-line')
    await expect.poll(() => lines.elements()).toHaveLength(2)
    // the new one is there to be filled in, with nothing in it
    await expect
      .element(pane().getByRole('combobox', { name: '竞赛级别' }))
      .not.toMatchTextContent('市级')
    await choose('竞赛级别', '省级')
    await scoreIs('3.00')
    await expect.element(lines.first()).toMatchTextContent(/第 1 条2 分未计入/)
    await expect.element(lines.last()).toHaveAttribute('data-counted', '3.00')

    // the third is as many as the question takes
    await page.getByTestId('trial-add').click()
    await expect.element(page.getByTestId('trial-add')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '移除第 3 条' }).click()
    await page.getByRole('button', { name: '移除第 2 条' }).click()
    // what is left is the first, on its own again and worth what it was
    await expect.element(lines).not.toBeInTheDocument()
    await expect
      .element(pane().getByRole('combobox', { name: '竞赛级别' }))
      .toMatchTextContent('市级')
    await scoreIs('2.00')
  })

  it('says under a field what a participant would be told, and nothing about those left empty', async () => {
    await withContest({
      trial: () =>
        Effect.succeed({
          issues: [],
          records: [
            triedRecord({
              issues: [
                { field: 'name', reason: 'too-short' },
                { field: 'level', reason: 'required' },
                { field: 'proof', reason: 'required' },
              ],
              unresolved: [{ handle: RECOGNITION_ID, reason: 'missing' }],
            }),
          ],
          total: null,
        }),
    })
    await pane().getByRole('textbox', { name: '竞赛名称' }).fill('a')
    await expect.poll(() => pane().getByTestId('field-error').elements()).toHaveLength(1)
    await expect
      .element(pane().getByRole('textbox', { name: '竞赛名称' }))
      .toHaveAttribute('aria-invalid', 'true')
    // not enough of it is there for a score, which is what the foot goes on saying
    await expect.element(score()).toHaveAttribute('data-standing', 'incomplete')
  })

  it('passes on what the formula refuses with', async () => {
    await withContest({
      trial: () =>
        Effect.succeed({
          issues: [],
          records: [triedRecord({ refusal: '市级不计分' })],
          total: null,
        }),
    })
    await choose('竞赛级别', '市级')
    await expect.element(page.getByTestId('trial-refusal')).toMatchTextContent('市级不计分')
  })

  it('says when no score can be had right now, and asks again at a press', async () => {
    let down = true
    await withContest({
      trial: (asked) =>
        down
          ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
          : Effect.succeed(triedWith(amountsOf(asked))),
    })
    await choose('竞赛级别', '市级')
    await expect.element(score()).toHaveAttribute('data-standing', 'unavailable')
    down = false
    await score().getByRole('button', { name: '重试' }).click()
    await scoreIs('2.00')
  })

  it('leads to the page of what keeps the question from having a score', async () => {
    await compose({ surfaces: BOTH_CALCULATORS })
    await openPane()
    await expect.element(score()).toHaveAttribute('data-standing', 'blocked')
    await page.getByTestId('trial-go').click()
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'scoring')
  })

  it('has nothing to fill in for a question everybody is given the same for', async () => {
    const tried: TrialCall[] = []
    const granted = officerItem()
    await open({
      items: [
        {
          ...granted,
          itemType: 'constant',
          currentRevision: { ...granted.currentRevision, entryChannels: [] },
        },
      ],
      question: ITEM_ID,
      panel: 'basics',
      tried,
    })
    await openPane()
    await scoreIs('2.00')
    await expect.element(pane().getByTestId('trial-record')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('trial-add')).not.toBeInTheDocument()
    expect(tried.at(-1)!.records).toEqual([])
  })

  // the narrowing is written on the left while a value stands on the right:
  // one that is no range at all for a moment must not take the page with it
  it('stands through a range half typed', async () => {
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      panel: 'fields',
      surfaces: BOTH_CALCULATORS,
      preview: previewFor('formula@1', { parameters: { level: { ...GRADE, title: '等级分' } } }),
      trial: () => Effect.succeed(triedWith(['1.00'])),
    })
    await openPane()
    await pane().getByRole('textbox', { name: '认定级别' }).fill('80')
    await scoreIs('1.00')
    await page
      .getByTestId('fields-judged')
      .getByRole('button', { name: /认定级别/ })
      .click()
    const form = page.getByTestId('judged-form')
    await form.getByRole('textbox', { name: '最小值' }).fill('99')
    await form.getByRole('textbox', { name: '最大值' }).fill('70')
    await expect.element(form).toMatchTextContent(/最小值大于最大值/)
    await userEvent.keyboard('{Escape}')
    await expect.element(pane()).toBeVisible()
    await expect.element(sheet()).toBeVisible()
  })

  it('keeps what was filled in while it is put away, and from the question to its pages', async () => {
    await withContest({ panel: undefined as never })
    // on the page the question is read on it is asked for as well
    await openPane()
    await choose('竞赛级别', '市级')
    await scoreIs('2.00')
    await page.getByTestId('question-setup').click()
    await expect.element(sheet()).toBeVisible()
    await openPane()
    await scoreIs('2.00')
    // another page of it has something else beside it, or nothing
    await turnTo('basis')
    await expect.element(pane()).not.toBeInTheDocument()
    await turnTo('basics')
    await expect
      .element(pane().getByRole('combobox', { name: '竞赛级别' }))
      .toMatchTextContent('市级')
  })
})
