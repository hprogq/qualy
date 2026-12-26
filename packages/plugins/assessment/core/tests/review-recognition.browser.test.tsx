import { Effect, Queue, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { readDraft } from '../src/client/local-store.ts'
import {
  DEFAULT_VIEWPORT,
  openScene,
  type ReviewDto,
  reviewOf,
  roundId,
  type Scene,
  waitingOf,
} from './support/bench.tsx'
import { type LocalCalculator, registerLocalCalculator } from '../src/client/calculators.ts'
import { leaveDraft } from './support/drafts.tsx'

// Determining what a claim is, beside what was filed.
//
// The server refuses an approval that leaves a determination out, so the
// claim is where it is said: a value taken from the filing stands filled in,
// one nobody has said yet is empty and holds the approval until somebody
// does, saying something else than was filed owes a reason, and a text a
// sitting has settled is confirmed as it stands.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const form = (over: Partial<NonNullable<ReviewDto['recognitionForm']>> = {}) => ({
  fields: [
    {
      id: 'rec-level',
      schema: {
        type: 'string',
        enum: ['national', 'provincial'],
        'x-qualy-enumLabels': { national: '国家级', provincial: '省部级' },
        title: '认定级别',
      },
    },
    { id: 'rec-place', schema: { type: 'integer', minimum: 1, maximum: 10, title: '认定序位' } },
    {
      id: 'rec-hours',
      schema: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '认定时长' },
    },
  ],
  seed: { 'rec-level': 'national', 'rec-hours': '2' },
  filed: { 'rec-level': 'national', 'rec-hours': '2' },
  sources: { 'rec-level': 'level' },
  locked: null,
  ...over,
})
const judged = (over: Partial<ReviewDto> = {}) => reviewOf({ recognitionForm: form(), ...over })

const answered = () =>
  vi.fn((_input: { payload: Record<string, unknown> }) =>
    Effect.succeed({ review: reviewOf({ state: 'completed', outcome: 'approved' }) }),
  )
const OUT = { timeout: 9_000 }

const open = async (scene: Scene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openScene({ rows: [waitingOf(1)], reviews: [judged()], ...scene })
  await expect.element(page.getByTestId('bench-title')).toBeVisible()
  return rendered
}

/** a determination where it is made, on the claim */
const at = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="bench-fields"] [data-determination="${id}"]`)!
const box = (id: string) => at(id).querySelector('input')!
const trigger = (id: string) => at(id).querySelector<HTMLElement>('[data-slot="select-trigger"]')!
const choose = async (id: string, label: string) => {
  await userEvent.click(trigger(id))
  await page.getByRole('option', { name: label }).click()
}
const worth = () =>
  document.querySelector<HTMLElement>('[data-testid="bench-worth"]')?.dataset['worth']
const passing = () => page.getByRole('dialog', { name: '通过' })
const decide = () => page.getByTestId('decide')
const why = () => page.getByRole('textbox', { name: '调整依据' })
const opinion = () => page.getByRole('textbox', { name: /^审核意见/ })

describe('determining a claim', () => {
  it('stands beside the answer it comes from, in the words of the form', async () => {
    await open()
    const row = document.querySelector<HTMLElement>('[data-field="level"]')!
    // the stable value is the wire's business, not the reader's
    expect(row.textContent).toContain('国家级')
    expect(row.textContent).not.toContain('national')
    expect(row.contains(trigger('rec-level'))).toBe(true)
    expect(trigger('rec-level').textContent).toContain('国家级')
    // by a name of its own, which is said as it is reached
    await userEvent.hover(trigger('rec-level'))
    await expect.element(page.getByRole('tooltip', { name: '认定级别' })).toBeVisible()
    await userEvent.unhover(trigger('rec-level'))
    // what no answer starts from has a row of its own, and says whose it is
    const own = document.querySelector<HTMLElement>('[data-field="determined:rec-place"]')!
    expect(own.textContent).toContain('由审核人填写')
    expect(box('rec-place').value).toBe('')
  })

  it('comes to its points as it is typed, or says what the rule refuses', async () => {
    const preview = vi.fn((asked: { payload: { values: Record<string, unknown> } }) =>
      Effect.succeed(
        asked.payload.values['rec-place'] === 7
          ? { issues: [], amount: null, refusal: '仅认定前五名' }
          : { issues: [], amount: '10.00', refusal: null },
      ),
    )
    await open({ stubs: { previewDetermination: preview } })
    // nothing is asked while a value is still owed
    expect(worth()).toBe('incomplete')
    await userEvent.fill(box('rec-place'), '2')
    await expect.poll(worth, OUT).toBe('10.00')
    await userEvent.fill(box('rec-place'), '7')
    await expect.poll(worth, OUT).toBe('refused')
    // the rule's own sentence, and no way to pass it against the rule
    await expect.element(page.getByText('仅认定前五名')).toBeVisible()
    await userEvent.keyboard('{Escape}a')
    await expect.element(decide()).toBeDisabled()
  })

  it('marks a value that is still owed where it goes, and says that the determination is incomplete', async () => {
    await open()
    expect(box('rec-place').getAttribute('aria-invalid')).toBe('true')
    expect(trigger('rec-level').getAttribute('aria-invalid')).not.toBe('true')
    await expect.element(page.getByTestId('bench-worth')).toMatchTextContent('认定字段填写不完整')
    await userEvent.fill(box('rec-place'), '2')
    await expect.poll(() => box('rec-place').getAttribute('aria-invalid')).not.toBe('true')
    await userEvent.fill(box('rec-place'), '40')
    await expect.poll(() => box('rec-place').getAttribute('aria-invalid')).toBe('true')
    await expect.element(page.getByTestId('bench-worth')).toMatchTextContent('认定字段填写有误')
  })

  describe('with its arithmetic on the page', () => {
    const schemas = Object.fromEntries(form().fields.map(({ id, schema }) => [id, schema]))
    const rule = {
      admits: [schemas],
      materialRange: { start: '2026-01-01', end: '2026-07-01' },
      parameters: {
        place: { kind: 'recognition', recognitionId: 'rec-place' },
        base: { kind: 'constant', value: 100 },
      },
      inputSchema: {
        type: 'object',
        properties: { place: { type: 'integer' }, base: { type: 'integer' } },
        required: ['place', 'base'],
        additionalProperties: false,
      },
      calculator: { ref: 'plain@1', key: 'of-this-question' },
    }
    const told = (calculate: LocalCalculator, key: string) => {
      const leave = registerLocalCalculator({
        ref: 'plain@1',
        load: () => Promise.resolve((portable) => (portable === 'by hand' ? calculate : null)),
      })
      const preview = vi.fn(() => Effect.succeed({ issues: [], amount: '9.00', refusal: null }))
      return {
        leave,
        preview,
        stubs: {
          getReviewRule: () => Effect.succeed({ ...rule, calculator: { ...rule.calculator, key } }),
          getReviewCalculator: () => Effect.succeed({ key, portable: 'by hand' }),
          previewDetermination: preview,
        },
      }
    }

    it('is worked out there, and the server is asked nothing', async () => {
      const calculate = vi.fn<LocalCalculator>(({ place, base }) =>
        Promise.resolve(
          place === 7
            ? { kind: 'refused', reason: '仅认定前五名' }
            : { kind: 'amount', amount: String(Number(base) - Number(place)) },
        ),
      )
      const { leave, preview, stubs } = told(calculate, 'answers')
      try {
        await open({ stubs })
        await userEvent.fill(box('rec-place'), '2')
        await expect.poll(worth).toBe('98.00')
        await userEvent.fill(box('rec-place'), '7')
        await expect.poll(worth).toBe('refused')
        await expect.element(page.getByText('仅认定前五名')).toBeVisible()
        expect(preview).not.toHaveBeenCalled()
      } finally {
        leave()
      }
    })

    it('is asked of the server where the page cannot come to an answer', async () => {
      const { leave, preview, stubs } = told(() => Promise.resolve(null), 'gives up')
      try {
        await open({ stubs })
        await userEvent.fill(box('rec-place'), '2')
        await expect.poll(worth).toBe('9.00')
        expect(preview).toHaveBeenCalledTimes(1)
      } finally {
        leave()
      }
    })
  })

  it('takes a value nobody had said without a reason, and sends all of them', async () => {
    const decided = answered()
    await open({ stubs: { decideReview: decided } })
    await userEvent.keyboard('a')
    await expect.element(decide()).toBeDisabled()
    // put right beside the window, which stays open for it
    await userEvent.fill(box('rec-place'), '2')
    await expect.element(passing().getByText('认定序位')).toBeVisible()
    await expect.element(decide()).toBeEnabled()
    expect(why().elements()).toHaveLength(0)
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}')
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload['recognition']).toEqual({
      values: { 'rec-level': 'national', 'rec-place': 2, 'rec-hours': '2' },
    })
  }, 20_000)

  it('owes a reason where it says something else than was filed, and only there', async () => {
    const decided = answered()
    await open({ stubs: { decideReview: decided } })
    await userEvent.fill(box('rec-place'), '2')
    await choose('rec-level', '省部级')
    // on the claim: that it differs from what stands beside it, and the way back
    await expect.poll(() => at('rec-level').textContent).toContain('与申报内容不同')
    await userEvent.keyboard('a')
    // in the window: from what to what, and why
    await expect.element(passing()).toMatchTextContent('国家级')
    await expect.element(why()).toBeVisible()
    await expect.element(decide()).toBeDisabled()
    await why().fill('证书落款为省级主办单位')
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload['recognition']).toEqual({
      values: { 'rec-level': 'provincial', 'rec-place': 2, 'rec-hours': '2' },
      reason: '证书落款为省级主办单位',
    })
  }, 20_000)

  it('goes back to what was filed at a press, and owes nothing then', async () => {
    await open()
    await userEvent.fill(box('rec-place'), '2')
    await choose('rec-level', '省部级')
    await page.getByRole('button', { name: '恢复' }).click()
    expect(trigger('rec-level').textContent).toContain('国家级')
    await userEvent.keyboard('a')
    await expect.element(passing()).toBeVisible()
    expect(why().elements()).toHaveLength(0)
  })

  it('sends a decimal the way it is meant, however it was typed', async () => {
    const decided = answered()
    await open({ stubs: { decideReview: decided } })
    await userEvent.fill(box('rec-place'), '2')
    await userEvent.fill(box('rec-hours'), '3.50')
    await userEvent.keyboard('{Escape}a')
    await why().fill('按打卡记录核定')
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload['recognition']).toMatchObject({
      values: { 'rec-hours': '3.5' },
    })
  }, 20_000)

  it('says beside a value why it cannot be taken', async () => {
    await open()
    await userEvent.fill(box('rec-place'), 'abc')
    await expect.poll(() => at('rec-place').querySelector('[role="alert"]')).not.toBeNull()
    await userEvent.keyboard('{Escape}a')
    await expect.element(decide()).toBeDisabled()
  })

  it('never takes an unanswered yes or no for a no', async () => {
    const decided = answered()
    await open({
      reviews: [
        judged({
          recognitionForm: form({
            fields: [{ id: 'rec-verified', schema: { type: 'boolean', title: '已核验获奖证书' } }],
            seed: {},
            filed: {},
            sources: {},
          }),
        }),
      ],
      stubs: { decideReview: decided },
    })
    await userEvent.keyboard('a')
    await expect.element(decide()).toBeDisabled()
    const answers = page.getByTestId('bench-fields').getByRole('radio')
    await answers.nth(0).click()
    await expect.element(decide()).toBeEnabled()
    await answers.nth(1).click()
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload['recognition']).toEqual({
      values: { 'rec-verified': false },
    })
  }, 20_000)

  it('confirms a text a sitting has settled as it stands', async () => {
    const decided = answered()
    await open({
      reviews: [
        judged({
          recognitionForm: form({
            locked: {
              values: { 'rec-level': 'provincial', 'rec-place': 3, 'rec-hours': '1.5' },
              hash: 'abc123',
            },
          }),
        }),
      ],
      stubs: { decideReview: decided },
    })
    expect(trigger('rec-level').textContent).toContain('省部级')
    expect(trigger('rec-level').hasAttribute('disabled')).toBe(true)
    await userEvent.keyboard('a')
    expect(why().elements()).toHaveLength(0)
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload['recognition']).toEqual({
      values: { 'rec-level': 'provincial', 'rec-place': 3, 'rec-hours': '1.5' },
    })
  }, 20_000)

  it('is no part of a refusal', async () => {
    const decided = answered()
    await open({ stubs: { decideReview: decided } })
    await userEvent.keyboard('r')
    expect(page.getByTestId('pass-values').elements()).toHaveLength(0)
    await opinion().fill('材料不足')
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload).not.toHaveProperty('recognition')
  }, 20_000)

  it('asks nothing of a question that determines nothing, and sends nothing of it', async () => {
    const decided = answered()
    await open({ reviews: [reviewOf()], stubs: { decideReview: decided } })
    expect(page.getByRole('columnheader', { name: '认定结果' }).elements()).toHaveLength(0)
    await userEvent.keyboard('a')
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload).not.toHaveProperty('recognition')
  }, 20_000)

  it('is made with a thumb as well, and held to the same', async () => {
    await open({}, 390, 844)
    await page.getByRole('button', { name: /^通过/ }).click()
    await expect.element(decide()).toBeDisabled()
    await page.getByRole('button', { name: '取消' }).click()
    await expect.element(page.getByTestId('decision')).not.toBeInTheDocument()
    await userEvent.fill(box('rec-place'), '2')
    await page.getByRole('button', { name: /^通过/ }).click()
    await expect.element(decide()).toBeEnabled()
  })
})

// The tab reloaded, the browser restarted, the machine slept: what was half
// written is in this browser, for whoever wrote it, against the step it was
// written at.
describe('what was half written', () => {
  const draftOf = (reader: string, stage = 'class') =>
    `${reader}:${roundId(1)}:approve:normal:${stage}`

  it('is kept as it is written, and gone once it was said for real', async () => {
    const reader = crypto.randomUUID()
    const decided = answered()
    await open({ reader, stubs: { decideReview: decided } })
    await userEvent.keyboard('a')
    await opinion().fill('材料齐全')
    await userEvent.fill(box('rec-place'), '3')
    await expect
      .poll(async () => (await readDraft(draftOf(reader)))?.value, OUT)
      .toMatchObject({ comment: '材料齐全', values: { 'rec-place': '3' } })
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    await expect.poll(() => readDraft(draftOf(reader)), OUT).toBeNull()
  }, 20_000)

  it('stays where it did not get through on the way out', async () => {
    const reader = crypto.randomUUID()
    vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status: 409 }))
    await open({ reader })
    await userEvent.keyboard('a')
    await opinion().fill('核对后补充意见')
    await userEvent.fill(box('rec-place'), '3')
    await decide().click()
    window.dispatchEvent(new Event('pagehide'))
    await expect
      .poll(async () => (await readDraft(draftOf(reader)))?.value, OUT)
      .toMatchObject({ comment: '核对后补充意见' })
    vi.restoreAllMocks()
  })

  it('stays where the page went before an answer came', async () => {
    const reader = crypto.randomUUID()
    vi.spyOn(window, 'fetch').mockImplementation(() => new Promise(() => {}))
    const rendered = await open({ reader })
    await userEvent.keyboard('a')
    await opinion().fill('离开前的意见')
    await userEvent.fill(box('rec-place'), '3')
    await decide().click()
    await rendered.unmount()
    await expect
      .poll(async () => (await readDraft(draftOf(reader)))?.value, OUT)
      .toMatchObject({ comment: '离开前的意见' })
    vi.restoreAllMocks()
  })

  it('is there again when the page is, with the way to be rid of it', async () => {
    const reader = crypto.randomUUID()
    await leaveDraft(draftOf(reader), {
      comment: '等待奖状原件',
      reason: '',
      values: { 'rec-level': 'national', 'rec-place': '5', 'rec-hours': '2' },
    })
    await open({ reader })
    await expect.poll(() => box('rec-place').value).toBe('5')
    await userEvent.keyboard('a')
    await expect.element(page.getByTestId('draft-note')).toBeVisible()
    await expect.element(opinion()).toHaveValue('等待奖状原件')
    await page.getByTestId('draft-discard').click()
    await expect.element(opinion()).toHaveValue('')
    await expect.poll(() => box('rec-place').value).toBe('')
    await expect.poll(() => readDraft(draftOf(reader)), OUT).toBeNull()
  })

  it('is never handed to somebody else on the same machine', async () => {
    const [one, other] = [crypto.randomUUID(), crypto.randomUUID()]
    const theirs = await open({ reader: one })
    await userEvent.keyboard('a')
    await opinion().fill('奖项级别存疑')
    await expect
      .poll(async () => (await readDraft(draftOf(one)))?.value, OUT)
      .toMatchObject({ comment: '奖项级别存疑' })
    await theirs.unmount()
    await open({ reader: other })
    await userEvent.keyboard('a')
    await new Promise((resolve) => setTimeout(resolve, 500))
    await expect.element(opinion()).toHaveValue('')
    expect(page.getByTestId('draft-note').elements()).toHaveLength(0)
    expect((await readDraft(draftOf(one)))?.value).toMatchObject({ comment: '奖项级别存疑' })
  })

  it('is not read or written for a session the page does not belong to', async () => {
    const other = crypto.randomUUID()
    await leaveDraft(draftOf(other), { comment: '他人的意见', reason: '', values: {} })
    await open({ reader: other, sessionIdentity: 'somebody-else' })
    await userEvent.keyboard('a')
    await opinion().fill('本页的意见')
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect((await readDraft(draftOf(other)))?.value).toMatchObject({ comment: '他人的意见' })
  })

  it('stays with the step it was written at', async () => {
    const reader = crypto.randomUUID()
    const line = Effect.runSync(Queue.unbounded<{ kind: string }>())
    let here = 'class'
    await open({
      reader,
      stubs: {
        watchBatch: () => Effect.succeed(Stream.fromQueue(line)),
        getReviewInstance: () =>
          Effect.succeed({
            review: judged({ chain: { ...judged().chain, stageId: here } }),
          }),
      },
    })
    await userEvent.fill(box('rec-place'), '4')
    await expect
      .poll(async () => (await readDraft(draftOf(reader)))?.value, OUT)
      .toMatchObject({ values: { 'rec-place': '4' } })
    here = 'next'
    Effect.runSync(Queue.offer(line, { kind: 'review-instance-changed' }))
    // judged at another step, it begins again from what is known there
    await expect.poll(() => box('rec-place').value, OUT).toBe('')
    expect((await readDraft(draftOf(reader)))?.value).toMatchObject({
      values: { 'rec-place': '4' },
    })
  })
})
