import { Effect, Queue, Stream } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import {
  ago,
  claim,
  CLAIMS,
  CONTEST,
  course,
  determined,
  event,
  held,
  history,
  id,
  item,
  mine,
  round,
  show,
  until,
} from './support/own-round.tsx'

// What a claim's drawer reads back where the plain case is not the whole of
// it: a question asked differently since, a determination corrected later, a
// decision being contested, and the acts that cannot simply be undone.

const sheet = () => page.getByTestId('claim-sheet')
const open = (of: { id: string }) => `${mine}?detail=${of.id}`
const names = () =>
  [...document.querySelectorAll('[data-testid="claim-fields"] [role="rowheader"]')].map(
    (one) => one.textContent,
  )

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(414, 896))

describe('a form read back', () => {
  it('stands under the words it was asked in, not the ones the question has now', async () => {
    const now = item(
      1,
      '学科竞赛',
      1,
      {},
      {
        id: id('30', 77),
        revisionNo: 2,
        formConfig: {
          fields: [{ id: 'f-unit', key: 'unit', type: 'text', label: '主办单位', required: true }],
        },
      },
    )
    await show(open(CLAIMS.review), {
      items: [now],
      entries: [CLAIMS.review],
      unread: [],
      stubs: { getEntryHistory: () => Effect.succeed(history(CLAIMS.review)) },
    })
    await until(() => expect(names()).toContain('活动名称'))
    expect(names()).not.toContain('主办单位')
    await expect.element(sheet().getByRole('cell', { name: '程序设计竞赛' })).toBeVisible()
  })

  it.each([
    [1440, 900],
    [390, 844],
  ] as const)(
    'reads a long name whole, and its answer beside it, at %ipx',
    async (width, height) => {
      await page.viewport(width, height)
      const LONG = '前三学年平均学分绩（含辅修与第二专业课程，不含重修）'
      const asked = item(
        1,
        '学科竞赛',
        1,
        {},
        {
          formConfig: {
            fields: [{ id: 'f-title', key: 'title', type: 'text', label: LONG, required: true }],
          },
        },
      )
      await show(open(CLAIMS.review), {
        items: [asked],
        entries: [CLAIMS.review],
        unread: [],
        stubs: {
          getEntryHistory: () =>
            Effect.succeed(
              history(CLAIMS.review, {
                revisions: [
                  {
                    ...CLAIMS.review.currentRevision!,
                    formConfig: asked.currentRevision!.formConfig,
                  },
                ],
              }),
            ),
        },
      })
      await until(() => expect(names()).toContain(LONG))
      const name = document.querySelector('[data-testid="claim-fields"] [role="rowheader"]')!
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth + 1)
      const answer = name.parentElement!.querySelector('[role="cell"]')!
      expect(answer.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        name.getBoundingClientRect().right - 1,
      )
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    },
  )
})

describe('a determination that was changed later', () => {
  it('says what it was changed from, by the act that changed it', async () => {
    const was = determined(6, { 'r-hours': 8, 'r-level': '国家级' })
    const now = determined(6, { 'r-hours': 5, 'r-level': '国家级' })
    await show(open(CLAIMS.settled), {
      stubs: {
        getEntryHistory: () =>
          Effect.succeed(
            history(CLAIMS.settled, {
              recognitions: [
                {
                  ...was,
                  id: id('60', 1),
                  createdAt: ago(1, 10),
                  reviewInstanceId: id('70', 1),
                  reviewEventId: id('b0', 2),
                },
                {
                  ...now,
                  id: id('60', 2),
                  source: 'redetermination' as const,
                  createdAt: ago(0, 3),
                  reviewInstanceId: null,
                  reviewEventId: null,
                },
              ],
              rounds: [round({ state: 'completed', outcome: 'approved', completedAt: ago(1, 10) })],
              events: [
                {
                  kind: 'recognition-corrected',
                  actorId: null,
                  actorName: null,
                  reason: '按活动通知核减',
                  at: ago(0, 3),
                },
              ],
            }),
          ),
      },
    })
    const told = sheet().getByTestId('claim-trail')
    await expect.element(told.getByText('按活动通知核减')).toBeVisible()
    await expect.element(told.getByText('认定时长由「8」改为「5」')).toBeVisible()
    // what stayed as it was is not said to have changed
    await expect.element(told.getByText(/认定级别由/)).not.toBeInTheDocument()
  })
})

describe('a decision being contested', () => {
  const contested = (origin: 'appeal' | 'reopen') =>
    claim(6, CONTEST, '英语竞赛', 'approved', {
      openRound: { origin },
      recognition: determined(6, { 'r-hours': 5 }),
      capabilities: {
        ...CLAIMS.settled.capabilities,
        appeal: held('review-already-open'),
      },
    })

  it('stands with the reviewers again, and is not contested twice', async () => {
    const running = contested('appeal')
    await show(open(running), {
      entries: [running],
      unread: [],
      courses: [course(running, { origin: 'appeal' })],
      stubs: {
        getEntryHistory: () => Effect.succeed(history(running, { rounds: [], events: [] })),
      },
    })
    await expect.element(sheet().getByTestId('claim-state')).toHaveTextContent('申诉，班级审核中')
    await until(() =>
      expect(
        [...document.querySelectorAll('[data-testid="claim-acts"] [data-act]')].map((one) =>
          one.getAttribute('data-act'),
        ),
      ).toEqual(['abandon']),
    )
  })

  it.each([
    ['appeal', 'appeal-and-result'],
    ['reopen', 'reopen-and-result'],
  ] as const)('says a running %s ends with the claim given up', async (origin, consequence) => {
    const running = contested(origin)
    await show(open(running), { entries: [running], unread: [], courses: [] })
    await sheet().getByRole('button', { name: '放弃申报' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    expect(
      asked.element().querySelector('[data-consequence]')?.getAttribute('data-consequence'),
    ).toBe(consequence)
  })
})

describe('acts that cannot simply be undone', () => {
  const waiting = claim(4, CONTEST, '程序设计竞赛', 'in_review', {
    capabilities: {
      ...CLAIMS.review.capabilities,
      withdraw: { state: 'available', reason: null },
    },
  })

  it.each([
    ['nothing can be handed in again', 'phase-closed', 'destructive'],
    ['it can be handed in again', null, 'default'],
  ] as const)('asks before a claim is taken back where %s', async (_, reason, tone) => {
    const shut = reason === null ? { state: 'available' as const, reason: null } : held(reason)
    await show(open(waiting), {
      entries: [waiting],
      unread: [],
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: waiting.participantId,
            entries: [waiting],
            nextCursor: null,
            filing: [{ itemId: CONTEST.id, create: shut, submit: shut }],
            attention: { unreadEntryIds: [] },
          }),
      },
    })
    await sheet().getByRole('button', { name: '撤回提交' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await expect.element(page.getByTestId('confirm-accept')).toHaveAttribute('data-tone', tone)
  })

  // Editing and handing in are two gates: with the first shut and the second
  // open the form is no way in, and the one press the server would take
  // needs a key of its own.
  it('hands a returned claim in as it is where only that is open', async () => {
    const status = vi.fn((_request: unknown) => Effect.succeed({ entry: CLAIMS.review }))
    const returned = {
      ...CLAIMS.returned,
      capabilities: { ...CLAIMS.returned.capabilities, edit: held('phase-closed') },
    }
    await show(open(returned), {
      entries: [returned],
      unread: [],
      stubs: { setEntryStatus: status },
    })
    await sheet().getByRole('button', { name: '重新提交' }).click()
    await page.getByTestId('confirm-accept').click()
    await until(() => expect(status).toHaveBeenCalledOnce())
    expect(status.mock.calls[0]![0]).toMatchObject({ payload: { status: 'in_review' } })
  })
})

it('reads a result that lands while its claim is open', async () => {
  let wake = (_kind: string) => {}
  let decided = false
  const read = vi.fn((_request: unknown) => Effect.succeed({ ok: true as const }))
  const done = claim(4, CONTEST, '程序设计竞赛', 'approved')
  await show(open(CLAIMS.review), {
    stubs: {
      markMyEntryRead: read,
      listMyEntries: () =>
        Effect.succeed({
          participantId: done.participantId,
          entries: [decided ? done : CLAIMS.review],
          nextCursor: null,
          filing: [],
          attention: { unreadEntryIds: decided ? [done.id] : [] },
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
  await expect.element(sheet().getByTestId('claim-state')).toHaveTextContent('辅导员确认中')
  expect(read).not.toHaveBeenCalled()
  decided = true
  wake('entries-changed')
  await expect.element(sheet().getByTestId('claim-state')).toHaveTextContent('已通过')
  await until(() => expect(read).toHaveBeenCalledOnce())
  expect(event(1, 'submitted').kind).toBe('submitted')
})
