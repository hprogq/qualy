import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  ago,
  batch,
  claim,
  CLAIMS,
  CONTEST,
  course,
  COURSES,
  event,
  held,
  history,
  id,
  mine,
  round,
  show,
  step,
  until,
} from './support/own-round.tsx'
import { addressNow } from './support/screen.tsx'

// The drawer one claim is read in: how it stands, what was filed beside what
// it was determined as, the way it went, and what its owner may do with it.

const sheet = () => page.getByTestId('claim-sheet')
const fields = () =>
  [...document.querySelectorAll('[data-testid="claim-fields"] [data-field]')].map((one) =>
    [...one.querySelectorAll('[role="rowheader"], [role="cell"]')].map((cell) => cell.textContent),
  )
const trail = () =>
  [...document.querySelectorAll('[data-testid="claim-trail"] li')].map(
    (one) => `${one.getAttribute('data-mark') ?? one.getAttribute('data-fold') ?? ''}`,
  )
const open = (of: { id: string }) => `${mine}?detail=${of.id}`
const ready = () => until(() => expect(trail().length).toBeGreaterThan(0))

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(414, 896))

describe('a claim read in full', () => {
  it('says how it stands, how far it has got and what there is to wait for', async () => {
    await show(open(CLAIMS.review))
    await expect.element(sheet().getByRole('heading', { name: /程序设计竞赛/ })).toBeVisible()
    await expect.element(sheet().getByTestId('claim-state')).toHaveTextContent('辅导员确认中')
    await expect.element(sheet().getByText('已等待')).toBeVisible()
    await expect.element(sheet().getByText('1 天 2 小时')).toBeVisible()
    await expect.element(sheet().getByText('预计完成')).toBeVisible()
    await expect.element(sheet().getByRole('img', { name: '已完成 1 / 2 个环节' })).toBeVisible()
    await expect.element(sheet().getByText('学业表现 / 学科竞赛')).toBeVisible()
  })

  it('stands what was filed beside what it was determined as, and marks what differs', async () => {
    await show(open(CLAIMS.settled), {
      stubs: { getEntryHistory: () => Effect.succeed(history(CLAIMS.settled)) },
    })
    await until(() => expect(fields().length).toBe(4))
    expect(fields()).toEqual([
      ['活动名称', '英语竞赛', ''],
      ['时长', '6', '5已调整'],
      ['补充说明', '未填写', ''],
      ['认定级别', '由审核人填写', '省部级'],
    ])
    await expect.element(sheet().getByText('得分', { exact: true })).toBeVisible()
    await expect.element(sheet().getByText('1.50')).toBeVisible()
  })

  it('has one column of answers until somebody has determined it', async () => {
    await show(open(CLAIMS.review))
    await ready()
    expect(fields()[3]).toEqual(['认定级别', '由审核人填写'])
    await expect.element(sheet().getByText('认定结果')).not.toBeInTheDocument()
  })

  it('goes on to the next of the list it was opened from without moving', async () => {
    await show(open(CLAIMS.asked))
    await expect.element(sheet().getByText('1 / 6', { exact: true })).toBeVisible()
    const box = () => sheet().element().getBoundingClientRect()
    const before = box()
    expect(before.width).toBe(928)
    expect(before.height).toBe(900)
    await sheet().getByRole('button', { name: '下一条' }).click()
    await expect.element(sheet().getByRole('heading', { name: /数学建模竞赛/ })).toBeVisible()
    expect(box()).toEqual(before)
    await until(() => expect(addressNow()).toContain(CLAIMS.returned.id))
    // round from the first to the last
    await sheet().getByRole('button', { name: '上一条' }).click()
    await sheet().getByRole('button', { name: '上一条' }).click()
    await expect.element(sheet().getByRole('heading', { name: /英语竞赛/ })).toBeVisible()
  })

  it('is read once it is opened, and only it', async () => {
    const read = vi.fn((_request: unknown) => Effect.succeed({ ok: true as const }))
    const settled = claim(8, CONTEST, '辩论赛', 'approved')
    await show(mine, {
      entries: [...Object.values(CLAIMS), settled],
      unread: [CLAIMS.settled.id, settled.id],
      stubs: { markMyEntryRead: read },
    })
    const fresh = () =>
      [...document.querySelectorAll('[data-testid="mine-body"] [data-fresh]')].map((one) =>
        one.getAttribute('data-claim'),
      )
    await until(() => expect(fresh()).toHaveLength(2))
    await page
      .elementLocator(
        document.querySelector(`[data-testid="mine-body"] [data-claim="${CLAIMS.settled.id}"]`)!,
      )
      .click()
    await until(() => expect(read).toHaveBeenCalledOnce())
    expect(read.mock.calls[0]![0]).toMatchObject({ params: { entryId: CLAIMS.settled.id } })
    await until(() => expect(fresh()).toEqual([settled.id]))
  })

  it('says so where the address names a claim that is not there', async () => {
    await show(`${mine}?detail=${id('e0', 99)}`)
    await expect.element(page.getByTestId('claim-missing')).toBeVisible()
    await page.getByRole('button', { name: '返回申报列表' }).click()
    await until(() => expect(addressNow()).not.toContain('detail='))
  })
})

describe('the way it went', () => {
  const answered = history(CLAIMS.review, {
    reviewersShown: true,
    rounds: [
      round({
        id: id('70', 1),
        roundNo: 1,
        state: 'completed',
        outcome: 'rejected',
        revisionId: id('51', 4),
        completedAt: ago(3),
        steps: [step('s1', '班级审核', 'done'), step('s2', '辅导员确认', 'ahead')],
        events: [event(1, 'submitted'), event(2, 'rejected', { reason: '材料不清晰' })],
      }),
      round({
        id: id('70', 2),
        roundNo: 2,
        events: [
          event(3, 'submitted'),
          event(4, 'supplement-requested', { actorName: '王老师' }),
          event(5, 'supplement-submitted'),
          event(6, 'approved', { actorName: '王老师', comment: '名单中有本人' }),
        ],
        supplements: [
          {
            id: id('80', 1),
            requestNo: 1,
            status: 'answered',
            instructions: '请上传名单',
            requirements: [{ key: 'words', label: '说明', kind: 'text', required: true }],
            requestedBy: '',
            requestedByName: '王老师',
            requestedAt: ago(2),
            dueAt: null,
            answeredAt: ago(1),
            cancelledAt: null,
            response: { payload: { words: '名单第三行' }, attachments: [], respondedAt: ago(1) },
          } as never,
        ],
      }),
    ],
    revisions: [
      {
        ...history(CLAIMS.review).revisions[0]!,
        id: id('51', 4),
        payload: { title: '程序设计竞赛', hours: 2 },
      },
      ...history(CLAIMS.review).revisions,
    ],
  })

  it('opens the latest round and keeps the earlier ones a press away', async () => {
    await show(open(CLAIMS.review), {
      stubs: { getEntryHistory: () => Effect.succeed(answered) },
    })
    await ready()
    // the latest on top, within a round as among the rounds
    expect(trail()).toEqual(['now', 'passed', 'sent', 'asked', 'sent'])
    const told = sheet().getByTestId('claim-trail')
    await expect.element(told.getByText('修改「时长」')).toBeVisible()
    await expect.element(told.getByText('名单第三行')).toBeVisible()
    await expect.element(told.getByText('名单中有本人')).toBeVisible()
    await expect.element(told.getByText('王老师').first()).toBeVisible()
    const first = told.getByRole('button', { name: /第 1 轮 首次提交 未通过/ })
    await expect.element(first).toHaveAttribute('aria-expanded', 'false')
    await first.click()
    await until(() => expect(trail()).toHaveLength(7))
    await expect.element(told.getByText('材料不清晰')).toBeVisible()
  })

  it('folds the middle of a long round, and unfolds it', async () => {
    const labels = Array.from({ length: 10 }, (_, n) => `环节 ${String(n + 1)}`)
    await show(open(CLAIMS.review), {
      courses: [course(CLAIMS.review, { done: 5, total: 10 })],
      stubs: {
        getEntryHistory: () =>
          Effect.succeed(
            history(CLAIMS.review, {
              rounds: [
                round({
                  steps: labels.map((label, n) =>
                    step(`s${String(n)}`, label, n < 5 ? 'done' : n === 5 ? 'current' : 'ahead'),
                  ),
                  events: [
                    event(1, 'submitted'),
                    ...[0, 1, 2, 3, 4].map((n) =>
                      event(n + 2, 'approved', { stageId: `s${String(n)}` }),
                    ),
                  ],
                }),
              ],
            }),
          ),
      },
    })
    await ready()
    expect(trail()).toEqual(['after', 'ahead', 'now', 'passed', 'before', 'sent'])
    await sheet().getByRole('button', { name: '已完成 4 个环节' }).click()
    await until(() => expect(trail()).toHaveLength(11))
  })

  it('says of a draft that it has not been handed in', async () => {
    await show(open(CLAIMS.draft), {
      stubs: { getEntryHistory: () => Effect.succeed(history(CLAIMS.draft, { rounds: [] })) },
    })
    await expect.element(sheet().getByText('尚未提交')).toBeVisible()
    await expect.element(sheet().getByText('1 / 2', { exact: true })).toBeVisible()
  })
})

describe('what its owner has to know first', () => {
  it('says what is asked for, until when and what happens after that, with the way to answer', async () => {
    await show(open(CLAIMS.asked))
    const notice = sheet().getByTestId('claim-notice')
    await expect.element(notice.getByText(/^需要补充材料/)).toBeVisible()
    await expect.element(notice.getByText('请重新拍摄证书')).toBeVisible()
    await expect.element(notice.getByText(/前未补充的，按未通过处理/)).toBeVisible()
    expect(notice.element().textContent).toContain('获奖证书文件，必填')
    expect(notice.element().textContent).toContain('情况说明文字说明，选填')
    await notice.getByRole('button', { name: '补充材料' }).click()
    await expect.element(page.getByRole('dialog', { name: '补充审核所需材料' })).toBeVisible()
  })

  it('says why it came back, and why it was refused, with what a reviewer proposed', async () => {
    const proposed = {
      ...CLAIMS.refused,
      refusal: { ...CLAIMS.refused.refusal!, suggestedPayload: { title: '心理情景剧', hours: 3 } },
    }
    await show(open(CLAIMS.returned), {
      entries: [CLAIMS.returned, proposed],
      unread: [],
    })
    const notice = () => sheet().getByTestId('claim-notice')
    await expect.element(notice().getByText(/^退回修改/)).toBeVisible()
    await expect.element(notice().getByText(/前未重新提交的，按未通过处理/)).toBeVisible()
    await sheet().getByRole('button', { name: '下一条' }).click()
    await expect.element(notice().getByText(/^时间不在范围内/)).toBeVisible()
    await expect.element(notice().getByText('活动在下一学期举办')).toBeVisible()
    // only the answers that would change
    const suggested = notice().getByTestId('suggested-changes')
    expect(suggested.element().textContent).toContain('时长3')
    expect(suggested.element().textContent).not.toContain('活动名称')
  })
})

describe('what may be done with it', () => {
  const acts = () =>
    [...document.querySelectorAll('[data-testid="claim-acts"] [data-act]')].map(
      (one) => `${one.getAttribute('data-act')!} ${one.getAttribute('data-gate')!}`,
    )

  it('offers a complete draft to be handed in from here, and one that is not only to be written on', async () => {
    const complete = claim(9, CONTEST, '演讲比赛', 'draft')
    const status = vi.fn((_request: unknown) => Effect.succeed({ entry: complete }))
    await show(open(CLAIMS.draft), {
      entries: [CLAIMS.draft, complete],
      unread: [],
      stubs: { setEntryStatus: status },
    })
    await until(() => expect(acts()).toEqual(['abandon available', 'edit available']))
    await sheet().getByRole('button', { name: '下一条' }).click()
    await until(() =>
      expect(acts()).toEqual(['abandon available', 'edit available', 'submit available']),
    )
    await sheet().getByRole('button', { name: '提交审核' }).click()
    expect(status).not.toHaveBeenCalled()
    await page.getByTestId('confirm-accept').click()
    await until(() => expect(status).toHaveBeenCalledOnce())
    expect(status.mock.calls[0]![0]).toMatchObject({
      payload: {
        status: 'in_review',
        expectedItemRevisionId: CONTEST.currentRevision!.id,
        expectedEntryRevisionId: complete.currentRevision!.id,
      },
    })
  })

  it('does not speak of acts that make no sense while it is under way', async () => {
    const running = {
      ...CLAIMS.review,
      capabilities: {
        ...CLAIMS.review.capabilities,
        withdraw: held('review-under-way'),
        appeal: held('entry-not-appealable'),
      },
    }
    await show(open(running), { entries: [running], unread: [] })
    await until(() => expect(acts()).toEqual(['abandon available']))
    await expect.element(page.getByTestId('claim-held')).not.toBeInTheDocument()
  })

  it('names the stage that holds an act, once for all it holds, where a finger can read it', async () => {
    const stopped = {
      ...CLAIMS.refused,
      capabilities: {
        ...CLAIMS.refused.capabilities,
        edit: held('phase-closed'),
        appeal: held('phase-closed'),
        abandon: held('phase-closed'),
      },
    }
    await show(open(stopped), { entries: [stopped], unread: [] })
    await until(() => expect(acts()).toEqual(['abandon blocked', 'appeal blocked', 'edit blocked']))
    await expect
      .element(page.getByTestId('claim-held'))
      .toHaveTextContent('当前阶段「材料填报」不能修改、放弃或申诉')
  })

  it('says one conclusion is appealed once, and appeals it', async () => {
    const appealed = vi.fn((_request: unknown) => Effect.succeed({ review: { id: 'r' } }))
    await show(open(CLAIMS.refused), { stubs: { appealEntry: appealed } })
    await expect.element(sheet().getByText('每个审核结论可以申诉一次')).toBeVisible()
    await sheet().getByRole('button', { name: '申诉', exact: true }).click()
    const dialog = page.getByRole('dialog').filter({ hasText: '申诉理由' })
    await dialog.getByRole('textbox').fill('活动已改期')
    await dialog.getByRole('button', { name: '申诉', exact: true }).click()
    await until(() => expect(appealed).toHaveBeenCalledOnce())
  })

  it('has no foot where there is nothing to be done and nothing to say of it', async () => {
    const none = { state: 'hidden', reason: null } as const
    const quiet = {
      ...CLAIMS.review,
      capabilities: { edit: none, submit: none, withdraw: none, appeal: none, abandon: none },
    }
    await show(open(quiet), { entries: [quiet], unread: [] })
    await ready()
    await expect.element(page.getByTestId('claim-acts')).not.toBeInTheDocument()
  })

  it('offers nothing once the round is archived', async () => {
    await show(open(CLAIMS.asked), { round: batch({ status: 'archived' }) })
    await ready()
    await expect.element(page.getByTestId('claim-acts')).not.toBeInTheDocument()
    await expect.element(sheet().getByRole('button', { name: '补充材料' })).not.toBeInTheDocument()
  })
})

describe('in the hand', () => {
  beforeEach(() => page.viewport(390, 844))

  it('takes the whole screen, its halves in turn, each from the top', async () => {
    await show(open(CLAIMS.review), { courses: COURSES })
    await expect.element(sheet()).toBeVisible()
    const box = sheet().element().getBoundingClientRect()
    expect([box.width, box.height]).toEqual([390, 844])
    await expect
      .element(sheet().getByRole('tab', { name: '申报内容' }))
      .toHaveAttribute('aria-selected', 'true')
    await until(() => expect(fields().length).toBe(4))
    await sheet().getByRole('tab', { name: '审核过程' }).click()
    await until(() => expect(trail().length).toBeGreaterThan(0))
    expect(fields()).toEqual([])
    // the next claim starts on what was filed again
    await sheet().getByRole('button', { name: '下一条' }).click()
    await until(() => expect(fields().length).toBe(4))
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    await userEvent.keyboard('{Escape}')
    await expect.element(sheet()).not.toBeInTheDocument()
  })
})
